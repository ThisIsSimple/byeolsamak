import { healthResponseSchema, readingResponseSchema, themesResponseSchema } from '@byeolsamak/contracts'
import { describe, expect, it } from 'vitest'
import { createApp } from '../src/api/app.js'
import { DEFAULT_CORS_ORIGINS, corsOriginsFromEnv } from '../src/api/cors.js'
import { MemoryCache } from '../src/cache/memory.js'
import { MockProvider } from '../src/llm/mock.js'

const WEB = 'https://saju.yeodam.ai'
const OTHER = 'https://evil.example'

function makeApp(corsOrigins?: string[]) {
  return createApp({ provider: new MockProvider(), cache: new MemoryCache(), corsOrigins })
}

const body = JSON.stringify({
  person: {
    nickname: '모래',
    gender: 'female',
    calendar: 'solar',
    date: '1995-03-15',
    time: '14:30',
    birthplace: { name: '서울', longitude: 126.978 },
  },
  preview: true,
})

function corsHeaders(response: Response): string[] {
  return [...response.headers.keys()].filter((name) => name.startsWith('access-control-'))
}

describe('paths', () => {
  it('serves /v1 and keeps /api/v1 as a transition alias', async () => {
    const app = makeApp()
    for (const prefix of ['/v1', '/api/v1']) {
      const health = await app.request(`${prefix}/health`)
      expect(health.status).toBe(200)
      healthResponseSchema.parse(await health.json())
      const reading = await app.request(`${prefix}/readings/natal`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
      })
      expect(reading.status).toBe(200)
    }
    const themes = themesResponseSchema.parse(await (await app.request('/v1/themes')).json())
    expect(themes.compatibility.path).toBe('/v1/readings/compatibility')
    expect((await app.request('/health')).status).toBe(404)
  })

  it('answers in the shape the contracts package promises', async () => {
    const response = await makeApp().request('/v1/readings/new-year-2027', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
    })
    const parsed = readingResponseSchema.parse(await response.json())
    expect(parsed.sample).toBe(true)
    expect(parsed.charts[0].pillars.day.hanja).toMatch(/^[一-鿿]{2}$/)
  })
})

describe('input range', () => {
  it('answers 400 invalid_chart for birthdays the engine does not support', async () => {
    const app = makeApp()
    const person = JSON.parse(body).person
    for (const patch of [
      { date: '1800-01-01' },
      { date: '2300-12-31' },
      { date: '2028-01-01' },
      { calendar: 'lunar', isLeapMonth: true, date: '2021-04-15' },
      { calendar: 'lunar', date: '2024-01-30' },
    ]) {
      const response = await app.request('/v1/readings/natal', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ person: { ...person, ...patch }, preview: true }),
      })
      expect(response.status, JSON.stringify(patch)).toBe(400)
      const json = (await response.json()) as { error: { code: string } }
      expect(json.error.code).toBe('invalid_chart')
    }
  })
})

describe('compatibility', () => {
  const app = makeApp()
  const person = JSON.parse(body).person
  const post = (payload: unknown) =>
    app.request('/v1/readings/compatibility', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    })

  it('keeps the two charts apart and equal to each single chart', async () => {
    const other = { ...person, nickname: '별', gender: 'male', date: '1990-05-15' }
    const pair = readingResponseSchema.parse(await (await post({ personA: person, personB: other })).json())
    const single = async (who: unknown) =>
      readingResponseSchema.parse(
        await (
          await app.request('/v1/readings/natal', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ person: who, preview: true }),
          })
        ).json(),
      ).charts[0]
    // 궁합의 차트는 각자 따로 계산한 차트와 같다. 평균내거나 섞지 않는다.
    expect(pair.charts).toHaveLength(2)
    expect(pair.charts[0]).toEqual(await single(person))
    expect(pair.charts[1]).toEqual(await single(other))
    expect(pair.charts[0].elements).toEqual({ 목: 3, 화: 1, 토: 2, 금: 0, 수: 2 })
    expect(pair.charts[1].elements).toEqual({ 목: 0, 화: 2, 토: 2, 금: 3, 수: 1 })
    for (const chart of pair.charts) {
      expect(Object.values(chart.elements).reduce((sum, count) => sum + count, 0)).toBe(8)
    }
    expect(pair.reading.months).toBeUndefined()
    expect(pair.reading.factLine).toBe(
      '모래 사주 연주 乙亥(을해) 월주 己卯(기묘) 일주 乙巳(을사) 시주 癸未(계미) | 오행 목 3 화 1 토 2 금 0 수 2 || 별 사주 연주 庚午(경오) 월주 辛巳(신사) 일주 庚辰(경진) 시주 癸未(계미) | 오행 목 0 화 2 토 2 금 3 수 1 | 2027세운 丁未(정미)',
    )
    // 순서를 바꾸면 다른 풀이다(첫째 손님이 바뀐다).
    const swapped = readingResponseSchema.parse(await (await post({ personA: other, personB: person })).json())
    expect(swapped.cache).toBe('miss')
    expect(swapped.charts[0]).toEqual(pair.charts[1])
  })

  it('accepts the same person twice and a partner with no birth time', async () => {
    const twin = readingResponseSchema.parse(await (await post({ personA: person, personB: { ...person, nickname: '모래2' } })).json())
    expect(twin.charts[0].pillars).toEqual(twin.charts[1].pillars)
    expect(twin.reading.factLine).toContain('모래 사주')
    expect(twin.reading.factLine).toContain('|| 모래2 사주')

    const unknown = readingResponseSchema.parse(
      await (await post({ personA: person, personB: { ...person, nickname: '별', time: null, date: '2024-02-04' } })).json(),
    )
    expect(unknown.charts[0].pillars.hour?.hanja).toBe('癸未')
    expect(unknown.charts[1].pillars.hour).toBeNull()
    expect(Object.values(unknown.charts[1].elements).reduce((sum, count) => sum + count, 0)).toBe(6)
    expect(unknown.reading.factLine).toContain('별 사주 연주 癸卯(계묘) 월주 乙丑(을축) 일주 戊戌(무술) 시주 없음')
    // 한쪽이 절입일 시간 모름이면 그 사람 차트에만 깃발이 선다.
    expect(unknown.charts[0].uncertain).toEqual([])
    expect(unknown.charts[1].uncertain).toEqual(['year', 'month', 'daeun'])
    expect(unknown.charts[1].caveats?.some((line) => line.includes('입춘'))).toBe(true)

    // 한쪽 입력이 틀리면 전체가 400이다.
    const bad = await post({ personA: person, personB: { ...person, date: '1800-01-01' } })
    expect(bad.status).toBe(400)
  })
})

describe('CORS', () => {
  it('allows the web origin on a simple request and on preflight', async () => {
    const app = makeApp()
    const get = await app.request('/v1/health', { headers: { origin: WEB } })
    expect(get.headers.get('access-control-allow-origin')).toBe(WEB)
    expect(get.headers.get('vary')).toContain('Origin')

    const preflight = await app.request('/v1/readings/natal', {
      method: 'OPTIONS',
      headers: {
        origin: WEB,
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type',
      },
    })
    expect(preflight.status).toBe(204)
    expect(preflight.headers.get('access-control-allow-origin')).toBe(WEB)
    expect(preflight.headers.get('access-control-allow-methods')).toContain('POST')
    expect(preflight.headers.get('access-control-allow-headers')).toContain('content-type')

    const post = await app.request('/v1/readings/natal', {
      method: 'POST',
      headers: { origin: 'http://localhost:5173', 'content-type': 'application/json' },
      body,
    })
    expect(post.status).toBe(200)
    expect(post.headers.get('access-control-allow-origin')).toBe('http://localhost:5173')
  })

  it('sends no CORS header to any other origin', async () => {
    const app = makeApp()
    const get = await app.request('/v1/health', { headers: { origin: OTHER } })
    expect(get.status).toBe(200)
    expect(corsHeaders(get)).toEqual([])

    const preflight = await app.request('/v1/readings/natal', {
      method: 'OPTIONS',
      headers: { origin: OTHER, 'access-control-request-method': 'POST' },
    })
    expect(corsHeaders(preflight)).toEqual([])
    expect(preflight.status).toBe(404)

    const post = await app.request('/v1/readings/natal', {
      method: 'POST',
      headers: { origin: OTHER, 'content-type': 'application/json' },
      body,
    })
    expect(corsHeaders(post)).toEqual([])

    expect(corsHeaders(await app.request('/v1/health'))).toEqual([])
  })

  it('reads the allowlist from CORS_ALLOW_ORIGINS and never accepts *', async () => {
    expect(corsOriginsFromEnv({})).toEqual([...DEFAULT_CORS_ORIGINS])
    expect(corsOriginsFromEnv({ CORS_ALLOW_ORIGINS: ' ' })).toEqual([...DEFAULT_CORS_ORIGINS])
    expect(corsOriginsFromEnv({ CORS_ALLOW_ORIGINS: 'https://a.example/, https://b.example' })).toEqual([
      'https://a.example',
      'https://b.example',
    ])
    expect(corsOriginsFromEnv({ CORS_ALLOW_ORIGINS: '*' })).toEqual([...DEFAULT_CORS_ORIGINS])

    const app = makeApp(corsOriginsFromEnv({ CORS_ALLOW_ORIGINS: 'https://a.example,*' }))
    const listed = await app.request('/v1/health', { headers: { origin: 'https://a.example' } })
    expect(listed.headers.get('access-control-allow-origin')).toBe('https://a.example')
    expect(corsHeaders(await app.request('/v1/health', { headers: { origin: WEB } }))).toEqual([])
    expect(corsHeaders(await app.request('/v1/health', { headers: { origin: OTHER } }))).toEqual([])
  })
})

describe('worker execution context', () => {
  it('keeps the generation alive through ctx.waitUntil and still works without a context', async () => {
    const app = makeApp()
    const kept: Array<Promise<unknown>> = []
    const ctx = { waitUntil: (work: Promise<unknown>) => void kept.push(work), passThroughOnException: () => {}, props: {} }
    const post = () => new Request('https://api.saju.yeodam.ai/v1/readings/natal', { method: 'POST', headers: { 'content-type': 'application/json' }, body })
    // Worker: fetch(request, env, ctx). 생성 한 번이 waitUntil에 걸린다.
    expect((await app.fetch(post(), {}, ctx)).status).toBe(200)
    expect(kept).toHaveLength(1)
    // 캐시 히트는 걸 것이 없다.
    expect((await app.fetch(post(), {}, ctx)).status).toBe(200)
    expect(kept).toHaveLength(1)
    // Node: 실행 문맥이 없어도 그대로 답한다.
    expect((await makeApp().fetch(post())).status).toBe(200)
  })
})
