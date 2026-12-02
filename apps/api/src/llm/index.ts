import type { EnvLike } from './pricing.js'
import { GeminiProvider, thinkingLevelFromEnv } from './gemini.js'
import { MockProvider } from './mock.js'
import type { LlmProvider } from './types.js'

export function createProviderFromEnv(env: EnvLike): LlmProvider {
  const forced = env.LLM_PROVIDER?.trim()
  const key = env.GEMINI_API_KEY?.trim()
  if (forced === 'mock' || (!key && forced !== 'gemini')) return new MockProvider()
  if (!key) throw new Error('LLM_PROVIDER=gemini 인데 GEMINI_API_KEY가 없습니다.')
  return new GeminiProvider({
    apiKey: key,
    model: env.GEMINI_MODEL,
    thinkingLevel: thinkingLevelFromEnv(env.GEMINI_THINKING_LEVEL),
  })
}

/** 풀이 캐시를 두는 시간. CACHE_TTL_SECONDS가 없거나 틀리면 7일. */
export const DEFAULT_CACHE_TTL_SECONDS = 7 * 24 * 60 * 60

export function cacheTtlSeconds(env: EnvLike): number {
  const parsed = Number(env.CACHE_TTL_SECONDS)
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_CACHE_TTL_SECONDS
  return Math.floor(parsed)
}

export { GeminiProvider, MockProvider }
export { LlmError } from './types.js'
export type { LlmProvider, LlmRequest, LlmResponse, TokenUsage } from './types.js'
