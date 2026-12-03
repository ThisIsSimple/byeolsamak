import { glossaryResponseSchema, manseResponseSchema, todayScoreResponseSchema } from '@byeolsamak/contracts'
import { AREA_IDS, MINOR_AREA_IDS, SINSAL12, STAGES, calculateDailyChart } from '@byeolsamak/saju-engine'
import { describe, expect, it } from 'vitest'
import { createApp } from '../src/api/app.js'
import { koreanToday } from '../src/api/views.js'
import { MemoryCache } from '../src/cache/memory.js'
import { GLOSSARY, GLOSSARY_GROUPS } from '../src/content/glossary.js'
import { MockProvider } from '../src/llm/mock.js'
import type { LlmProvider, LlmRequest, LlmResponse } from '../src/llm/types.js'
import { createSandboxApp, SANDBOX_DEMO_KEY } from '../src/sandbox/app.js'
import { LUCKY_TABLE } from '../src/today-score/lucky.js'
import { checkTodayScore, draftTodayScore, todayScoreFactsOf, type TodayScoreDraft } from '../src/today-score/today-score.js'

// 지어낸 입력이다. 응답에서 찾기 쉽게 흔하지 않은 값을 쓴다.
const guest = { nickname: '모래', gender: 'female' as const, calendar: 'solar' as const, date: '1995-03-15', time: '14:30', birthplace: { name: '강릉', longitude: 128.876 } }
const RECEIVED = ['1995-03-15', '1995', '14:30', '강릉', '128.876', 'female']
const ON = '2026-12-04'

const send = (app: { request: (path: string, init: RequestInit) => Response | Promise<Response> }, path: string, payload: unknown, headers: Record<string, string> = {}) =>
  app.request(path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(payload) })

/** 부른 횟수를 세고, 정해 둔 출력이 있으면 차례로 낸 뒤 mock으로 넘긴다. */
class CountingProvider implements LlmProvider {
  readonly id = 'mock' as const
  readonly model = 'mock'
  calls: LlmRequest[] = []
  private readonly mock = new MockProvider()
  constructor(private readonly scripted: string[] = []) {}
  async complete(request: LlmRequest): Promise<LlmResponse> {
    this.calls.push(request)
    const next = this.scripted.shift()
    if (next !== undefined) return { text: next, estimatedTokens: true, usage: { inputTokens: 1, outputTokens: 1, thoughtsTokens: 0 } }
    return this.mock.complete(request)
  }
}

function makeApp(provider: LlmProvider = new MockProvider(), logs: Array<Record<string, unknown>> = [], cache = new MemoryCache()) {
  return createApp({ provider, cache, log: (entry) => logs.push(entry) })
}

describe('POST /v1/readings/today-score', () => {
  it('answers scores, time slots, a five-day trend, lucky items and the sentences', async () => {
    const response = await send(makeApp(), '/v1/readings/today-score', { on: ON, person: guest })
    expect(response.status).toBe(200)
    const json = todayScoreResponseSchema.parse(await response.json())
    expect(json.theme).toBe('today-score')
    expect(json.cache).toBe('miss')
    expect(json.fortune.areas.map((area) => area.id)).toEqual([...AREA_IDS])
    expect(json.fortune.slots.map((slot) => slot.id)).toEqual(['morning', 'afternoon', 'night'])
    expect(json.fortune.trend.map((item) => item.offset)).toEqual([-2, -1, 0, 1, 2])
    expect(json.fortune.trend[2].total).toBe(json.fortune.total)
    expect(json.fortune.trend[2].pillar.hanja).toBe(json.today.pillar.hanja)
    for (const score of [json.fortune.total, ...json.fortune.areas.map((area) => area.score), ...json.fortune.slots.map((slot) => slot.score)]) {
      expect(score).toBeGreaterThanOrEqual(30)
      expect(score).toBeLessThanOrEqual(98)
    }
    expect(json.lucky.numbers).toEqual(LUCKY_TABLE[json.lucky.element].numbers)
    expect(json.reading?.areas.map((area) => area.id)).toEqual([...AREA_IDS])
    expect(json.reading?.factLine).toContain(`일진 ${json.today.pillar.hanja}`)
  })

  it('gives the same numbers for the same chart and day, and a cache hit the second time', async () => {
    const provider = new CountingProvider()
    const app = makeApp(provider)
    const first = todayScoreResponseSchema.parse(await (await send(app, '/v1/readings/today-score', { on: ON, person: guest })).json())
    const second = todayScoreResponseSchema.parse(await (await send(app, '/v1/readings/today-score', { on: ON, person: { ...guest, nickname: '다른이름' } })).json())
    expect(second.cache).toBe('hit')
    expect(provider.calls).toHaveLength(1)
    expect(second.fortune).toEqual(first.fortune)
    expect(second.lucky).toEqual(first.lucky)
    const nextDay = todayScoreResponseSchema.parse(await (await send(app, '/v1/readings/today-score', { on: '2026-12-05', person: guest })).json())
    expect(nextDay.fortune.trend[1].total).toBe(first.fortune.total)
  })

  it('does not call the model for a preview', async () => {
    const provider = new CountingProvider()
    const response = await send(makeApp(provider), '/v1/readings/today-score', { on: ON, person: guest, preview: true })
    const json = todayScoreResponseSchema.parse(await response.json())
    expect(provider.calls).toHaveLength(0)
    expect(json.cache).toBe('none')
    expect(json.reading).toBeUndefined()
    expect(json.usage.estimatedKrw).toBe(0)
  })

  it('uses the friends and family areas for a young guest, and rejects grown-up words', async () => {
    const child = { calendar: 'solar', date: '2016-06-01', hourBranch: '午' }
    const json = todayScoreResponseSchema.parse(await (await send(makeApp(), '/v1/readings/today-score', { on: ON, person: child })).json())
    expect(json.fortune.areas.map((area) => area.id)).toEqual([...MINOR_AREA_IDS])
    expect(JSON.stringify(json.reading)).not.toMatch(/연애|투자|계약/)

    const facts = todayScoreFactsOf(calculateDailyChart({ calendar: 'solar', date: '2016-06-01', time: null, hourBranch: '午' }), ON)
    const draft: TodayScoreDraft = draftTodayScore(facts, () => 0)
    expect(checkTodayScore(draft, facts)).toEqual({ ok: true })
    const bad = { ...draft, areas: draft.areas.map((area, index) => (index === 1 ? { ...area, body: '친구와 데이트처럼 즐거운 시간을 보내요. 마음이 편해요.' } : area)) }
    expect(checkTodayScore(bad, facts)).toMatchObject({ ok: false })
  })

  it('retries once when the sentences break a rule, then answers', async () => {
    const facts = todayScoreFactsOf(calculateDailyChart({ ...guest, time: '14:30' }), ON)
    const good = draftTodayScore(facts, () => 0)
    const scored = { ...good, total: `${good.total} 오늘은 72점이에요.` }
    const provider = new CountingProvider([JSON.stringify(scored)])
    const logs: Array<Record<string, unknown>> = []
    const response = await send(makeApp(provider, logs), '/v1/readings/today-score', { on: ON, person: guest })
    const json = todayScoreResponseSchema.parse(await response.json())
    expect(json.attempts).toBe(2)
    expect(provider.calls).toHaveLength(2)
    expect(provider.calls[1].messages.at(-1)?.content).toContain('점수 숫자')
    expect(logs.some((entry) => entry.event === 'reading_invalid')).toBe(true)
  })

  it('rejects a ganji that is not in the facts and an unknown area order', () => {
    const facts = todayScoreFactsOf(calculateDailyChart({ ...guest, time: '14:30' }), ON)
    const good = draftTodayScore(facts, () => 0)
    const allowed = new Set([facts.fortune.pillar.hanja, ...Object.values(facts.chart.pillars).flatMap((pillar) => (pillar ? [pillar.hanja] : []))])
    const stranger = ['甲子', '乙丑', '丙寅', '丁卯'].find((ganji) => !allowed.has(ganji) && !facts.fortune.slots.some((slot) => slot.pillars.some((p) => p.hanja === ganji)) && !facts.fortune.trend.some((t) => t.pillar.hanja === ganji))!
    expect(checkTodayScore({ ...good, line: `${stranger}의 기운이 들어와요.` }, facts)).toMatchObject({ ok: false })
    expect(checkTodayScore({ ...good, areas: [...good.areas].reverse() }, facts)).toMatchObject({ ok: false })
  })

  it('gives back none of the birth details, in the response, the logs or the cache', async () => {
    const logs: Array<Record<string, unknown>> = []
    const cache = new MemoryCache()
    const response = await send(makeApp(new MockProvider(), logs, cache), '/v1/readings/today-score', { on: ON, person: guest })
    const text = await response.text()
    const json = JSON.parse(text) as Record<string, unknown>
    expect(Object.keys(json).sort()).toEqual(Object.keys(todayScoreResponseSchema.shape).filter((key) => key !== 'environment').sort())
    for (const value of RECEIVED) expect(text, value).not.toContain(value)
    // 닉네임은 사실 줄(reading.factLine)에서만 손님을 부르는 말로 나온다.
    expect(JSON.stringify({ ...json, reading: null })).not.toContain('모래')
    const stored = JSON.stringify([...(cache as unknown as { entries: Map<string, unknown> }).entries.values()])
    for (const value of [...RECEIVED, '모래']) expect(stored, value).not.toContain(value)
    for (const value of [...RECEIVED, '모래']) expect(JSON.stringify(logs), value).not.toContain(value)
  })

  it('answers 400 for a day out of range and for a bad body', async () => {
    const app = makeApp()
    expect((await send(app, '/v1/readings/today-score', { on: '2200-01-01', person: guest })).status).toBe(400)
    expect((await send(app, '/v1/readings/today-score', { on: '2026-13-01', person: guest })).status).toBe(400)
    expect((await send(app, '/v1/readings/today-score', { person: guest })).status).toBe(400)
  })
})

describe('POST /v1/manse', () => {
  it('answers the full table without the birth details', async () => {
    const response = await send(makeApp(), '/v1/manse', { person: { ...guest, nickname: undefined }, on: ON })
    expect(response.status).toBe(200)
    const text = await response.text()
    const json = manseResponseSchema.parse(JSON.parse(text))
    expect(Object.keys(JSON.parse(text)).sort()).toEqual(['charts', 'manse', 'on', 'requestId'])
    expect(json.manse.seun.map((cell) => cell.year)).toEqual([2021, 2022, 2023, 2024, 2025, 2026, 2027, 2028, 2029, 2030])
    expect(json.manse.wolun.months).toHaveLength(12)
    expect(json.manse.pillars.day.stem.tenGod).toBe('일간')
    for (const value of RECEIVED) expect(text, value).not.toContain(value)
    // 대운에는 나이만 있다.
    for (const cell of json.manse.daeun.pillars) expect(Object.keys(cell).sort()).toEqual(['age', 'hanja', 'ko', 'stage', 'tenGodBranch', 'tenGodStem'])
  })

  it('takes a nickname but never sends it back', async () => {
    const text = await (await send(makeApp(), '/v1/manse', { person: guest, on: ON })).text()
    expect(text).not.toContain('모래')
  })

  it('uses the Korean date of today when on is missing', async () => {
    const json = manseResponseSchema.parse(await (await send(makeApp(), '/v1/manse', { person: guest })).json())
    expect(json.on).toBe(koreanToday())
    expect(koreanToday(Date.UTC(2026, 11, 3, 15, 30))).toBe('2026-12-04')
  })

  it('answers 400 for a reference year out of range', async () => {
    const response = await send(makeApp(), '/v1/manse', { person: guest, on: '2099-01-01' })
    expect(response.status).toBe(400)
    expect(await response.text()).not.toContain('2099-01-01')
  })
})

describe('GET /v1/glossary', () => {
  it('serves every entry under a known group', async () => {
    const json = glossaryResponseSchema.parse(await (await makeApp().request('/v1/glossary')).json())
    expect(json.entries).toHaveLength(GLOSSARY.length)
    expect(json.groups.map((group) => group.id)).toEqual([...GLOSSARY_GROUPS])
  })

  it('has unique ids that match their group, short points and a 해요체 body', () => {
    const ids = GLOSSARY.map((entry) => entry.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const entry of GLOSSARY) {
      expect(entry.id.startsWith(`${entry.group}:`), entry.id).toBe(true)
      expect(entry.points.length, entry.id).toBeGreaterThanOrEqual(2)
      expect(entry.points.length, entry.id).toBeLessThanOrEqual(4)
      for (const point of entry.points) expect(point.length, `${entry.id} ${point}`).toBeLessThanOrEqual(60)
      expect(entry.body.length, entry.id).toBeGreaterThanOrEqual(250)
      expect(entry.body.length, entry.id).toBeLessThanOrEqual(650)
      expect(entry.body, entry.id).not.toMatch(/니다(?=[.!?\s]|$)/m)
    }
  })

  it('explains every name the engine can put in the table', () => {
    const ids = new Set(GLOSSARY.map((entry) => entry.id))
    const names = [
      ...STAGES.map((name) => `stage:${name}`),
      ...SINSAL12.map((name) => `sinsal12:${name}`),
      ...['천간합', '천간충', '육합', '삼합', '반합', '방합', '충', '형', '파', '해', '원진'].map((name) => `relation:${name}`),
      ...['비견', '겁재', '식신', '상관', '편재', '정재', '편관', '정관', '편인', '정인'].map((name) => `tengod:${name}`),
      ...['천을귀인', '태극귀인', '문창귀인', '문곡귀인', '학당귀인', '금여록', '건록', '양인살', '현침살', '괴강살', '백호살', '탕화살', '홍염살'].map((name) => `sinsal:${name}`),
      ...'甲乙丙丁戊己庚辛壬癸'.split('').map((name) => `stem:${name}`),
      ...'子丑寅卯辰巳午未申酉戌亥'.split('').map((name) => `branch:${name}`),
      ...['목', '화', '토', '금', '수'].map((name) => `element:${name}`),
    ]
    for (const id of names) expect(ids.has(id), id).toBe(true)
  })
})

describe('sandbox', () => {
  const app = createSandboxApp({ log: () => {} })
  const token = async () => {
    const response = await send(app, '/v1/auth/token', { api_key: SANDBOX_DEMO_KEY })
    return ((await response.json()) as { access_token: string }).access_token
  }

  it('answers today, manse and glossary with the same engine values and template sentences', async () => {
    const auth = { authorization: `Bearer ${await token()}` }
    const sandbox = todayScoreResponseSchema.parse(await (await send(app, '/v1/readings/today-score', { on: ON, person: guest }, auth)).json())
    const production = todayScoreResponseSchema.parse(await (await send(makeApp(), '/v1/readings/today-score', { on: ON, person: guest })).json())
    expect(sandbox.environment).toBe('sandbox')
    expect(sandbox.fortune).toEqual(production.fortune)
    expect(sandbox.lucky).toEqual(production.lucky)
    expect(sandbox.reading?.line).toBeTruthy()
    const again = todayScoreResponseSchema.parse(await (await send(app, '/v1/readings/today-score', { on: ON, person: guest }, auth)).json())
    expect(again.reading).toEqual(sandbox.reading)

    const manse = await send(app, '/v1/manse', { person: guest, on: ON }, auth)
    expect(manseResponseSchema.parse(await manse.json()).environment).toBe('sandbox')
    const glossary = await app.request('/v1/glossary', { headers: auth })
    expect(glossary.status).toBe(200)
  })

  it('asks for a token on the new paths', async () => {
    expect((await send(app, '/v1/readings/today-score', { on: ON, person: guest })).status).toBe(401)
    expect((await send(app, '/v1/manse', { person: guest })).status).toBe(401)
    expect((await app.request('/v1/glossary')).status).toBe(401)
  })
})

describe('production auth', () => {
  it('asks for a token on the new paths', async () => {
    const app = createApp({ provider: new MockProvider(), cache: new MemoryCache(), auth: { signingSecret: 'test-live-secret-not-real' }, log: () => {} })
    expect((await send(app, '/v1/readings/today-score', { on: ON, person: guest })).status).toBe(401)
    expect((await send(app, '/v1/manse', { person: guest })).status).toBe(401)
    expect((await app.request('/v1/glossary')).status).toBe(401)
  })
})
