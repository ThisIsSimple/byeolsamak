import type { ReadingCache } from '../cache/memory.js'
import { estimateKrw, type PriceRates } from '../llm/pricing.js'
import type { TokenUsage } from '../llm/types.js'
import { parseModelJson, runAttempts, type AttemptPlan } from './service.js'

type Generated<T> = Awaited<ReturnType<typeof runAttempts<T>>>
export type ShortInflight<T> = Map<string, Promise<Generated<T>>>

interface ShortPlan<T> extends Omit<AttemptPlan<T>, 'check'> {
  key: string
  cache: ReadingCache
  ttlSeconds: number
  rates: PriceRates
  inflight?: ShortInflight<T>
  validate: (value: unknown) => { ok: true; draft: T } | { ok: false; reason: string; logReason?: string }
}

/** 짧은 단일 응답은 캐시에서도 같은 검사를 거친다. 함께 기다린 요청의 사용량은 0이다. */
export async function generateShort<T>(plan: ShortPlan<T>) {
  const { key, cache, inflight, validate } = plan
  const empty: TokenUsage = { inputTokens: 0, outputTokens: 0, thoughtsTokens: 0 }
  function result(draft: T, generated?: Generated<T>) {
    const usage = generated?.usage ?? empty
    return {
      draft, cache: generated ? 'miss' as const : 'hit' as const,
      attempts: generated?.attempts ?? 0,
      usage: { ...usage, estimatedTokens: generated?.estimatedTokens ?? false, estimatedKrw: estimateKrw(usage, plan.rates), latencyMs: Date.now() - plan.started },
    }
  }
  try {
    const stored = await cache.get(key)
    if (stored) {
      const checked = validate(JSON.parse(stored))
      if (checked.ok) return result(checked.draft)
    }
  } catch { /* 캐시를 읽지 못하면 새로 생성한다. */ }
  const pending = inflight?.get(key)
  if (pending) return result((await pending).value)

  async function produce() {
    const done = await runAttempts<T>({
      ...plan,
      check: (text, truncated) => {
        const parsed = parseModelJson(text)
        if (!parsed.ok) return { ok: false, reason: truncated ? '출력이 길이 상한에서 잘렸습니다. 문장 수를 지키고 더 짧게 쓴다.' : parsed.reason }
        const checked = validate(parsed.value)
        return checked.ok ? { ok: true, value: checked.draft } : checked
      },
    })
    try {
      await cache.set(key, JSON.stringify(done.value), plan.ttlSeconds)
    } catch { /* 저장 실패 시에도 생성한 풀이를 돌려준다. */ }
    return done
  }
  const work = produce()
  inflight?.set(key, work)
  try {
    const done = await work
    return result(done.value, done)
  } finally {
    inflight?.delete(key)
  }
}
