import type { TokenUsage } from './types.js'

export interface PriceRates {
  inputUsdPerMtok: number
  outputUsdPerMtok: number
  usdKrw: number
}

export function priceRatesFromEnv(env: EnvLike): PriceRates {
  return {
    // gemini-3.8-flash intro list price through 2026-12-31.
    inputUsdPerMtok: numberEnv(env.GEMINI_INPUT_USD_PER_MTOK, 0.75),
    outputUsdPerMtok: numberEnv(env.GEMINI_OUTPUT_USD_PER_MTOK, 3.75),
    usdKrw: numberEnv(env.USD_KRW, 1400),
  }
}

/** KRW estimate. Rounded to 0.01. This is not an invoice. */
export function estimateKrw(usage: TokenUsage, rates: PriceRates): number {
  const usd =
    (usage.inputTokens * rates.inputUsdPerMtok + usage.outputTokens * rates.outputUsdPerMtok) / 1_000_000
  return Math.round(usd * rates.usdKrw * 100) / 100
}

export interface EnvLike {
  GEMINI_API_KEY?: string
  GEMINI_MODEL?: string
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
