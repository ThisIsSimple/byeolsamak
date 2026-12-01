import { readingCacheKey } from '../cache/key.js'
import type { ReadingCache } from '../cache/memory.js'
import type { Chart } from '@byeolsamak/saju-engine'
import { estimateKrw, type PriceRates } from '../llm/pricing.js'
import type { LlmProvider, TokenUsage } from '../llm/types.js'
import { checkMinorReading } from './age.js'
import { checkClaims, expectedFactLine } from './claims.js'
import { toGeminiSchema } from './gemini-schema.js'
import { normalizeReading } from './normalize.js'
import { buildMessages } from './prompts.js'
import { formatZodError, readingSchema, type Reading } from './schema.js'
import type { ThemeId } from './themes.js'

export class ReadingError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message)
    this.name = 'ReadingError'
  }
}

export interface ReadingOutcome {
  theme: ThemeId | 'compatibility'
  preview: boolean
  cache: 'hit' | 'miss'
  attempts: number
  provider: LlmProvider['id']
  model: string
  charts: Chart[]
  reading: Reading
  usage: TokenUsage & {
    estimatedTokens: boolean
    estimatedKrw: number
    latencyMs: number
  }
}

export async function generateReading(args: {
  theme: ThemeId | 'compatibility'
  preview: boolean
  charts: Chart[]
  provider: LlmProvider
  cache: ReadingCache
  ttlSeconds: number
  rates: PriceRates
}): Promise<ReadingOutcome> {
  const key = await readingCacheKey({
    provider: args.provider.id,
    model: args.provider.model,
    theme: args.theme,
    preview: args.preview,
    charts: args.charts,
  })
  const cached = await args.cache.get(key)
  if (cached) {
    return {
      theme: args.theme,
      preview: args.preview,
      cache: 'hit',
      attempts: 0,
      provider: args.provider.id,
      model: args.provider.model,
      charts: args.charts,
      reading: JSON.parse(cached) as Reading,
      usage: { inputTokens: 0, outputTokens: 0, thoughtsTokens: 0, estimatedTokens: false, estimatedKrw: 0, latencyMs: 0 },
    }
  }

  const fact = expectedFactLine(args.charts)
  let retry: { reason: string; previous: string } | undefined
  let lastReason = '출력이 비어 있습니다.'
  const total: TokenUsage = { inputTokens: 0, outputTokens: 0, thoughtsTokens: 0 }
  let estimatedTokens = false
  const started = Date.now()

  for (let attempt = 1; attempt <= 2; attempt++) {
    const schema = schemaFor(args.theme, args.preview)
    const response = await args.provider.complete({
      messages: buildMessages({
        theme: args.theme,
        preview: args.preview,
        charts: args.charts,
        factLine: fact,
        retry,
      }),
      temperature: 0.7,
      responseSchema: toGeminiSchema(schema),
    })
    total.inputTokens += response.usage.inputTokens
    total.outputTokens += response.usage.outputTokens
    total.thoughtsTokens += response.usage.thoughtsTokens
    estimatedTokens = estimatedTokens || response.estimatedTokens
    const parsed = parseModelJson(response.text)
    if (!parsed.ok) {
      lastReason = parsed.reason
      retry = { reason: lastReason, previous: response.text }
      continue
    }
    const checked = schema.safeParse(normalizeReading(parsed.value))
    if (!checked.success) {
      lastReason = formatZodError(checked.error)
      retry = { reason: lastReason, previous: response.text }
      continue
    }
    const age = checkMinorReading(checked.data, args.charts)
    if (!age.ok) {
      lastReason = age.reason
      retry = { reason: lastReason, previous: response.text }
      continue
    }
    const claims = checkClaims(checked.data, args.charts)
    if (!claims.ok) {
      lastReason = claims.reason
      retry = { reason: lastReason, previous: response.text }
      continue
    }
    await args.cache.set(key, JSON.stringify(checked.data), args.ttlSeconds)
    return {
      theme: args.theme,
      preview: args.preview,
      cache: 'miss',
      attempts: attempt,
      provider: args.provider.id,
      model: args.provider.model,
      charts: args.charts,
      reading: checked.data,
      usage: {
        ...total,
        estimatedTokens,
        estimatedKrw: estimateKrw(total, args.rates),
        latencyMs: Date.now() - started,
      },
    }
  }

  throw new ReadingError(502, 'invalid_model_output', `풀이 출력이 두 번 모두 검증에 실패했습니다. ${lastReason}`)
}

function schemaFor(theme: ThemeId | 'compatibility', preview: boolean) {
  // 궁합은 12개월 표가 없는 주제와 같은 모양이다.
  if (theme === 'compatibility') return readingSchema('christmas-love', preview)
  return readingSchema(theme, preview)
}

function parseModelJson(text: string): { ok: true; value: unknown } | { ok: false; reason: string } {
  const stripped = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
  try {
    return { ok: true, value: JSON.parse(stripped) }
  } catch {
    const start = stripped.indexOf('{')
    const end = stripped.lastIndexOf('}')
    if (start >= 0 && end > start) {
      try {
        return { ok: true, value: JSON.parse(stripped.slice(start, end + 1)) }
      } catch {
        return { ok: false, reason: 'JSON으로 읽히지 않습니다.' }
      }
    }
    return { ok: false, reason: 'JSON으로 읽히지 않습니다.' }
  }
}
