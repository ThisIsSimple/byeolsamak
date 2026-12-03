import { readingCacheKey } from '../cache/key.js'
import type { ReadingCache } from '../cache/memory.js'
import { estimateKrw, type PriceRates } from '../llm/pricing.js'
import type { LlmProvider, TokenUsage } from '../llm/types.js'
import { toGeminiSchema } from '../reading/gemini-schema.js'
import { parseModelJson, runAttempts, type LogFn } from '../reading/service.js'
import { TODAY_SCORE_PROMPT_VERSION } from '../version.js'
import { TODAY_SCORE_THEME, finishTodayScore, todayScoreDraftSchema, validateTodayScore, type TodayScoreDraft, type TodayScoreFacts, type TodayScoreReading } from './today-score.js'
import { buildTodayScoreMessages, todayScorePromptContext } from './today-score-prompts.js'

/** 문장 칸이 열한 개라 일일 풀이(1024)보다 넉넉히 둔다. 생각 토큰도 이 안에서 쓴다. */
const TODAY_SCORE_OUTPUT_TOKENS = 3072

export type TodayScoreUsage = TokenUsage & { estimatedTokens: boolean; estimatedKrw: number; latencyMs: number }

export interface TodayScoreOutcome {
  /** 미리보기는 모델을 부르지 않는다: cache는 none, reading은 null이다. */
  cache: 'hit' | 'miss' | 'none'
  attempts: number
  provider: LlmProvider['id']
  model: string
  reading: TodayScoreReading | null
  usage: TodayScoreUsage
}

interface Generated {
  draft: TodayScoreDraft
  attempts: number
  usage: TokenUsage
  estimatedTokens: boolean
}

export type TodayScoreInflightMap = Map<string, Promise<Generated>>

export interface TodayScoreArgs {
  on: string
  preview: boolean
  facts: TodayScoreFacts
  provider: LlmProvider
  cache: ReadingCache
  ttlSeconds: number
  rates: PriceRates
  deadlineMs?: number
  inflight?: TodayScoreInflightMap
  log?: LogFn
}

/**
 * 캐시 키. 재료: 계산 버전과 엔진(readingCacheKey가 붙인다), 오늘의 운세 점수 버전, 제공자, 모델, `on`, 프롬프트 문장.
 * 프롬프트에는 원국, 일진, 점수와 원인, 행운 항목이 들어 있다. 닉네임, 생년월일, 출생지, 성별은 없다.
 */
export async function todayScoreCacheKey(args: Pick<TodayScoreArgs, 'on' | 'facts' | 'provider'>): Promise<string> {
  return readingCacheKey({
    provider: args.provider.id,
    model: args.provider.model,
    theme: TODAY_SCORE_THEME,
    today: TODAY_SCORE_PROMPT_VERSION,
    on: args.on,
    prompt: buildTodayScoreMessages({ facts: args.facts }).map((message) => message.content),
  })
}

const ZERO: TokenUsage = { inputTokens: 0, outputTokens: 0, thoughtsTokens: 0 }

export async function generateTodayScoreReading(args: TodayScoreArgs): Promise<TodayScoreOutcome> {
  const started = Date.now()
  const base = { provider: args.provider.id, model: args.provider.model }
  const free = (cache: 'hit' | 'none', reading: TodayScoreReading | null): TodayScoreOutcome => ({
    ...base,
    cache,
    attempts: 0,
    reading,
    usage: { ...ZERO, estimatedTokens: false, estimatedKrw: 0, latencyMs: Date.now() - started },
  })
  // 미리보기는 점수와 행운 항목만이다. 그 값은 엔진이 냈으니 모델을 부르지 않는다.
  if (args.preview) return free('none', null)

  const key = await todayScoreCacheKey(args)
  const stored = await readCache(args, key)
  if (stored) return free('hit', finishTodayScore(stored, args.facts))

  const running = args.inflight?.get(key)
  if (running) return free('hit', finishTodayScore((await running).draft, args.facts))

  const work = produce(args, key, started)
  args.inflight?.set(key, work)
  try {
    const generated = await work
    return {
      ...base,
      cache: 'miss',
      attempts: generated.attempts,
      reading: finishTodayScore(generated.draft, args.facts),
      usage: {
        ...generated.usage,
        estimatedTokens: generated.estimatedTokens,
        estimatedKrw: estimateKrw(generated.usage, args.rates),
        latencyMs: Date.now() - started,
      },
    }
  } finally {
    args.inflight?.delete(key)
  }
}

async function produce(args: TodayScoreArgs, key: string, started: number): Promise<Generated> {
  const responseSchema = toGeminiSchema(todayScoreDraftSchema)
  const context = todayScorePromptContext(args.facts)
  const done = await runAttempts<TodayScoreDraft>({
    started,
    deadlineMs: args.deadlineMs,
    log: args.log,
    tags: { theme: TODAY_SCORE_THEME, preview: false },
    call: (retry, timeoutMs) =>
      args.provider.complete({
        messages: buildTodayScoreMessages({ facts: args.facts, retry }),
        temperature: 0.7,
        responseSchema,
        maxOutputTokens: TODAY_SCORE_OUTPUT_TOKENS,
        timeoutMs,
        context,
      }),
    check: (text, truncated) => {
      const parsed = parseModelJson(text)
      if (!parsed.ok) {
        return { ok: false, reason: truncated ? '출력이 길이 상한에서 잘렸습니다. 칸마다 글자 수를 지키고 더 짧게 쓴다.' : parsed.reason }
      }
      const checked = validateTodayScore(parsed.value, args.facts)
      return checked.ok ? { ok: true, value: checked.draft } : checked
    },
  })
  try {
    await args.cache.set(key, JSON.stringify(done.value), args.ttlSeconds)
  } catch {
    // 저장 실패는 다음 요청이 다시 만들 뿐이다.
  }
  return { draft: done.value, attempts: done.attempts, usage: done.usage, estimatedTokens: done.estimatedTokens }
}

async function readCache(args: TodayScoreArgs, key: string): Promise<TodayScoreDraft | null> {
  try {
    const cached = await args.cache.get(key)
    if (!cached) return null
    const checked = validateTodayScore(JSON.parse(cached), args.facts)
    return checked.ok ? checked.draft : null
  } catch {
    return null
  }
}
