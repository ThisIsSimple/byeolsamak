import type { PairRelationship } from '@byeolsamak/contracts'
import type { Chart } from '@byeolsamak/saju-engine'
import { readingCacheKey } from '../cache/key.js'
import type { ReadingCache } from '../cache/memory.js'
import { estimateKrw, type PriceRates } from '../llm/pricing.js'
import { LlmError, type LlmProvider, type LlmResponse, type TokenUsage } from '../llm/types.js'
import { checkMinorReading, readingIsMinor } from './age.js'
import { checkClaims, checkPairClaims, checkUncertain } from './claims.js'
import { renderForGuests } from './facts.js'
import { toGeminiSchema } from './gemini-schema.js'
import { checkRelationship } from './relationship-check.js'
import { normalizeReading } from './normalize.js'
import { mergeParts, planParts, type PartPlan } from './parts.js'
import { personaChecks } from './persona-checks.js'
import { checkPlain } from './plain.js'
import { DEFAULT_PERSONA_ID, personaUsesNicknames, personaWritesLong, personaWritesPlain, type PersonaId } from './personas.js'
import { buildMessages, promptContext } from './prompts.js'
import { formatZodError, type Reading, type ReadingPart } from './schema.js'
import { checkTone } from './tone.js'
import type { ThemeId } from './themes.js'
import { COMPATIBILITY_PROMPT_VERSION } from '../version.js'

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

/** 진행 중 요청이 나누는 값. 닉네임과 생년월일이 없다(손님 라벨 상태의 풀이). */
interface Generated {
  reading: Reading
  attempts: number
  usage: TokenUsage
  estimatedTokens: boolean
}

/** 조각 하나를 받은 결과. value는 그 조각의 스키마를 통과한 모델 출력이고, 캐시에는 이것이 들어간다. */
interface PartResult {
  value: unknown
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
  /** 궁합에서 손님이 고른 두 사람의 사이. 프롬프트에 들어가므로 캐시 키는 따로 손대지 않아도 갈린다. */
  relationship?: PairRelationship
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
  const persona = args.persona ?? DEFAULT_PERSONA_ID
  // 한 번에 받는 풀이는 조각이 하나(whole)다. 긴 본편은 조각마다 따로 부르고 따로 캐시한다.
  // 긴 본편의 모양(근거 줄, 영역 칸)을 쓰지 않는 페르소나의 본편은 한 번에 받는다.
  const plans = planParts(args.theme, args.preview, readingIsMinor(args.charts), personaWritesLong(persona))
  // 프롬프트에는 닉네임, 생년월일, 출생지가 없다. 같은 명식·주제·preview면 누가 불러도 같은 키다.
  // 기본 페르소나는 키 재료에 넣지 않는다(persona 없는 요청과 yeoul 요청이 같은 키를 쓴다). 다른 페르소나는 id를 넣어 섞이지 않게 한다.
  const keys = await Promise.all(
    plans.map((plan) =>
      readingCacheKey({
        provider: args.provider.id,
        model: args.provider.model,
        theme: args.theme,
        preview: args.preview,
        prompt: buildMessages({ theme: args.theme, preview: args.preview, charts: args.charts, part: plan.id, persona, relationship: args.relationship }).map(
          (message) => message.content,
        ),
        ...(persona === DEFAULT_PERSONA_ID ? {} : { persona }),
        // 궁합의 프롬프트·검사 버전. 궁합 키에만 넣는다. 다섯 주제의 키는 이 값이 없던 때와 같다.
        ...(args.theme === 'compatibility' ? { compatibility: COMPATIBILITY_PROMPT_VERSION } : {}),
      }),
    ),
  )

  const outcome = (generated: Generated, cache: 'hit' | 'miss', billed: boolean): ReadingOutcome => {
    const usage: TokenUsage = billed ? generated.usage : ZERO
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

  const stored = await Promise.all(plans.map((plan, index) => readCache(args, keys[index], plan)))
  if (stored.every((value) => value !== null)) {
    return outcome({ reading: assemble(plans, stored), attempts: 0, usage: ZERO, estimatedTokens: false }, 'hit', false)
  }

  const flightKey = keys.join('+')
  const running = args.inflight?.get(flightKey)
  if (running) return outcome(await running, 'hit', false)

  const work = produce(args, plans, keys, stored, started, persona)
  // 실패는 아래 await가 받는다. keepAlive 쪽에는 거절이 새지 않게 삼킨 것을 넘긴다.
  args.keepAlive?.(work.catch(() => undefined))
  const inflight = args.inflight
  if (inflight) {
    inflight.set(flightKey, work)
    // 표에서 지우는 일은 이 요청이 아니라 작업에 건다. 요청이 먼저 끊겨도 작업이 끝나면 지워진다.
    const forget = () => void inflight.delete(flightKey)
    work.then(forget, forget)
  }
  return outcome(await work, 'miss', true)
}

const ZERO: TokenUsage = { inputTokens: 0, outputTokens: 0, thoughtsTokens: 0 }

function assemble(plans: PartPlan[], values: unknown[]): Reading {
  return mergeParts(plans.map((plan, index) => plan.lift(values[index])))
}

/**
 * 캐시에 없는 조각만 동시에 받는다. 조각마다 따로 검증하고 따로 다시 부른다.
 * 한 조각이 끝내 실패해도 나머지는 끝까지 받아 캐시에 둔다. 손님이 다시 누르면 실패한 조각만 새로 받는다.
 */
async function produce(
  args: GenerateArgs,
  plans: PartPlan[],
  keys: string[],
  stored: Array<unknown | null>,
  started: number,
  persona: PersonaId,
): Promise<Generated> {
  const settled = await Promise.allSettled(
    plans.map((plan, index): Promise<PartResult> => {
      const cached = stored[index]
      if (cached !== null) return Promise.resolve({ value: cached, attempts: 0, usage: ZERO, estimatedTokens: false })
      return producePart(args, plan, keys[index], started, plans.length > 1, persona)
    }),
  )
  const failed = settled.find((result) => result.status === 'rejected')
  if (failed) throw failed.reason
  const parts = settled.map((result) => (result as PromiseFulfilledResult<PartResult>).value)
  const usage: TokenUsage = { ...ZERO }
  for (const part of parts) {
    usage.inputTokens += part.usage.inputTokens
    usage.outputTokens += part.usage.outputTokens
    usage.thoughtsTokens += part.usage.thoughtsTokens
  }
  return {
    reading: assemble(plans, parts.map((part) => part.value)),
    // 조각들은 동시에 돌았다. 가장 여러 번 부른 조각의 횟수가 이 풀이의 시도 횟수다.
    attempts: Math.max(...parts.map((part) => part.attempts)),
    usage,
    estimatedTokens: parts.some((part) => part.estimatedTokens),
  }
}

async function producePart(
  args: GenerateArgs,
  plan: PartPlan,
  key: string,
  started: number,
  split: boolean,
  persona: PersonaId,
): Promise<PartResult> {
  const base = args.log ?? defaultLog
  // 나눠 받는 풀이는 어느 조각의 일인지 로그에 적는다.
  const log: LogFn = split ? (entry) => base({ ...entry, part: plan.id }) : base
  const responseSchema = toGeminiSchema(plan.schema)
  const input = { theme: args.theme, preview: args.preview, charts: args.charts, part: plan.id, persona, relationship: args.relationship }
  const context = promptContext(input)
  const done = await runAttempts<unknown>({
    started,
    deadlineMs: args.deadlineMs,
    log,
    tags: { theme: args.theme, preview: args.preview },
    call: (retry, timeoutMs) =>
      args.provider.complete({
        messages: buildMessages({ ...input, retry }),
        temperature: 0.7,
        responseSchema,
        maxOutputTokens: plan.maxOutputTokens,
        timeoutMs,
        context,
      }),
    check: (text, truncated) => validate(text, truncated, plan, args.charts, persona, args.relationship),
  })
  await writeCache(args, key, done.value)
  // 나눠 받는 풀이는 조각마다 걸린 시간과 토큰을 남긴다. 어느 조각이 시한을 끌어당기는지 여기서 본다.
  if (split) log({ event: 'reading_part', theme: args.theme, attempts: done.attempts, ms: Date.now() - started, ...done.usage })
  return done
}

export interface AttemptPlan<T> {
  /** 요청을 받은 시각(Date.now()). 시한은 여기서부터 잰다. */
  started: number
  deadlineMs?: number
  log?: LogFn
  /** 로그 줄마다 같이 적는 값(theme, preview). */
  tags: Record<string, unknown>
  /** 모델을 한 번 부른다. retry가 있으면 앞 출력이 검증에 실패한 것이다. */
  call: (retry: { reason: string; previous: string } | undefined, timeoutMs: number) => Promise<LlmResponse>
  /**
   * 출력을 검사한다. reason은 재시도 프롬프트에 들어가는 지시문이다. 응답에는 싣지 않는다.
   * 로그에는 logReason을 쓴다(있으면). reason에 그 사람의 기둥이 들어가는 검사는 logReason을 같이 낸다.
   */
  check: (text: string, truncated: boolean) => { ok: true; value: T } | { ok: false; reason: string; logReason?: string }
}

/**
 * 모델 호출 → 검사 → 실패하면 이유를 붙여 한 번 재시도. 주제 풀이의 조각과 일일 풀이(daily-service.ts)가 같이 쓴다.
 * 끝내 실패하면 ReadingError(504 upstream_timeout, 502 upstream_error, 502 invalid_model_output)를 던진다.
 */
export async function runAttempts<T>(
  plan: AttemptPlan<T>,
): Promise<{ value: T; attempts: number; usage: TokenUsage; estimatedTokens: boolean }> {
  const { started, tags } = plan
  const deadlineMs = plan.deadlineMs ?? DEFAULT_DEADLINE_MS
  const log = plan.log ?? defaultLog
  const total: TokenUsage = { ...ZERO }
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
      // 시간 초과와, 다시 보내도 같은 답이 올 요청 오류(400·401·403·404)는 다시 부르지 않는다. 408·429와 5xx는 한 번 더 부른다.
      if (error.kind === 'timeout' || isPermanent(error)) break
      continue
    }
    total.inputTokens += response.usage.inputTokens
    total.outputTokens += response.usage.outputTokens
    total.thoughtsTokens += response.usage.thoughtsTokens
    estimatedTokens = estimatedTokens || response.estimatedTokens

    const checked = plan.check(response.text, response.truncated === true)
    if (!checked.ok) {
      last = { kind: 'invalid', reason: checked.reason }
      log({ event: 'reading_invalid', ...tags, attempt, reason: checked.logReason ?? checked.reason })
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
  // 검증 사유는 모델에게 주는 지시문이다. 로그(reading_invalid)에만 남기고 손님에게는 고정 문장을 준다.
  throw new ReadingError(502, 'invalid_model_output', '풀이를 끝까지 다듬지 못했습니다. 다시 시도해 주세요.')
}

/** 잘못된 요청, 키 문제, 없는 모델. 같은 요청을 다시 보내도 같은 답이 온다. */
const PERMANENT_STATUS = new Set([400, 401, 403, 404])

function isPermanent(error: LlmError): boolean {
  return error.kind === 'http' && error.status !== undefined && PERMANENT_STATUS.has(error.status)
}

/** 조각의 스키마를 본 뒤, 풀이의 칸으로 옮겨(lift) 글자 검사를 한다. 검증기는 그 조각에 있는 칸만 본다. */
function validate(
  text: string,
  truncated: boolean,
  plan: PartPlan,
  charts: Chart[],
  persona: PersonaId,
  relationship: PairRelationship | undefined,
): { ok: true; value: unknown } | { ok: false; reason: string; logReason?: string } {
  const parsed = parseModelJson(text)
  if (!parsed.ok) {
    return { ok: false, reason: truncated ? '출력이 길이 상한에서 잘렸습니다. 문장 수를 지키고 더 짧게 쓴다.' : parsed.reason }
  }
  const shaped = plan.schema.safeParse(normalizeReading(parsed.value))
  if (!shaped.success) return { ok: false, reason: formatZodError(shaped.error) }
  const lifted: ReadingPart = plan.lift(shaped.data)
  // 페르소나 전용 검사는 그 페르소나의 풀이에만 돈다. 어기면 다른 검사와 같이 한 번 다시 쓰게 하고, 또 어기면 502다.
  // 쉬운 말 검사는 모델이 쓴 여울이 계열 풀이(여울이, 밤눈이)에만 돈다. 스테이징 샌드박스의 문장 틀은 이 검사를 받지 않는다.
  const plain = personaWritesPlain(persona) ? [checkPlain] : []
  for (const check of [checkMinorReading, checkClaims, checkPairClaims, checkUncertain, checkTone, ...plain, ...personaChecks(persona)]) {
    const result = check(lifted, charts)
    if (!result.ok) return result
  }
  const related = checkRelationship(lifted, charts, relationship)
  if (!related.ok) return related
  return { ok: true, value: shaped.data }
}

/** 캐시가 고장 나도 풀이는 나가야 한다. 읽기 실패는 miss, 쓰기 실패는 버린다. 캐시에는 조각의 스키마를 통과한 값이 있다. */
async function readCache(args: GenerateArgs, key: string, plan: PartPlan): Promise<unknown | null> {
  try {
    const cached = await args.cache.get(key)
    if (!cached) return null
    const parsed = plan.schema.safeParse(JSON.parse(cached))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

async function writeCache(args: GenerateArgs, key: string, value: unknown): Promise<void> {
  try {
    await args.cache.set(key, JSON.stringify(value), args.ttlSeconds)
  } catch {
    // 저장 실패는 다음 요청이 다시 만들 뿐이다.
  }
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
