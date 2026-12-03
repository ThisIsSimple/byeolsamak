import type { TokenUsage } from './types.js'

export interface PriceRates {
  inputUsdPerMtok: number
  outputUsdPerMtok: number
  usdKrw: number
}

export function priceRatesFromEnv(env: EnvLike): PriceRates {
  return {
    // gemini-4-hydrogen paid list price. Confirm on https://ai.google.dev/gemini-api/docs/pricing
    inputUsdPerMtok: numberEnv(env.GEMINI_INPUT_USD_PER_MTOK, 1.5),
    outputUsdPerMtok: numberEnv(env.GEMINI_OUTPUT_USD_PER_MTOK, 7.5),
    usdKrw: numberEnv(env.USD_KRW, 1400),
  }
}

/** KRW estimate. Rounded to 0.01. This is not an invoice. */
export function estimateKrw(
  usage: Pick<TokenUsage, 'inputTokens' | 'outputTokens'> & { thoughtsTokens?: number },
  rates: PriceRates,
): number {
  // 생각 토큰은 출력 단가로 과금된다.
  const output = usage.outputTokens + (usage.thoughtsTokens ?? 0)
  const usd = (usage.inputTokens * rates.inputUsdPerMtok + output * rates.outputUsdPerMtok) / 1_000_000
  return Math.round(usd * rates.usdKrw * 100) / 100
}

export interface EnvLike {
  GEMINI_API_KEY?: string
  GEMINI_MODEL?: string
  /** low(기본) | medium | high | off. off나 빈 값이면 thinkingConfig를 보내지 않는다. */
  GEMINI_THINKING_LEVEL?: string
  /** 풀이 한 건의 전체 시한(ms). 기본 45000. */
  READING_DEADLINE_MS?: string
  GEMINI_INPUT_USD_PER_MTOK?: string
  GEMINI_OUTPUT_USD_PER_MTOK?: string
  USD_KRW?: string
  LLM_PROVIDER?: string
  CACHE_TTL_SECONDS?: string
  CORS_ALLOW_ORIGINS?: string
}

function numberEnv(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === '') return fallback
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed < 0) return fallback
  return parsed
}
