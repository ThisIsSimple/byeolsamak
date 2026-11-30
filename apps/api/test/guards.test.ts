import { describe, expect, it } from 'vitest'
import { caseLatencies, percentile } from '../src/eval/stats.js'
import { calculateChart } from '@byeolsamak/saju-engine'
import { MemoryCache } from '../src/cache/memory.js'
import { MockProvider, renderMockReading } from '../src/llm/mock.js'
import { checkMinorReading } from '../src/reading/age.js'
import { expectedFactLine } from '../src/reading/claims.js'
import { toGeminiSchema } from '../src/reading/gemini-schema.js'
import { normalizeReading } from '../src/reading/normalize.js'
import { buildMessages } from '../src/reading/prompts.js'
import { generateReading } from '../src/reading/service.js'
import { readingSchema } from '../src/reading/schema.js'

const child = calculateChart({
  nickname: '별',
  gender: 'female',
  calendar: 'solar',
  date: '2024-06-15',
  time: '10:00',
  birthplace: { name: '서울', longitude: 126.978 },
})

describe('gemini schema and aliases', () => {
  it('asks Gemini for body, lucky item, and a 12-month table', () => {
    const schema = toGeminiSchema(readingSchema('new-year-2027', false))
    const properties = schema.properties as Record<string, Record<string, unknown>>
    const section = properties.sections.items as { properties: Record<string, { type: string }> }
    const month = properties.months.items as { properties: Record<string, { type: string; description?: string }> }
    const lucky = properties.lucky.properties as Record<string, unknown>
    expect(section.properties.body.type).toBe('STRING')
    expect(section.properties.content).toBeUndefined()
    expect(lucky.item).toBeDefined()
    expect(lucky.direction).toBeDefined()
    expect(properties.months.minItems).toBe(12)
    expect(properties.months.maxItems).toBe(12)
    expect(month.properties.keyword.type).toBe('STRING')
    expect(month.properties.score.type).toBe('INTEGER')
    expect(month.properties.body.description).toContain('간지')
  })

  it('maps content and advice onto body before validation', () => {
    const reading = renderMockReading({
      theme: 'new-year-2027',
      preview: false,
      charts: [child],
      factLine: expectedFactLine([child]),
    })
    const aliased = {
      ...reading,
      sections: reading.sections.map((section) => ({ id: section.id, title: section.title, content: section.body })),
      months: reading.months?.map((month) => ({
        month: month.month,
        title: month.keyword,
        advice: month.body,
        point: String(month.score),
      })),
      lucky: { color: reading.lucky.color, number: reading.lucky.number, object: reading.lucky.item, dir: reading.lucky.direction },
    }
    const parsed = readingSchema('new-year-2027', false).safeParse(normalizeReading(aliased))
    expect(parsed.success).toBe(true)
  })
})

describe('minor readings', () => {
  it('rewrites adult themes for a 2024 birth', async () => {
    expect(child.daeun.activeIn2027.koreanAge).toBeLessThan(15)
    const prompt = buildMessages({
      theme: 'love-2027',
      preview: false,
      charts: [child],
      factLine: expectedFactLine([child]),
    })
      .map((message) => message.content)
      .join('\n')
    expect(prompt).toContain('친구와 가족만')
    const outcome = await generateReading({
      theme: 'love-2027',
      preview: false,
      charts: [child],
      provider: new MockProvider(),
      cache: new MemoryCache(),
      ttlSeconds: 60,
      rates: { inputUsdPerMtok: 0.75, outputUsdPerMtok: 3.75, usdKrw: 1400 },
    })
    const text = `${outcome.reading.summary}\n${outcome.reading.sections.map((section) => section.body).join('\n')}`
    expect(text).not.toMatch(/연애|투자|계약/)
    const adult = { ...outcome.reading, summary: '올해는 연애와 투자가 보여요.' }
    expect(checkMinorReading(adult, [child]).ok).toBe(false)
  })
})

describe('eval latency', () => {
  it('includes failed cases in the percentile input', () => {
    const latencies = caseLatencies([
      { ok: false, latencyMs: 73600 },
      { ok: true, latencyMs: 19000 },
    ])
    expect(latencies).toEqual([19000, 73600])
    expect(percentile(latencies, 0.95)).toBe(73600)
  })
})
