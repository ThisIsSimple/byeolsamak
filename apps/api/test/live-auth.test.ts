import { healthResponseSchema, readingResponseSchema } from '@byeolsamak/contracts'
import { describe, expect, it } from 'vitest'
import { createApp } from '../src/api/app.js'
import { issueLiveAccessToken, signLiveApiKey, verifyLiveApiKey } from '../src/auth/live.js'
import { MemoryCache } from '../src/cache/memory.js'
import { MockProvider } from '../src/llm/mock.js'
import { SANDBOX_DEMO_KEY, issueAccessToken, signApiKey } from '../src/sandbox/auth.js'

const SECRET = 'test-live-secret-not-real'
const STAGING_SECRET = 'test-staging-secret-not-real'
const NOW = Date.UTC(2026, 11, 1, 12, 0, 0)

function makeApp(signingSecret: string | null = SECRET, now = () => NOW) {
  return createApp({ provider: new MockProvider(), cache: new MemoryCache(), auth: { signingSecret, now }, log: () => {} })
}

const person = {
  nickname: '모래',
  gender: 'female',
  calendar: 'solar',
  date: '1995-03-15',
  time: '14:30',
  birthplace: { name: '서울', longitude: 126.978 },
}
const readingInit = (headers: Record<string, string> = {}) => ({
  method: 'POST',
  headers: { 'content-type': 'application/json', ...headers },
  body: JSON.stringify({ person, preview: true }),
})
const tokenInit = (apiKey: string) => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ api_key: apiKey }),
})
const code = async (response: Response) => ((await response.json()) as { error: { code: string } }).error.code

async function tokenFor(app: ReturnType<typeof makeApp>, apiKey: string): Promise<string> {
  const response = await app.request('/v1/auth/token', tokenInit(apiKey))
  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toBe('no-store')
  const body = (await response.json()) as { access_token: string; token_type: string; expires_in: number }
  expect(body.token_type).toBe('Bearer')
  expect(body.expires_in).toBe(3600)
  return body.access_token
}

describe('production auth', () => {
  it('keeps health public and names only the token endpoint', async () => {
    const response = await makeApp().request('/v1/health')
    expect(response.status).toBe(200)
    const body = await response.json()
    healthResponseSchema.parse(body)
    expect(body).toMatchObject({ ok: true, auth: { tokenEndpoint: '/v1/auth/token' } })
    expect(JSON.stringify(body)).not.toContain(SECRET)
  })

  it('answers 401 without a token on themes and readings (before input checks)', async () => {
    const app = makeApp()
    const themes = await app.request('/v1/themes')
    expect(themes.status).toBe(401)
    expect(themes.headers.get('www-authenticate')).toBe('Bearer')
    expect(await code(themes)).toBe('missing_token')
    for (const path of ['/v1/readings/natal', '/v1/readings/compatibility', '/api/v1/readings/natal']) {
      const response = await app.request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
      expect(response.status).toBe(401)
    }
  })

  it('issues a token for a signed bsk_live_ key, by body or by header, and the token opens readings', async () => {
    const app = makeApp()
    const key = await signLiveApiKey(SECRET, 'tsugumi')
    expect(key).toMatch(/^bsk_live_tsugumi_[A-Za-z0-9_-]{32}$/)
    const token = await tokenFor(app, key)
    const viaHeader = await app.request('/v1/auth/token', { method: 'POST', headers: { authorization: `Bearer ${key}` } })
    expect(viaHeader.status).toBe(200)
    const themes = await app.request('/v1/themes', { headers: { authorization: `Bearer ${token}` } })
    expect(themes.status).toBe(200)
    const reading = await app.request('/v1/readings/natal', readingInit({ authorization: `Bearer ${token}` }))
    expect(reading.status).toBe(200)
    readingResponseSchema.parse(await reading.json())
  })

  it('refuses bsk_test_ keys with 403 test_key_on_live, including the public demo key', async () => {
    const app = makeApp()
    for (const key of [SANDBOX_DEMO_KEY, await signApiKey(SECRET, 'tsugumi')]) {
      const response = await app.request('/v1/auth/token', tokenInit(key))
      expect(response.status).toBe(403)
      expect(await code(response)).toBe('test_key_on_live')
    }
  })

  it('refuses forged, unknown and missing keys with 401 invalid_api_key', async () => {
    const app = makeApp()
    const other = await signLiveApiKey('another-secret', 'tsugumi')
    for (const key of [other, 'bsk_live_tsugumi_' + 'A'.repeat(32), 'bsk_live_demo', 'random']) {
      const response = await app.request('/v1/auth/token', tokenInit(key))
      expect(response.status).toBe(401)
      expect(await code(response)).toBe('invalid_api_key')
    }
    const empty = await app.request('/v1/auth/token', { method: 'POST' })
    expect(empty.status).toBe(401)
    expect((await verifyLiveApiKey('bsk_live_demo_' + 'A'.repeat(32), SECRET)).ok).toBe(false)
    await expect(signLiveApiKey(SECRET, 'demo')).rejects.toThrow()
    await expect(signLiveApiKey(SECRET, 'has_underscore')).rejects.toThrow()
  })

  it('answers 401 api_key_not_token when an API key is sent where a token belongs', async () => {
    const app = makeApp()
    const key = await signLiveApiKey(SECRET, 'tsugumi')
    const response = await app.request('/v1/themes', { headers: { authorization: `Bearer ${key}` } })
    expect(response.status).toBe(401)
    expect(await code(response)).toBe('api_key_not_token')
  })

  it('rejects staging tokens, tokens from another secret, tampered and expired tokens', async () => {
    const app = makeApp()
    const staging = (await issueAccessToken(SECRET, 'tsugumi', NOW)).token
    const stagingOwn = (await issueAccessToken(STAGING_SECRET, 'tsugumi', NOW)).token
    const otherSecret = (await issueLiveAccessToken('another-secret', 'tsugumi', NOW)).token
    const good = (await issueLiveAccessToken(SECRET, 'tsugumi', NOW)).token
    for (const token of [staging, stagingOwn, otherSecret, good.slice(0, -3) + 'abc', 'not.a.jwt']) {
      const response = await app.request('/v1/themes', { headers: { authorization: `Bearer ${token}` } })
      expect(response.status).toBe(401)
      expect(await code(response)).toBe('invalid_token')
    }
    const later = makeApp(SECRET, () => NOW + 3600 * 1000)
    const expired = await later.request('/v1/themes', { headers: { authorization: `Bearer ${good}` } })
    expect(expired.status).toBe(401)
    expect(await code(expired)).toBe('token_expired')
  })

  it('stays closed (503) when the signing secret is missing', async () => {
    const app = makeApp(null)
    expect((await app.request('/v1/health')).status).toBe(200)
    const token = (await issueLiveAccessToken(SECRET, 'tsugumi', NOW)).token
    expect((await app.request('/v1/themes', { headers: { authorization: `Bearer ${token}` } })).status).toBe(503)
    expect((await app.request('/v1/auth/token', tokenInit('bsk_live_x'))).status).toBe(503)
  })

  it('does not honour X-Saju-Simulate', async () => {
    const app = makeApp()
    const token = await tokenFor(app, await signLiveApiKey(SECRET, 'tsugumi'))
    const response = await app.request('/v1/readings/natal', readingInit({ authorization: `Bearer ${token}`, 'x-saju-simulate': 'upstream_error' }))
    expect(response.status).toBe(200)
  })

  it('leaves the app open when auth is not configured (local Node dev only)', async () => {
    const app = createApp({ provider: new MockProvider(), cache: new MemoryCache() })
    expect((await app.request('/v1/themes')).status).toBe(200)
    expect(await (await app.request('/v1/health')).json()).not.toHaveProperty('auth')
  })
})
