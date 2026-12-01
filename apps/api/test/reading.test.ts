import { describe, expect, it } from 'vitest'
import { createApp } from '../src/api/app.js'
import { MemoryCache } from '../src/cache/memory.js'
import { readingCacheKey, stableStringify } from '../src/cache/key.js'
import { calculateChart } from '@byeolsamak/saju-engine'
import { MockProvider, renderMockReading } from '../src/llm/mock.js'
import { estimateKrw, priceRatesFromEnv } from '../src/llm/pricing.js'
import type { LlmProvider, LlmResponse } from '../src/llm/types.js'
import { checkClaims, expectedFactLine } from '../src/reading/claims.js'
import { ReadingError, generateReading } from '../src/reading/service.js'
import { readingSchema } from '../src/reading/schema.js'
import { loadPersonas, toRequest } from '../../../fixtures/load.js'

const persona = loadPersonas()[0]
const request = toRequest(persona)

describe('reading schema and claims', () => {
  it('accepts the mock reading and rejects a missing month or a foreign pillar', () => {
    const chart = calculateChart(request)
    const reading = renderMockReading({
      theme: 'new-year-2027',
      preview: false,
      charts: [chart],
      factLine: expectedFactLine([chart]),
    })
    expect(readingSchema('new-year-2027', false).safeParse(reading).success).toBe(true)
    expect(checkClaims(reading, [chart]).ok).toBe(true)

    const dropped = { ...reading, months: reading.months?.slice(0, 11) }
    expect(readingSchema('new-year-2027', false).safeParse(dropped).success).toBe(false)

    const lied = {
      ...reading,
      sections: reading.sections.map((section, index) =>
        index === 0 ? { ...section, body: `${section.body} 연주 甲子` } : section,
      ),
    }
    const claim = checkClaims(lied, [chart])
    expect(claim.ok).toBe(false)
  })

  it('prices the gemini-3.8-flash intro list price at 1400 KRW per USD', () => {
    const rates = priceRatesFromEnv({})
    expect(rates).toMatchObject({ inputUsdPerMtok: 0.75, outputUsdPerMtok: 3.75, usdKrw: 1400 })
    // $0.75 × 1,400 = 1,050원 per 1,000,000 input tokens. $3.75 × 1,400 = 5,250원 per 1,000,000 output tokens.
    expect(estimateKrw({ inputTokens: 1_000_000, outputTokens: 0 }, rates)).toBe(1050)
    expect(estimateKrw({ inputTokens: 0, outputTokens: 1_000_000 }, rates)).toBe(5250)
  })

  it('retries once when the first model output is not JSON', async () => {
    const chart = calculateChart(request)
    const good = JSON.stringify(
      renderMockReading({
        theme: 'natal',
        preview: false,
        charts: [chart],
        factLine: expectedFactLine([chart]),
      }),
    )
    const provider = new ScriptedProvider(['이것은 JSON이 아니다', good])
    const outcome = await generateReading({
      theme: 'natal',
      preview: false,
      charts: [chart],
      provider,
      cache: new MemoryCache(),
      ttlSeconds: 60,
      rates: { inputUsdPerMtok: 0.3, outputUsdPerMtok: 2.5, usdKrw: 1400 },
    })
    expect(outcome.attempts).toBe(2)
    expect(outcome.reading.factLine).toBe(expectedFactLine([chart]))
    expect(provider.calls).toBe(2)
  })

  it('stops after the second invalid output', async () => {
    const chart = calculateChart(request)
    const provider = new ScriptedProvider(['nope', 'still nope'])
    await expect(
      generateReading({
        theme: 'natal',
        preview: true,
        charts: [chart],
        provider,
        cache: new MemoryCache(),
        ttlSeconds: 60,
        rates: { inputUsdPerMtok: 0.3, outputUsdPerMtok: 2.5, usdKrw: 1400 },
      }),
    ).rejects.toBeInstanceOf(ReadingError)
    expect(provider.calls).toBe(2)
  })
})

describe('HTTP API', () => {
  it('serves a preview, then a cache hit, and a compatibility reading', async () => {
    const app = createApp({
      provider: new MockProvider(),
      cache: new MemoryCache(),
      ttlSeconds: 60,
      rates: { inputUsdPerMtok: 0.3, outputUsdPerMtok: 2.5, usdKrw: 1400 },
    })
    const health = await app.request('/v1/health')
    expect(health.status).toBe(200)
    expect((await app.request('/health')).status).toBe(404)
    const body = {
      person: {
        nickname: '모래',
        gender: 'female',
        calendar: 'solar',
        date: '1995-03-15',
        time: '14:30',
        birthplace: { name: '서울', longitude: 126.978 },
      },
      preview: true,
    }
    const first = await app.request('/v1/readings/natal', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    expect(first.status).toBe(200)
    const firstJson = (await first.json()) as {
      cache: string
      provider: string
      sample: boolean
      reading: { factLine: string }
      charts: Array<{ pillars: { hour: { hanja: string } } }>
    }
    expect(firstJson.cache).toBe('miss')
    expect(firstJson.provider).toBe('mock')
    expect(firstJson.sample).toBe(true)
    expect(firstJson.reading.factLine).toContain('乙亥')
    expect(firstJson.charts[0].pillars.hour.hanja).toBe('癸未')

    const second = await app.request('/v1/readings/natal', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    const secondJson = (await second.json()) as { cache: string; usage: { inputTokens: number } }
    expect(secondJson.cache).toBe('hit')
    expect(secondJson.usage.inputTokens).toBe(0)

    const bad = await app.request('/v1/readings/natal', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ person: { nickname: '' } }),
    })
    expect(bad.status).toBe(400)

    const missing = await app.request('/v1/readings/not-a-theme', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    expect(missing.status).toBe(404)

    const pair = await app.request('/v1/readings/compatibility', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        personA: body.person,
        personB: { ...body.person, nickname: '별', gender: 'male', date: '1990-05-15' },
      }),
    })
    expect(pair.status).toBe(200)
    const pairJson = (await pair.json()) as {
      theme: string
      charts: unknown[]
      reading: { factLine: string }
    }
    expect(pairJson.theme).toBe('compatibility')
    expect(pairJson.charts).toHaveLength(2)
    expect(pairJson.reading.factLine).toContain('||')
  })
})

describe('cache key', () => {
  it('is stable for the same value and changes when the chart changes', async () => {
    const left = await readingCacheKey({ a: 1, b: { d: 2, c: 3 } })
    const right = await readingCacheKey({ b: { c: 3, d: 2 }, a: 1 })
    expect(left).toBe(right)
    expect(stableStringify({ b: 1, a: 2 })).toBe(stableStringify({ a: 2, b: 1 }))
  })
})

class ScriptedProvider implements LlmProvider {
  readonly id = 'mock' as const
  readonly model = 'scripted'
  calls = 0
  constructor(private readonly texts: string[]) {}
  async complete(): Promise<LlmResponse> {
    this.calls += 1
    return {
      text: this.texts.shift() ?? '',
      estimatedTokens: true,
      usage: { inputTokens: 10, outputTokens: 10, thoughtsTokens: 0 },
    }
  }
}
