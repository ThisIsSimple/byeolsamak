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
