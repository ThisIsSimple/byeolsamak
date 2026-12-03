import type { DailyChart, Today } from '@byeolsamak/saju-engine'
import { readingCacheKey } from '../cache/key.js'
import type { ReadingCache } from '../cache/memory.js'
import { estimateKrw, type PriceRates } from '../llm/pricing.js'
import type { LlmProvider, TokenUsage } from '../llm/types.js'
import { DAILY_PROMPT_VERSION } from '../version.js'
import { DAILY_THEME, dailyDraftSchema, finishDaily, validateDaily, type DailyDraft, type DailyReading } from './daily.js'
import { buildDailyMessages, dailyPromptContext } from './daily-prompts.js'
import { toGeminiSchema } from './gemini-schema.js'
import { DEFAULT_PERSONA_ID, type PersonaId } from './personas.js'
import { parseModelJson, runAttempts } from './service.js'

/** line 60자와 body 200자, 그리고 생각 토큰의 몫. 주제 풀이의 미리보기(2048)보다 작다. */
const DAILY_OUTPUT_TOKENS = 1024

export interface DailyOutcome {
  theme: typeof DAILY_THEME
  on: string
  preview: boolean
  persona: PersonaId
  cache: 'hit' | 'miss'
  attempts: number
  provider: LlmProvider['id']
  model: string
  chart: DailyChart
  today: Today
  reading: DailyReading
  usage: TokenUsage & { estimatedTokens: boolean; estimatedKrw: number; latencyMs: number }
}

interface DailyGenerated {
  draft: DailyDraft
  attempts: number
  usage: TokenUsage
  estimatedTokens: boolean
}

export type DailyInflightMap = Map<string, Promise<DailyGenerated>>

export interface DailyArgs {
  /** 풀이할 날(한국 날짜, YYYY-MM-DD). today는 이 날짜로 calculateToday()가 낸 값이어야 한다. */
  on: string
  preview: boolean
  chart: DailyChart
  today: Today
  /** 권한 검사는 부르는 쪽(api/app.ts)이 한다. */
  persona?: PersonaId
  provider: LlmProvider
  cache: ReadingCache
  ttlSeconds: number
  rates: PriceRates
  deadlineMs?: number
  inflight?: DailyInflightMap
  log?: (entry: Record<string, unknown>) => void
}

/**
 * 일일 풀이의 캐시 키. 재료: 계산·프롬프트 버전과 엔진(readingCacheKey가 붙인다), 일일 풀이 버전, 제공자, 모델, theme `daily`,
 * `on`, preview, 프롬프트 문장(원국의 기둥·오행과 그날의 일진이 들어 있다), 그리고 기본이 아닌 페르소나의 id.
 * 닉네임, 생년월일, 출생지, 성별은 프롬프트에도 키에도 없다. 같은 명식·같은 날·같은 페르소나면 누가 불러도 같은 키다.
 * 기본 페르소나는 주제 풀이와 같이 id를 넣지 않는다: persona 없는 요청과 yeoul 요청이 같은 키를 쓴다.
 */
export async function dailyCacheKey(args: Pick<DailyArgs, 'on' | 'preview' | 'chart' | 'today' | 'persona' | 'provider'>): Promise<string> {
  const persona = args.persona ?? DEFAULT_PERSONA_ID
  return readingCacheKey({
    provider: args.provider.id,
    model: args.provider.model,
    theme: DAILY_THEME,
    daily: DAILY_PROMPT_VERSION,
    on: args.on,
    preview: args.preview,
    prompt: buildDailyMessages({ preview: args.preview, chart: args.chart, today: args.today, persona }).map((message) => message.content),
    ...(persona === DEFAULT_PERSONA_ID ? {} : { persona }),
  })
}

const ZERO: TokenUsage = { inputTokens: 0, outputTokens: 0, thoughtsTokens: 0 }

export async function generateDailyReading(args: DailyArgs): Promise<DailyOutcome> {
  const started = Date.now()
  const persona = args.persona ?? DEFAULT_PERSONA_ID
  const key = await dailyCacheKey(args)

  const outcome = (generated: DailyGenerated, cache: 'hit' | 'miss', billed: boolean): DailyOutcome => {
    const usage: TokenUsage = billed ? generated.usage : ZERO
    return {
      theme: DAILY_THEME,
      on: args.on,
      preview: args.preview,
      persona,
      cache,
      attempts: billed ? generated.attempts : 0,
      provider: args.provider.id,
      model: args.provider.model,
      chart: args.chart,
      today: args.today,
      reading: finishDaily(generated.draft, args.chart),
      usage: {
        ...usage,
        estimatedTokens: billed ? generated.estimatedTokens : false,
        estimatedKrw: billed ? estimateKrw(usage, args.rates) : 0,
        latencyMs: Date.now() - started,
      },
    }
  }

  const stored = await readCache(args, key, persona)
  if (stored) return outcome({ draft: stored, attempts: 0, usage: ZERO, estimatedTokens: false }, 'hit', false)

  const running = args.inflight?.get(key)
  if (running) return outcome(await running, 'hit', false)

  const work = produce(args, key, persona, started)
  if (!args.inflight) return outcome(await work, 'miss', true)
  args.inflight.set(key, work)
  try {
    return outcome(await work, 'miss', true)
  } finally {
    args.inflight.delete(key)
  }
}

async function produce(args: DailyArgs, key: string, persona: PersonaId, started: number): Promise<DailyGenerated> {
  const facts = { chart: args.chart, today: args.today }
  const prompt = { preview: args.preview, chart: args.chart, today: args.today, persona }
  const responseSchema = toGeminiSchema(dailyDraftSchema)
  const context = dailyPromptContext(prompt)
  const done = await runAttempts<DailyDraft>({
    started,
    deadlineMs: args.deadlineMs,
    log: args.log,
    tags: { theme: DAILY_THEME, preview: args.preview },
    call: (retry, timeoutMs) =>
      args.provider.complete({
        messages: buildDailyMessages({ ...prompt, retry }),
        temperature: 0.7,
        responseSchema,
        maxOutputTokens: DAILY_OUTPUT_TOKENS,
        timeoutMs,
        context,
      }),
    check: (text, truncated) => {
      const parsed = parseModelJson(text)
      if (!parsed.ok) {
        return { ok: false, reason: truncated ? '출력이 길이 상한에서 잘렸습니다. 문장 수를 지키고 더 짧게 쓴다.' : parsed.reason }
      }
      // 길이를 넘거나 규칙을 어긴 문장은 자르거나 고치지 않는다. 이유를 붙여 한 번 다시 쓰게 하고, 또 어기면 502다.
      const checked = validateDaily(parsed.value, facts, persona)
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

/** 캐시가 고장 나도 풀이는 나가야 한다. 저장된 글도 지금의 검사를 다시 통과해야 쓴다. */
async function readCache(args: DailyArgs, key: string, persona: PersonaId): Promise<DailyDraft | null> {
  try {
    const cached = await args.cache.get(key)
    if (!cached) return null
    const checked = validateDaily(JSON.parse(cached), { chart: args.chart, today: args.today }, persona)
    return checked.ok ? checked.draft : null
  } catch {
    return null
  }
}
