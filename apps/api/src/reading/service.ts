import type { Chart } from '@byeolsamak/saju-engine'
import { readingCacheKey } from '../cache/key.js'
import type { ReadingCache } from '../cache/memory.js'
import { estimateKrw, type PriceRates } from '../llm/pricing.js'
import { LlmError, type LlmProvider, type LlmResponse, type TokenUsage } from '../llm/types.js'
import { checkMinorReading } from './age.js'
import { checkClaims, checkUncertain } from './claims.js'
import { renderForGuests } from './facts.js'
import { toGeminiSchema } from './gemini-schema.js'
import { normalizeReading } from './normalize.js'
import { personaChecks } from './persona-checks.js'
import { DEFAULT_PERSONA_ID, personaUsesNicknames, type PersonaId } from './personas.js'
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
  /** 실제로 적용한 페르소나. 요청에 없었으면 기본값(yeoul)이다. */
  persona: PersonaId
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
  /** intro·outro의 목소리. 없으면 기본 페르소나이고 프롬프트와 캐시 키가 persona를 받기 전과 같다. 권한 검사는 부르는 쪽(api/app.ts)이 한다. */
  persona?: PersonaId
  provider: LlmProvider
  cache: ReadingCache
  ttlSeconds: number
  rates: PriceRates
  /** 풀이 한 건의 전체 시한(ms). 기본 45000. */
  deadlineMs?: number
  /** 같은 키의 동시 요청이 한 번만 생성하도록 isolate 안에서 나누는 표. */
  inflight?: InflightMap
  /** 제공자 오류 본문 같은, 응답에 싣지 않는 진단. 기본은 console.error. */
  log?: (entry: Record<string, unknown>) => void
}

export async function generateReading(args: GenerateArgs): Promise<ReadingOutcome> {
  const started = Date.now()
  const persona = args.persona ?? DEFAULT_PERSONA_ID
  const messages = buildMessages({ theme: args.theme, preview: args.preview, charts: args.charts, persona })
  // 프롬프트에는 닉네임, 생년월일, 출생지가 없다. 같은 명식·주제·preview면 누가 불러도 같은 키다.
  // 기본 페르소나는 키 재료에 넣지 않는다(persona 없는 요청과 yeoul 요청이 예전과 같은 키를 쓴다). 다른 페르소나는 id를 넣어 섞이지 않게 한다.
  const key = await readingCacheKey({
    provider: args.provider.id,
    model: args.provider.model,
    theme: args.theme,
    preview: args.preview,
    prompt: messages.map((message) => message.content),
    ...(persona === DEFAULT_PERSONA_ID ? {} : { persona }),
  })

  const outcome = (generated: Generated, cache: 'hit' | 'miss', billed: boolean): ReadingOutcome => {
    const usage: TokenUsage = billed ? generated.usage : { inputTokens: 0, outputTokens: 0, thoughtsTokens: 0 }
    const named = renderForGuests(generated.reading, args.charts)
    return {
      theme: args.theme,
      preview: args.preview,
      persona,
      cache,
      attempts: billed ? generated.attempts : 0,
      provider: args.provider.id,
      model: args.provider.model,
      charts: args.charts,
      // 읽는 사람을 부르지 않는 페르소나(사락)는 라벨을 닉네임으로 바꾸지 않는다. 그 풀이에는 라벨도 없다(persona-checks.ts). factLine은 늘 서버가 만든 줄이다.
      reading: personaUsesNicknames(persona) ? named : { ...generated.reading, factLine: named.factLine },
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
  if (!args.inflight) return outcome(await work, 'miss', true)
  args.inflight.set(key, work)
  try {
    return outcome(await work, 'miss', true)
  } finally {
    args.inflight.delete(key)
  }
}

const ZERO: TokenUsage = { inputTokens: 0, outputTokens: 0, thoughtsTokens: 0 }

async function produce(args: GenerateArgs, key: string, started: number): Promise<Generated> {
  const schema = schemaFor(args.theme, args.preview)
  const responseSchema = toGeminiSchema(schema)
  const context = promptContext(args)
  const done = await runAttempts<Reading>({
    started,
    deadlineMs: args.deadlineMs,
    log: args.log,
    tags: { theme: args.theme, preview: args.preview },
    call: (retry, timeoutMs) =>
      args.provider.complete({
        messages: buildMessages({ theme: args.theme, preview: args.preview, charts: args.charts, persona: args.persona, retry }),
        temperature: 0.7,
        responseSchema,
        maxOutputTokens: outputTokenLimit(args.theme, args.preview),
        timeoutMs,
        context,
      }),
    check: (text, truncated) => {
      const checked = validate(text, truncated, schema, args.charts, args.persona ?? DEFAULT_PERSONA_ID)
      return checked.ok ? { ok: true, value: checked.reading } : checked
    },
  })
  await writeCache(args, key, done.value)
  return { reading: done.value, attempts: done.attempts, usage: done.usage, estimatedTokens: done.estimatedTokens }
}

export interface AttemptPlan<T> {
  /** 요청을 받은 시각(Date.now()). 시한은 여기서부터 잰다. */
  started: number
  deadlineMs?: number
  log?: (entry: Record<string, unknown>) => void
  /** 로그 줄마다 같이 적는 값(theme, preview). */
  tags: Record<string, unknown>
  /** 모델을 한 번 부른다. retry가 있으면 앞 출력이 검증에 실패한 것이다. */
  call: (retry: { reason: string; previous: string } | undefined, timeoutMs: number) => Promise<LlmResponse>
  /** 출력을 검사한다. 실패 이유는 재시도 프롬프트와 502 문장에 그대로 들어간다. */
  check: (text: string, truncated: boolean) => { ok: true; value: T } | { ok: false; reason: string }
}

/**
 * 모델 호출 → 검사 → 실패하면 이유를 붙여 한 번 재시도. 주제 풀이와 일일 풀이(daily-service.ts)가 같이 쓴다.
 * 끝내 실패하면 ReadingError(504 upstream_timeout, 502 upstream_error, 502 invalid_model_output)를 던진다.
 */
export async function runAttempts<T>(
  plan: AttemptPlan<T>,
): Promise<{ value: T; attempts: number; usage: TokenUsage; estimatedTokens: boolean }> {
  const { started, tags } = plan
  const deadlineMs = plan.deadlineMs ?? DEFAULT_DEADLINE_MS
  const log = plan.log ?? ((entry: Record<string, unknown>) => console.error(JSON.stringify(entry)))
  const total: TokenUsage = { inputTokens: 0, outputTokens: 0, thoughtsTokens: 0 }
  let estimatedTokens = false
  let retry: { reason: string; previous: string } | undefined
  let last: { kind: 'invalid' | 'timeout' | 'upstream'; reason: string } = { kind: 'invalid', reason: '출력이 비어 있습니다.' }

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const remaining = deadlineMs - (Date.now() - started)
    if (attempt > 1 && remaining < deadlineMs * MIN_RETRY_SHARE) {
      log({ event: 'reading_retry_skipped', ...tags, remainingMs: remaining, reason: last.reason })
      break
    }
    // 첫 시도가 시한 전부를 쓴다. 시간 초과 뒤에는 다시 부르지 않는다:
    // 같은 프롬프트를 더 짧은 시간에 다시 보내면 거의 성공하지 못하고, 끊긴 호출도 과금될 수 있다.
    const timeoutMs = Math.max(1, Math.floor(remaining))
    let response
    try {
      response = await plan.call(retry, timeoutMs)
    } catch (error) {
      if (!(error instanceof LlmError)) throw error
      last = { kind: error.kind === 'timeout' ? 'timeout' : 'upstream', reason: error.message }
      // 제공자 오류 본문은 로그에만 남긴다.
      log({
        event: 'llm_error',
        ...tags,
        attempt,
        kind: error.kind,
        status: error.status,
        timeoutMs,
        detail: error.detail,
      })
      retry = undefined
      if (error.kind === 'timeout') break
      continue
    }
    total.inputTokens += response.usage.inputTokens
    total.outputTokens += response.usage.outputTokens
    total.thoughtsTokens += response.usage.thoughtsTokens
    estimatedTokens = estimatedTokens || response.estimatedTokens

    const checked = plan.check(response.text, response.truncated === true)
    if (!checked.ok) {
      last = { kind: 'invalid', reason: checked.reason }
      log({ event: 'reading_invalid', ...tags, attempt, reason: checked.reason })
      retry = { reason: checked.reason, previous: response.text }
      continue
    }
    return { value: checked.value, attempts: attempt, usage: total, estimatedTokens }
  }

  if (last.kind === 'timeout') {
    throw new ReadingError(504, 'upstream_timeout', '풀이가 제시간에 오지 않았습니다. 잠시 뒤 다시 시도해 주세요.')
  }
  if (last.kind === 'upstream') {
    throw new ReadingError(502, 'upstream_error', '풀이를 만드는 모델이 응답하지 않았습니다. 잠시 뒤 다시 시도해 주세요.')
  }
  throw new ReadingError(502, 'invalid_model_output', `풀이 출력이 검증에 실패했습니다. ${last.reason}`)
}

function validate(
  text: string,
  truncated: boolean,
  schema: ReturnType<typeof schemaFor>,
  charts: Chart[],
  persona: PersonaId,
): { ok: true; reading: Reading } | { ok: false; reason: string } {
  const parsed = parseModelJson(text)
  if (!parsed.ok) {
    return { ok: false, reason: truncated ? '출력이 길이 상한에서 잘렸습니다. 문장 수를 지키고 더 짧게 쓴다.' : parsed.reason }
  }
  const shaped = schema.safeParse(normalizeReading(parsed.value))
  if (!shaped.success) return { ok: false, reason: formatZodError(shaped.error) }
  // 페르소나 전용 검사는 그 페르소나의 풀이에만 돈다. 기본 페르소나에는 없다. 어기면 다른 검사와 같이 한 번 다시 쓰게 하고, 또 어기면 502다.
  for (const check of [checkMinorReading, checkClaims, checkUncertain, checkTone, ...personaChecks(persona)]) {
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
    const schema = schemaFor(args.theme, args.preview)
    const parsed = schema.safeParse(JSON.parse(cached))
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

function schemaFor(theme: ThemeId | 'compatibility', preview: boolean) {
  // 궁합은 12개월 표가 없는 주제와 같은 모양이다.
  if (theme === 'compatibility') return readingSchema('christmas-love', preview)
  return readingSchema(theme, preview)
}

export function parseModelJson(text: string): { ok: true; value: unknown } | { ok: false; reason: string } {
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
