import type { Chart } from '@byeolsamak/saju-engine'
import { readingCacheKey } from '../cache/key.js'
import type { ReadingCache } from '../cache/memory.js'
import { estimateKrw, type PriceRates } from '../llm/pricing.js'
import { LlmError, type LlmProvider, type TokenUsage } from '../llm/types.js'
import { checkMinorReading } from './age.js'
import { checkClaims, checkUncertain } from './claims.js'
import { renderForGuests } from './facts.js'
import { toGeminiSchema } from './gemini-schema.js'
import { normalizeReading } from './normalize.js'
import { buildMessages, promptContext } from './prompts.js'
import { formatZodError, readingSchema, type Reading } from './schema.js'
import { checkTone } from './tone.js'
import { outputTokenLimit, type ThemeId } from './themes.js'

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
  /** hit: 저장된 풀이, 또는 같은 키로 먼저 들어온 요청의 결과를 같이 받았다. */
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

/** 캐시와 진행 중 요청이 나누는 값. 닉네임과 생년월일이 없다(손님 라벨 상태의 풀이). */
interface Generated {
  reading: Reading
  attempts: number
  usage: TokenUsage
  estimatedTokens: boolean
}

export type InflightMap = Map<string, Promise<Generated>>

export const DEFAULT_DEADLINE_MS = 45_000
/** 남은 시간이 시한의 이만큼보다 적으면 재시도하지 않는다. */
const MIN_RETRY_SHARE = 0.25
const MAX_ATTEMPTS = 2

export function deadlineFromEnv(value: string | undefined): number {
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed < 1000) return DEFAULT_DEADLINE_MS
  return Math.floor(parsed)
}

export interface GenerateArgs {
  theme: ThemeId | 'compatibility'
  preview: boolean
  charts: Chart[]
  provider: LlmProvider
  cache: ReadingCache
  ttlSeconds: number
  rates: PriceRates
  /** 풀이 한 건의 전체 시한(ms). 기본 45000. */
  deadlineMs?: number
  /** 같은 키의 동시 요청이 한 번만 생성하도록 isolate 안에서 나누는 표. */
  inflight?: InflightMap
  /** 제공자 오류 본문 같은, 응답에 싣지 않는 진단. 기본은 console.error. */
  log?: LogFn
  /**
   * 생성 작업을 요청보다 오래 살려 둔다(Workers의 ctx.waitUntil. 런타임이 허용하는 시간까지다).
   * 손님이 기다리다 나가도 받은 풀이가 캐시에 남고, 같은 키로 함께 기다리던 요청이 멈추지 않는다.
   */
  keepAlive?: (work: Promise<unknown>) => void
}

export type LogFn = (entry: Record<string, unknown>) => void

/** 응답에 싣지 않는 진단은 JSON 한 줄로 stderr에 쓴다. */
export const defaultLog: LogFn = (entry) => console.error(JSON.stringify(entry))

export async function generateReading(args: GenerateArgs): Promise<ReadingOutcome> {
  const started = Date.now()
  const messages = buildMessages({ theme: args.theme, preview: args.preview, charts: args.charts })
  // 프롬프트에는 닉네임, 생년월일, 출생지가 없다. 같은 명식·주제·preview면 누가 불러도 같은 키다.
  const key = await readingCacheKey({
    provider: args.provider.id,
    model: args.provider.model,
    theme: args.theme,
    preview: args.preview,
    prompt: messages.map((message) => message.content),
  })

  const outcome = (generated: Generated, cache: 'hit' | 'miss', billed: boolean): ReadingOutcome => {
    const usage: TokenUsage = billed ? generated.usage : ZERO
    return {
      theme: args.theme,
      preview: args.preview,
      cache,
      attempts: billed ? generated.attempts : 0,
      provider: args.provider.id,
      model: args.provider.model,
      charts: args.charts,
      reading: renderForGuests(generated.reading, args.charts),
      usage: {
        ...usage,
        estimatedTokens: billed ? generated.estimatedTokens : false,
        estimatedKrw: billed ? estimateKrw(usage, args.rates) : 0,
        latencyMs: Date.now() - started,
      },
    }
  }

  const stored = await readCache(args, key)
  if (stored) return outcome({ reading: stored, attempts: 0, usage: ZERO, estimatedTokens: false }, 'hit', false)

  const running = args.inflight?.get(key)
  if (running) return outcome(await running, 'hit', false)

  const work = produce(args, key, started)
  // 실패는 아래 await가 받는다. keepAlive 쪽에는 거절이 새지 않게 삼킨 것을 넘긴다.
  args.keepAlive?.(work.catch(() => undefined))
  const inflight = args.inflight
  if (inflight) {
    inflight.set(key, work)
    // 표에서 지우는 일은 이 요청이 아니라 작업에 건다. 요청이 먼저 끊겨도 작업이 끝나면 지워진다.
    const forget = () => void inflight.delete(key)
    work.then(forget, forget)
  }
  return outcome(await work, 'miss', true)
}

const ZERO: TokenUsage = { inputTokens: 0, outputTokens: 0, thoughtsTokens: 0 }

async function produce(args: GenerateArgs, key: string, started: number): Promise<Generated> {
  const deadlineMs = args.deadlineMs ?? DEFAULT_DEADLINE_MS
  const log = args.log ?? defaultLog
  const schema = readingSchema(args.theme, args.preview)
  const responseSchema = toGeminiSchema(schema)
  const context = promptContext(args)
  const total: TokenUsage = { ...ZERO }
  let estimatedTokens = false
  let retry: { reason: string; previous: string } | undefined
  let last: { kind: 'invalid' | 'timeout' | 'upstream'; reason: string } = { kind: 'invalid', reason: '출력이 비어 있습니다.' }

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const remaining = deadlineMs - (Date.now() - started)
    if (attempt > 1 && remaining < deadlineMs * MIN_RETRY_SHARE) {
      log({ event: 'reading_retry_skipped', theme: args.theme, preview: args.preview, remainingMs: remaining, reason: last.reason })
      break
    }
    // 첫 시도가 시한 전부를 쓴다. 시간 초과 뒤에는 다시 부르지 않는다:
    // 같은 프롬프트를 더 짧은 시간에 다시 보내면 거의 성공하지 못하고, 끊긴 호출도 과금될 수 있다.
    const timeoutMs = Math.max(1, Math.floor(remaining))
    let response
    try {
      response = await args.provider.complete({
        messages: buildMessages({ theme: args.theme, preview: args.preview, charts: args.charts, retry }),
        temperature: 0.7,
        responseSchema,
        maxOutputTokens: outputTokenLimit(args.theme, args.preview),
        timeoutMs,
        context,
      })
    } catch (error) {
      if (!(error instanceof LlmError)) throw error
      last = { kind: error.kind === 'timeout' ? 'timeout' : 'upstream', reason: error.message }
      // 제공자 오류 본문은 로그에만 남긴다.
      log({
        event: 'llm_error',
        theme: args.theme,
        preview: args.preview,
        attempt,
        kind: error.kind,
        status: error.status,
        timeoutMs,
        detail: error.detail,
      })
      retry = undefined
      // 시간 초과와, 다시 보내도 같은 답이 올 요청 오류(400·401·403·404)는 다시 부르지 않는다. 408·429와 5xx는 한 번 더 부른다.
      if (error.kind === 'timeout' || isPermanent(error)) break
      continue
    }
    total.inputTokens += response.usage.inputTokens
    total.outputTokens += response.usage.outputTokens
    total.thoughtsTokens += response.usage.thoughtsTokens
    estimatedTokens = estimatedTokens || response.estimatedTokens

    const checked = validate(response.text, response.truncated === true, schema, args.charts)
    if (!checked.ok) {
      last = { kind: 'invalid', reason: checked.reason }
      log({ event: 'reading_invalid', theme: args.theme, preview: args.preview, attempt, reason: checked.logReason ?? checked.reason })
      retry = { reason: checked.reason, previous: response.text }
      continue
    }
    await writeCache(args, key, checked.reading)
    return { reading: checked.reading, attempts: attempt, usage: total, estimatedTokens }
  }

  if (last.kind === 'timeout') {
    throw new ReadingError(504, 'upstream_timeout', '풀이가 제시간에 오지 않았습니다. 잠시 뒤 다시 시도해 주세요.')
  }
  if (last.kind === 'upstream') {
    throw new ReadingError(502, 'upstream_error', '풀이를 만드는 모델이 응답하지 않았습니다. 잠시 뒤 다시 시도해 주세요.')
  }
  // 검증 사유는 모델에게 주는 지시문이다. 로그(reading_invalid)에만 남기고 손님에게는 고정 문장을 준다.
  throw new ReadingError(502, 'invalid_model_output', '풀이를 끝까지 다듬지 못했습니다. 다시 시도해 주세요.')
}

/** 잘못된 요청, 키 문제, 없는 모델. 같은 요청을 다시 보내도 같은 답이 온다. */
const PERMANENT_STATUS = new Set([400, 401, 403, 404])

function isPermanent(error: LlmError): boolean {
  return error.kind === 'http' && error.status !== undefined && PERMANENT_STATUS.has(error.status)
}

function validate(
  text: string,
  truncated: boolean,
  schema: ReturnType<typeof readingSchema>,
  charts: Chart[],
): { ok: true; reading: Reading } | { ok: false; reason: string; logReason?: string } {
  const parsed = parseModelJson(text)
  if (!parsed.ok) {
    return { ok: false, reason: truncated ? '출력이 길이 상한에서 잘렸습니다. 문장 수를 지키고 더 짧게 쓴다.' : parsed.reason }
  }
  const shaped = schema.safeParse(normalizeReading(parsed.value))
  if (!shaped.success) return { ok: false, reason: formatZodError(shaped.error) }
  for (const check of [checkMinorReading, checkClaims, checkUncertain, checkTone]) {
    const result = check(shaped.data, charts)
    if (!result.ok) return result
  }
  return { ok: true, reading: shaped.data }
}

/** 캐시가 고장 나도 풀이는 나가야 한다. 읽기 실패는 miss, 쓰기 실패는 버린다. */
async function readCache(args: GenerateArgs, key: string): Promise<Reading | null> {
  try {
    const cached = await args.cache.get(key)
    if (!cached) return null
    const parsed = readingSchema(args.theme, args.preview).safeParse(JSON.parse(cached))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

async function writeCache(args: GenerateArgs, key: string, reading: Reading): Promise<void> {
  try {
    await args.cache.set(key, JSON.stringify(reading), args.ttlSeconds)
  } catch {
    // 저장 실패는 다음 요청이 다시 만들 뿐이다.
  }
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
