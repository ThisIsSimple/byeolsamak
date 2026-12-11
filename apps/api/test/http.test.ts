import {
  dailyReadingResponseSchema,
  errorResponseSchema,
  healthResponseSchema,
  manseResponseSchema,
  pairViewSchema,
  readingResponseSchema,
  themesResponseSchema,
} from '@byeolsamak/contracts'
import { describe, expect, it } from 'vitest'
import { createApp } from '../src/api/app.js'
import { signLiveApiKey } from '../src/auth/live.js'
import { DEFAULT_CORS_ORIGINS, corsOriginsFromEnv } from '../src/api/cors.js'
import { MemoryCache } from '../src/cache/memory.js'
import { MockProvider } from '../src/llm/mock.js'
import { LlmError, type LlmProvider } from '../src/llm/types.js'

const WEB = 'https://byeolsamak.com'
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
      const text = await response.text()
      const json = errorResponseSchema.parse(JSON.parse(text))
      expect(json.error.code).toBe('invalid_chart')
      // 무엇이 틀렸는지만 말한다. 받은 날짜나 바꿔 본 양력 날짜를 되풀이하지 않는다.
      expect(text, text).not.toMatch(/\d{4}-\d{2}-\d{2}: |1800|2300|2028|2021년|2024년/)
    }
  })
})

describe('birthplace is optional', () => {
  const NO_PLACE = '출생지를 받지 않아 진태양시 보정을 하지 않았다.'
  // 양력 1995-06-15 13:10. 서울 진태양시면 12:37 午시(丙午), 출생지가 없으면 13:10 未시(丁未).
  const person = { nickname: '모래', gender: 'female', calendar: 'solar', date: '1995-06-15', time: '13:10' }
  const seoul = { ...person, birthplace: { name: '서울' } }
  const send = (app: ReturnType<typeof makeApp>, path: string, payload: unknown) =>
    app.request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) })

  it('reads a theme without true solar time when the birthplace is missing', async () => {
    const app = makeApp()
    const response = await send(app, '/v1/readings/natal', { person, preview: true })
    expect(response.status).toBe(200)
    const json = readingResponseSchema.parse(await response.json())
    expect(json.charts[0].pillars.hour?.hanja).toBe('丁未')
    expect(json.charts[0].caveats).toContain(NO_PLACE)
    expect(json.charts[0].uncertain).toEqual([])
    const withPlace = readingResponseSchema.parse(await (await send(app, '/v1/readings/natal', { person: seoul, preview: true })).json())
    expect(withPlace.charts[0].pillars.hour?.hanja).toBe('丙午')
    expect(withPlace.charts[0].caveats ?? []).not.toContain(NO_PLACE)
  })

  it('takes compatibility with one or both birthplaces missing', async () => {
    const app = makeApp()
    for (const [personA, personB] of [
      [person, seoul],
      [seoul, person],
      [person, person],
    ]) {
      const response = await send(app, '/v1/readings/compatibility', { personA, personB, preview: true })
      expect(response.status).toBe(200)
      const json = readingResponseSchema.parse(await response.json())
      expect(json.charts.map((chart) => chart.pillars.hour?.hanja)).toEqual([personA, personB].map((p) => ('birthplace' in p ? '丙午' : '丁未')))
    }
  })

  it('computes 만세력 without a birthplace', async () => {
    const app = makeApp()
    const { nickname: _nickname, ...anonymous } = person
    const response = await send(app, '/v1/manse', { person: anonymous, on: '2026-12-05' })
    expect(response.status).toBe(200)
    const json = manseResponseSchema.parse(await response.json())
    expect(json.charts[0].pillars.hour?.hanja).toBe('丁未')
    expect(json.charts[0].caveats).toContain(NO_PLACE)
  })

  it('still rejects a birthplace without a name', async () => {
    const app = makeApp()
    const response = await send(app, '/v1/readings/natal', { person: { ...person, birthplace: { longitude: 126.978 } }, preview: true })
    expect(response.status).toBe(400)
    expect(errorResponseSchema.parse(await response.json()).error.code).toBe('invalid_input')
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
    // 브라우저의 화면 코드가 요청 ID 헤더를 읽을 수 있다.
    expect(get.headers.get('access-control-expose-headers')).toContain('x-request-id')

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
    const post = () => new Request('https://api.byeolsamak.com/v1/readings/natal', { method: 'POST', headers: { 'content-type': 'application/json' }, body })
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

describe('personal data', () => {
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
  // 지어낸 입력이다. 응답에서 찾기 쉽게 흔하지 않은 값을 쓴다.
  const guest = { nickname: '모래', gender: 'female', calendar: 'solar', date: '1995-03-15', time: '14:30', birthplace: { name: '강릉', longitude: 128.876 } }
  const partner = { nickname: '도토리', gender: 'male', calendar: 'solar', date: '1990-05-15', time: '06:10', birthplace: { name: '목포', longitude: 126.392 } }
  /** 받은 값과, 거기서 바로 나오는 날짜·시각. 응답, 로그, 캐시 어디에도 없어야 한다. */
  const RECEIVED = ['1995-03-15', '1995', '14:30', '강릉', '128.876', '1990-05-15', '1990', '06:10', '목포', '126.392', 'female', '"male"']
  const send = (app: ReturnType<typeof makeApp>, path: string, payload: unknown) =>
    app.request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) })

  it('answers with a request ID and the computed chart, and gives back none of the birth details it was given', async () => {
    const app = makeApp()
    const single = await send(app, '/v1/readings/natal', { person: guest })
    const pair = await send(app, '/v1/readings/compatibility', { personA: guest, personB: partner })
    for (const [response, long] of [[single, true], [pair, false]] as const) {
      expect(response.status).toBe(200)
      const text = await response.text()
      const json = JSON.parse(text) as Record<string, unknown> & { requestId: string; charts: Array<Record<string, unknown>>; reading: unknown }
      // 응답에는 계약에 적힌 필드만 있다. outline은 긴 본편이 있는 주제에만 온다(칸 제목뿐이다). 궁합에는 없다.
      // pair(두 사람 사이)는 궁합에만 온다. persona는 요청에 적었을 때만, environment·sandboxTemplateVersion·seed는 스테이징 샌드박스만 싣는다.
      const absent = ['persona', 'environment', 'sandboxTemplateVersion', 'seed', ...(long ? ['pair'] : ['outline'])]
      expect(Object.keys(json).sort()).toEqual(Object.keys(readingResponseSchema.shape).filter((key) => !absent.includes(key)).sort())
      for (const chart of json.charts) expect(Object.keys(chart).sort()).toEqual(['caveats', 'elements', 'pillars', 'uncertain'])
      // 두 사람 사이는 계산 결과뿐이다. 계약의 모양 그대로다.
      if (!long) expect(pairViewSchema.strict().safeParse(json.pair).success).toBe(true)
      expect(json.requestId).toMatch(UUID)
      expect(response.headers.get('x-request-id')).toBe(json.requestId)
      for (const value of RECEIVED) expect(text, value).not.toContain(value)
      // 닉네임은 풀이 문장에서 손님을 부르는 말로만 나온다.
      expect(JSON.stringify(json.reading)).toContain('모래')
      expect(JSON.stringify({ ...json, reading: null })).not.toContain('모래')
    }
    // 요청마다 다른 ID다. 부른 쪽이 보낸 값은 쓰지 않는다.
    const again = await app.request('/v1/readings/natal', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-request-id': 'member-1995-03-15' },
      body: JSON.stringify({ person: guest }),
    })
    expect(again.headers.get('x-request-id')).toMatch(UUID)
    expect(again.headers.get('x-request-id')).not.toBe(single.headers.get('x-request-id'))
  })

  it('writes the calculation notes without the date or the time they are about', async () => {
    const app = makeApp()
    // 진태양시로 전날이 되는 시각, 건너뛴 벽시계 시각, 입춘 당일에 시간 모름.
    for (const [patch, word, hidden] of [
      [{ date: '1992-01-01', time: '00:20' }, '전날', ['1992', '1991', '00:20', '23:4']],
      [{ date: '1961-08-10', time: '00:10' }, '건너뛴', ['1961', '00:10', '00:40']],
      [{ date: '2024-02-04', time: null }, '입춘', ['2024', '02-04', '17:2']],
      // 균시차 하나로 시주가 갈린다(진태양시 14:51 未시, 경도만 보정하면 15:03 申시).
      [
        { calendar: 'lunar', date: '2000-01-26', time: '15:26', birthplace: { name: '울산 북구', longitude: 129.361 } },
        '균시차',
        ['2000', '03-01', '15:26', '15:03', '14:51', '울산', '129.36'],
      ],
    ] as const) {
      const response = await send(app, '/v1/readings/natal', { person: { ...guest, ...patch }, preview: true })
      expect(response.status, word).toBe(200)
      const json = readingResponseSchema.parse(await response.json())
      const notes = (json.charts[0].caveats ?? []).join(' ')
      expect(notes, word).toContain(word)
      for (const value of hidden) expect(notes, value).not.toContain(value)
      if (word === '균시차') expect(json.charts[0].uncertain).toEqual(['hour'])
    }
  })

  it('names the request in every error and repeats no value it was sent', async () => {
    const app = makeApp()
    const cases: Array<[string, unknown, number, string]> = [
      ['/v1/readings/natal', { person: { ...guest, calendar: 'lunar', date: '2027-12-10' } }, 400, 'invalid_chart'],
      ['/v1/readings/natal', { person: { ...guest, gender: 'born-1995-03-15' } }, 400, 'invalid_input'],
      ['/v1/readings/natal', { person: { ...guest, date: '95.03.15' } }, 400, 'invalid_input'],
      ['/v1/readings/born-1995-03-15', { person: guest }, 404, 'unknown_theme'],
    ]
    for (const [path, payload, status, code] of cases) {
      const response = await send(app, path, payload)
      expect(response.status, code).toBe(status)
      const text = await response.text()
      const json = errorResponseSchema.parse(JSON.parse(text))
      expect(json.error.code).toBe(code)
      expect(json.requestId).toMatch(UUID)
      expect(response.headers.get('x-request-id')).toBe(json.requestId)
      // 성별 칸의 오류는 고를 수 있는 값(male | female)을 알려 준다. 그것은 받은 값이 아니다.
      const sent = ['1995-03-15', '1995', '14:30', '강릉', '128.876', '2027-12-10', '2028-01-06', '95.03.15', 'born', '모래']
      for (const value of sent) expect(text, `${code}: ${value}`).not.toContain(value)
    }
    const broken = await app.request('/v1/readings/natal', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"person":' })
    expect(errorResponseSchema.parse(await broken.json())).toMatchObject({ error: { code: 'invalid_json' } })
  })

  it('keeps only the request ID in logs, and no birth detail in the cache', async () => {
    const logs: Array<Record<string, unknown>> = []
    const stored: Array<[string, string]> = []
    const cache = new MemoryCache()
    const spy = { get: (key: string) => cache.get(key), set: (key: string, value: string, ttl: number) => (stored.push([key, value]), cache.set(key, value, ttl)) }
    const mock = new MockProvider()
    let calls = 0
    // 첫 호출은 제공자 오류(로그 llm_error), 둘째는 정상. 셋째 요청에서는 제공자 밖의 오류가 난다(로그 internal_error).
    const provider: LlmProvider = {
      id: 'mock',
      model: mock.model,
      complete: (request) => {
        calls += 1
        if (calls === 1) return Promise.reject(new LlmError('http', 'Gemini 오류 (503)', 503, 'overloaded'))
        if (calls === 3) return Promise.reject(new TypeError('unexpected 1995-03-15 14:30'))
        return mock.complete(request)
      },
    }
    const app = createApp({ provider, cache: spy, log: (entry) => logs.push(entry) })
    // 호출 순서로 오류를 내므로 한 번에 받는 미리보기로 본다. mock의 미리보기 문장에 '모래'라는 낱말이 있어 닉네임을 바꿔 보낸다.
    const ok = await send(app, '/v1/readings/natal', { person: { ...guest, nickname: '은하수' }, preview: true })
    expect(ok.status).toBe(200)
    const failed = await send(app, '/v1/readings/natal', { person: partner, preview: true })
    expect(failed.status).toBe(500)
    expect(errorResponseSchema.parse(await failed.json()).requestId).toBe(failed.headers.get('x-request-id'))

    expect(logs.map((entry) => [entry.event, entry.requestId])).toEqual([
      ['llm_error', ok.headers.get('x-request-id')],
      ['internal_error', failed.headers.get('x-request-id')],
    ])
    // 내부 오류 문장에 날짜가 섞여 와도 숫자는 가려서 남긴다.
    expect(logs[1]).toMatchObject({ name: 'TypeError', message: 'unexpected ####-##-## ##:##' })
    const kept = JSON.stringify([logs, stored])
    expect(stored).toHaveLength(1)
    for (const value of [...RECEIVED, '은하수', '도토리']) expect(kept, value).not.toContain(value)
  })

  it('applies the same rule to the daily reading, the persona errors and the token path', async () => {
    const SECRET = 'test-http-secret-not-real'
    const logs: Array<Record<string, unknown>> = []
    const stored: Array<[string, string]> = []
    const cache = new MemoryCache()
    const spy = { get: (key: string) => cache.get(key), set: (key: string, value: string, ttl: number) => (stored.push([key, value]), cache.set(key, value, ttl)) }
    const app = createApp({ provider: new MockProvider(), cache: spy, auth: { signingSecret: SECRET }, log: (entry) => logs.push(entry) })
    const apiKey = await signLiveApiKey(SECRET, 'partner-app')
    const issued = await send(app, '/v1/auth/token', { api_key: apiKey })
    const token = ((await issued.json()) as { access_token: string }).access_token
    const call = (path: string, payload: unknown, bearer = token) =>
      app.request(path, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${bearer}` }, body: JSON.stringify(payload) })
    // 지어낸 입력이다. 음력 1990-04-21, 미시, 출생지와 성별까지 보낸다.
    const who = { nickname: '도토리', gender: 'male', calendar: 'lunar', date: '1990-04-21', hourBranch: '未', birthplace: { name: '목포', longitude: 126.392 } }
    const sent = ['1990-04-21', '1990', '04-21', '목포', '126.392', '"male"']

    const response = await call('/v1/readings/daily', { on: '2026-12-01', person: who })
    expect(response.status).toBe(200)
    const text = await response.text()
    const json = JSON.parse(text) as Record<string, unknown> & { requestId: string; charts: Array<Record<string, unknown>>; reading: { factLine: string } }
    dailyReadingResponseSchema.parse(json)
    const absent = ['persona', 'environment', 'sandboxTemplateVersion', 'seed']
    expect(Object.keys(json).sort()).toEqual(Object.keys(dailyReadingResponseSchema.shape).filter((key) => !absent.includes(key)).sort())
    expect(Object.keys(json.charts[0]).sort()).toEqual(['caveats', 'elements', 'pillars', 'uncertain'])
    expect(json.requestId).toMatch(UUID)
    expect(response.headers.get('x-request-id')).toBe(json.requestId)
    for (const value of sent) expect(text, value).not.toContain(value)
    // 닉네임은 사실 줄에만 있다.
    expect(json.reading.factLine.startsWith('도토리 사주 ')).toBe(true)
    expect(JSON.stringify({ ...json, reading: null })).not.toContain('도토리')

    // 오류: 없는 음력 날짜, 달력에 없는 on, 쓸 수 없는 페르소나, 틀린 토큰. 모두 요청 ID가 있고 받은 값을 되풀이하지 않는다.
    const errors: Array<[Response, number, string]> = [
      [await call('/v1/readings/daily', { on: '2026-12-01', person: { ...who, date: '1990-04-30', isLeapMonth: true } }), 400, 'invalid_chart'],
      [await call('/v1/readings/daily', { on: '2026-02-30', person: who }), 400, 'invalid_chart'],
      [await call('/v1/readings/daily', { on: '2026-12-01', person: who, persona: 'born-1990-04-21' }), 400, 'unknown_persona'],
      [await call('/v1/readings/daily', { on: '2026-12-01', person: who }, apiKey), 401, 'api_key_not_token'],
      [await send(app, '/v1/auth/token', { api_key: `${apiKey}x` }), 401, 'invalid_api_key'],
      [await send(app, '/v1/readings/daily', { on: '2026-12-01', person: who }), 401, 'missing_token'],
    ]
    for (const [failed, status, code] of errors) {
      expect(failed.status, code).toBe(status)
      const failedText = await failed.text()
      const parsed = errorResponseSchema.parse(JSON.parse(failedText))
      expect(parsed.error.code).toBe(code)
      expect(Object.keys(JSON.parse(failedText))).toEqual(['error', 'requestId'])
      expect(failed.headers.get('x-request-id')).toBe(parsed.requestId)
      for (const value of [...sent, '도토리', '04-30', 'born', apiKey]) expect(failedText, `${code}: ${value}`).not.toContain(value)
    }

    // 로그에는 요청 ID와 사건, 클라이언트 id뿐이다. 캐시에는 문장만 있다.
    expect(logs.length).toBeGreaterThan(0)
    for (const entry of logs) expect(entry.requestId, String(entry.event)).toMatch(UUID)
    const kept = JSON.stringify([logs, stored])
    expect(stored).toHaveLength(1)
    for (const value of [...sent, '도토리', apiKey, token]) expect(kept, value).not.toContain(value)
  })

  it('logs that the factLine was wrong without writing the pillars it should have been', async () => {
    const logs: Array<Record<string, unknown>> = []
    const mock = new MockProvider()
    let calls = 0
    const provider: LlmProvider = {
      id: 'mock',
      model: mock.model,
      complete: async (request) => {
        const response = await mock.complete(request)
        calls += 1
        if (calls > 1) return response
        const reading = JSON.parse(response.text) as { factLine: string }
        return { ...response, text: JSON.stringify({ ...reading, factLine: reading.factLine.replace('사주', '팔자') }) }
      },
    }
    const app = createApp({ provider, cache: new MemoryCache(), log: (entry) => logs.push(entry) })
    const response = await send(app, '/v1/readings/natal', { person: guest, preview: true })
    expect(response.status).toBe(200)
    const json = readingResponseSchema.parse(await response.json())
    expect(logs).toEqual([expect.objectContaining({ event: 'reading_invalid', requestId: json.requestId, reason: 'factLine이 [factLine]과 다릅니다.' })])
    // 네 기둥을 모으면 생년월일을 되짚을 수 있다. 로그에는 한 글자도 없다.
    const kept = JSON.stringify(logs)
    for (const pillar of Object.values(json.charts[0].pillars)) if (pillar) expect(kept).not.toContain(pillar.hanja)
  })
})
