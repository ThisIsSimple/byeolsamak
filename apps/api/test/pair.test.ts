import { calculateChart, calculatePair } from '@byeolsamak/saju-engine'
import { describe, expect, it } from 'vitest'
import { createApp } from '../src/api/app.js'
import { MemoryCache } from '../src/cache/memory.js'
import { MockProvider, renderMockReading } from '../src/llm/mock.js'
import { priceRatesFromEnv } from '../src/llm/pricing.js'
import { checkPairClaims } from '../src/reading/claims.js'
import { pairFacts } from '../src/reading/facts.js'
import { checkPlain } from '../src/reading/plain.js'
import { buildMessages, promptContext } from '../src/reading/prompts.js'
import { readingSchema, type Reading } from '../src/reading/schema.js'

// 지어낸 입력이다. 실제 사람의 생일이 아니다.
const person = { nickname: '모래', gender: 'female', calendar: 'solar', date: '1995-03-15', time: '14:30', birthplace: { name: '서울', longitude: 126.978 } } as const
const other = { ...person, nickname: '별', gender: 'male', date: '1990-05-15' } as const
/** 乙亥 己卯 乙巳 癸未 */
const a = calculateChart(person)
/** 庚午 辛巳 庚辰 癸未 */
const b = calculateChart(other)
const charts = [a, b]

function mockReading(preview: boolean): Reading {
  const context = promptContext({ theme: 'compatibility', preview, charts })
  return readingSchema('compatibility', preview).parse(renderMockReading(context)) as Reading
}

const withBasis = (reading: Reading, basis: string): Reading => ({
  ...reading,
  sections: reading.sections.map((section, index) => (index === 0 ? { ...section, basis } : section)),
})
const withBody = (reading: Reading, body: string): Reading => ({
  ...reading,
  sections: reading.sections.map((section, index) => (index === 0 ? { ...section, body } : section)),
})

describe('two people', () => {
  it('writes [두 사람 사이] in Korean only, from calculatePair', () => {
    const pair = calculatePair(a, b)
    // 乙·庚 천간합(금), 亥(첫째 연지)·巳(둘째 월지) 충, 未(첫째 시지)·午(둘째 연지) 육합.
    expect(pair.dayStem?.relation).toMatchObject({ kind: '천간합', ko: ['을', '경'], element: '금' })
    expect(pair.others).toContainEqual(expect.objectContaining({ kind: '충', ko: ['해', '사'], positions: ['year', 'month'] }))
    for (const preview of [false, true]) {
      const block = pairFacts(pair, preview)
      expect(block).not.toMatch(/\p{Script=Han}/u)
      expect(block).toContain('두 일간은 을·경 천간합(금)이다.')
      // 두 글자는 붙여 쓰지 않는다. 붙이면 '신해'처럼 간지로 읽힌다.
      expect(block).not.toMatch(/[자축인묘진사오미신유술해]{2} (?:충|육합|형|파|해|원진)/)
      expect(block.includes('연지(띠)')).toBe(!preview)
      expect(block.includes('그 밖의 맞물림')).toBe(!preview)
      const prompt = buildMessages({ theme: 'compatibility', preview, charts })[1].content
      expect(prompt).toContain(block)
      expect(prompt).toContain('[두 사람 사이]의 값')
    }
  })

  it('names who gives and who receives, with Korean particles that fit', () => {
    const block = pairFacts(calculatePair(a, b), false)
    expect(block).toContain('첫째 손님에게 둘째 손님은')
    expect(block).not.toMatch(/손님는|손님가|목가|금가|목를|금를/)
  })

  it('leaves the five themes without the block', () => {
    const prompt = buildMessages({ theme: 'natal', preview: false, charts: [a], part: 'opening' })[1].content
    expect(prompt).not.toContain('[두 사람 사이]')
  })

  it('accepts the mock reading, and rejects a basis that names a relation the two do not have', () => {
    for (const preview of [false, true]) {
      const reading = mockReading(preview)
      expect(reading.sections.some((section) => section.basis?.includes('을·경 천간합'))).toBe(true)
      expect(checkPairClaims(reading, charts)).toEqual({ ok: true })
      expect(checkPlain(reading, charts)).toEqual({ ok: true })
    }
    const reading = mockReading(false)
    for (const basis of ['일간 을·경 · 을·경 합', '해·사 충 · 미·오 육합', '을경 천간합', '해 · 사 충', '일간 을 · 일지 사']) {
      expect(checkPairClaims(withBasis(reading, basis), charts), basis).toEqual({ ok: true })
    }
    for (const basis of ['자·오 충', '사·진 원진', '을·경 천간충', '해·오 육합']) {
      const result = checkPairClaims(withBasis(reading, basis), charts)
      expect(result.ok, basis).toBe(false)
      if (!result.ok) {
        expect(result.reason).toContain('[두 사람 사이]에 없는 관계')
        // 로그에는 손님의 글자를 남기지 않는다.
        expect(result.logReason).not.toMatch(/[갑을병정무기경신임계자축인묘진사오미신유술해][ ·]/)
        expect(result.logReason).not.toContain(basis)
      }
    }
  })

  it('reads only the basis line, so everyday words in the body pass', () => {
    const reading = mockReading(false)
    expect(checkPairClaims(withBody(reading, '자·오 충이라는 말은 본문에서 보지 않아요. 충분히 쉬고 합격 소식을 기다려요.'), charts)).toEqual({ ok: true })
    expect(checkPairClaims(withBasis(reading, '일간 을 · 충분한 수'), charts)).toEqual({ ok: true })
    // 한 사람만이면 묻지 않는다.
    expect(checkPairClaims(withBasis(reading, '자·오 충'), [a])).toEqual({ ok: true })
  })

  it('keeps relation names out of the plain body', () => {
    const reading = mockReading(false)
    for (const word of ['육합', '원진', '천간합']) {
      expect(checkPlain(withBody(reading, `두 사람은 ${word}이라 잘 맞아요.`), charts).ok, word).toBe(false)
    }
    expect(checkPlain(withBody(reading, '두 사람은 합격 소식을 충분히 기다려요.'), charts)).toEqual({ ok: true })
  })

  it('answers the compatibility route with the pair, and the single-person routes without it', async () => {
    const app = createApp({ provider: new MockProvider(), cache: new MemoryCache(), ttlSeconds: 60, rates: priceRatesFromEnv({}) })
    const post = (path: string, body: unknown) =>
      app.request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const pair = (await (await post('/v1/readings/compatibility', { personA: person, personB: other, preview: true })).json()) as Record<string, unknown>
    expect(pair.pair).toEqual(JSON.parse(JSON.stringify(calculatePair(a, b))))
    const swapped = (await (await post('/v1/readings/compatibility', { personA: other, personB: person, preview: true })).json()) as { pair: { dayStem: { tenGods: string[] } } }
    expect(swapped.pair.dayStem.tenGods).toEqual([...calculatePair(a, b).dayStem!.tenGods].reverse())
    const single = (await (await post('/v1/readings/natal', { person, preview: true })).json()) as Record<string, unknown>
    expect('pair' in single).toBe(false)
  })
})
