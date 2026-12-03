import { createHash, createHmac, randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { healthResponseSchema, readingResponseSchema, themesResponseSchema } from '@byeolsamak/contracts'
import { calculateChart, type BirthRequest, type CalcOptions, type Chart } from '@byeolsamak/saju-engine'
import { describe, expect, it, vi } from 'vitest'
import { loadPersonas } from '../../../fixtures/load.js'
import { createApp } from '../src/api/app.js'
import { MemoryCache } from '../src/cache/memory.js'
import { MockProvider } from '../src/llm/mock.js'
import { readingSchema } from '../src/reading/schema.js'
import { THEME_IDS } from '../src/reading/themes.js'
import {
  MAX_BODY_BYTES,
  SANDBOX_DEMO_KEY,
  SIMULATED_ERRORS,
  TOKEN_ISSUER,
  checkLiveKeyPrefix,
  createSandboxApp,
  issueAccessToken,
  parseSimulate,
  signApiKey,
  verifyAccessToken,
  verifyApiKey,
  type SandboxDeps,
} from '../src/sandbox/app.js'
import { SANDBOX_TEMPLATE_VERSION } from '../src/sandbox/seed.js'
import staging from '../src/staging.js'

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url))
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')

const person = {
  nickname: '모래',
  gender: 'female',
  calendar: 'solar',
  date: '1995-03-15',
  time: '14:30',
  birthplace: { name: '서울', longitude: 126.978 },
} as const
const other = { ...person, nickname: '별', gender: 'male', date: '1990-05-15' } as const

/** 시크릿이 없는 앱(createSandboxApp())이 받는 데모 토큰. 교환 경로 자체는 'auth' 묶음이 본다. */
const demoToken = (await issueAccessToken(undefined, 'demo', Date.now())).token
const auth = { authorization: `Bearer ${demoToken}` }

function post(app: ReturnType<typeof createSandboxApp>, path: string, body: unknown, headers: Record<string, string> = {}) {
  return app.request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...auth, ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

/** 응답 본문을 느슨한 타입으로 읽는다. 모양은 각 테스트가 zod 스키마로 따로 확인한다. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const loose = async (response: Response | Promise<Response>): Promise<any> => (await response).json()

type ErrorBody ={ error: { code: string; message: string }; requestId: string }

async function expectError(response: Response, status: number, code: string) {
  expect(response.status).toBe(status)
  expect(response.headers.get('x-saju-environment')).toBe('sandbox')
  const json = (await response.json()) as ErrorBody
  expect(json.error.code).toBe(code)
  expect(json.error.message).toBeTruthy()
  // 오류 본문은 프로덕션과 같다: 무엇이 틀렸는지와 요청 ID. 헤더 x-request-id와 같은 값이다.
  expect(Object.keys(json)).toEqual(['error', 'requestId'])
  expect(json.requestId).toBeTruthy()
  expect(response.headers.get('x-request-id')).toBe(json.requestId)
}

describe('auth: API key → access token', () => {
  type App = ReturnType<typeof createSandboxApp>
  // 테스트마다 새로 만드는 난수 시크릿. 실제 시크릿은 저장소에 없다.
  const secret = randomBytes(32).toString('base64url')
  const otherSecret = randomBytes(32).toString('base64url')
  const START = Date.UTC(2026, 11, 1, 0, 0, 0)
  const START_S = START / 1000

  function clockApp(signingSecret?: string) {
    const clock = { ms: START }
    return { app: createSandboxApp({ signingSecret, now: () => clock.ms }), clock }
  }
  const exchange = (app: App, apiKey: string, via: 'body' | 'header' = 'body', path = '/v1/auth/token') =>
    app.request(
      path,
      via === 'body'
        ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ api_key: apiKey }) }
        : { method: 'POST', headers: { authorization: `Bearer ${apiKey}` } },
    )
  const tokenFor = async (app: App, apiKey: string): Promise<string> => {
    const response = await exchange(app, apiKey)
    expect(response.status).toBe(200)
    return ((await response.json()) as { access_token: string }).access_token
  }
  const read = (app: App, authorization?: string, path = '/v1/readings/natal', extra: Record<string, string> = {}) =>
    app.request(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(authorization === undefined ? {} : { authorization }), ...extra },
      body: JSON.stringify({ person }),
    })
  const claimsOf = (token: string) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'))

  // 구현과 따로, node:crypto로 같은 값을 만든다.
  const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const tokenKey = (of: string) => createHmac('sha256', of).update('access-token-v1').digest()
  const forge = (key: Buffer | string, claims: Record<string, unknown>, header: Record<string, unknown> = { alg: 'HS256', typ: 'JWT' }) => {
    const input = `${b64(header)}.${b64(claims)}`
    return `${input}.${createHmac('sha256', key).update(input).digest('base64url')}`
  }
  const goodClaims = { iss: TOKEN_ISSUER, sub: 'partner-app', env: 'staging', iat: START_S, exp: START_S + 3600 }

  it('demo key → token → reading 200', async () => {
    const { app } = clockApp(secret)
    for (const [via, path] of [
      ['body', '/v1/auth/token'],
      ['header', '/v1/auth/token'],
      ['body', '/api/v1/auth/token'],
    ] as const) {
      const response = await exchange(app, SANDBOX_DEMO_KEY, via, path)
      expect(response.status).toBe(200)
      expect(response.headers.get('cache-control')).toBe('no-store')
      expect(response.headers.get('x-saju-environment')).toBe('sandbox')
      const json = (await response.json()) as Record<string, unknown>
      expect(Object.keys(json).sort()).toEqual(['access_token', 'expires_in', 'token_type'])
      expect(json).toMatchObject({ token_type: 'Bearer', expires_in: 3600 })
      const token = json.access_token as string
      expect(JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString('utf8'))).toEqual({ alg: 'HS256', typ: 'JWT' })
      expect(claimsOf(token)).toEqual({ iss: 'api-staging.byeolsamak.com', sub: 'demo', env: 'staging', iat: START_S, exp: START_S + 3600 })
      // 서명은 HMAC(secret, "access-token-v1")에서 나온 키의 HS256이다.
      const [header, payload, signature] = token.split('.')
      expect(signature).toBe(createHmac('sha256', tokenKey(secret)).update(`${header}.${payload}`).digest('base64url'))

      const reading = await read(app, `Bearer ${token}`)
      expect(reading.status).toBe(200)
      readingResponseSchema.parse(await reading.json())
      expect((await read(app, `Bearer ${token}`, '/api/v1/readings/natal')).status).toBe(200)
    }
    // 본문의 api_key가 헤더보다 먼저다.
    const both = await app.request('/v1/auth/token', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer bsk_test_nobody_zzz' },
      body: JSON.stringify({ api_key: SANDBOX_DEMO_KEY }),
    })
    expect(both.status).toBe(200)
  })

  it('a key signed with the secret → token → 200', async () => {
    const { app } = clockApp(secret)
    const key = await signApiKey(secret, 'partner-app')
    const expected = createHmac('sha256', secret).update('bsk_test_partner-app').digest('base64url').slice(0, 32)
    expect(key).toBe(`bsk_test_partner-app_${expected}`)
    expect(await signApiKey(secret, 'partner-app')).toBe(key)
    expect(await signApiKey(secret, 'other-app')).not.toBe(key)

    for (const via of ['body', 'header'] as const) {
      const response = await exchange(app, key, via)
      expect(response.status).toBe(200)
      const token = ((await response.json()) as { access_token: string }).access_token
      expect(claimsOf(token).sub).toBe('partner-app')
      expect((await read(app, `Bearer ${token}`)).status).toBe(200)
      expect((await read(app, `Bearer ${token}`, '/v1/readings/compatibility')).status).toBe(400) // 인증은 통과, 입력이 다르다
    }
  })

  it('rejects tampered, foreign and malformed keys with 401 and never echoes them', async () => {
    const { app } = clockApp(secret)
    const key = await signApiKey(secret, 'partner-app')
    const flipped = key.slice(0, -1) + (key.endsWith('A') ? 'B' : 'A')
    const bad = [
      flipped,
      key.replace('partner-app', 'partner-apq'), // 다른 clientId에 같은 서명
      await signApiKey(otherSecret, 'partner-app'), // 다른 시크릿으로 만든 키
      key.slice(0, -1), // 서명이 31자
      `${key}A`,
      key.toUpperCase(),
      'bsk_test_partner_app_' + 'A'.repeat(32), // clientId에 밑줄
      'bsk_test_ab_' + 'A'.repeat(32), // clientId가 2자
      'bsk_test_demo2',
      'bsk_test_',
      'something_else',
      demoToken, // 액세스 토큰은 API 키가 아니다
    ]
    for (const candidate of bad) {
      for (const via of ['body', 'header'] as const) {
        const response = await exchange(app, candidate, via)
        const text = await response.clone().text()
        expect(text, candidate).not.toContain(candidate)
        expect(response.headers.get('cache-control')).toBe('no-store')
        expect(response.headers.get('www-authenticate')).toBe('Bearer')
        await expectError(response, 401, 'invalid_api_key')
      }
    }
    // 키가 아예 없다.
    await expectError(await app.request('/v1/auth/token', { method: 'POST' }), 401, 'invalid_api_key')
    const noKey = await app.request('/v1/auth/token', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
    await expectError(noKey, 401, 'invalid_api_key')
    const wrongType = await app.request('/v1/auth/token', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ api_key: 12345 }),
    })
    await expectError(wrongType, 401, 'invalid_api_key')
    expect((await app.request('/v1/auth/token')).status).toBe(404) // GET은 없다
  })

  it('answers 403 live_key_on_test, 400 invalid_json and 413 at the token endpoint', async () => {
    const { app } = clockApp(secret)
    for (const via of ['body', 'header'] as const) {
      const live = await exchange(app, 'bsk_live_partner-app_' + 'A'.repeat(32), via)
      expect(live.headers.get('www-authenticate')).toBeNull()
      expect(live.headers.get('cache-control')).toBe('no-store')
      await expectError(live, 403, 'live_key_on_test')
    }
    const broken = await app.request('/v1/auth/token', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${SANDBOX_DEMO_KEY}` },
      body: '{"api_key": ',
    })
    expect(broken.headers.get('cache-control')).toBe('no-store')
    await expectError(broken, 400, 'invalid_json')
    const big = await app.request('/v1/auth/token', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ api_key: SANDBOX_DEMO_KEY, pad: 'x'.repeat(MAX_BODY_BYTES) }),
    })
    await expectError(big, 413, 'payload_too_large')
  })

  it('reading and themes without a token → 401 missing_token', async () => {
    const { app } = clockApp(secret)
    const responses = [
      await read(app),
      await read(app, 'Basic abc'),
      await read(app, 'Bearer'),
      await read(app, undefined, '/v1/readings/compatibility'),
      await read(app, undefined, '/api/v1/readings/natal'),
      await read(app, undefined, '/v1/readings/nope'), // 없는 주제여도 인증이 먼저다
      await app.request('/v1/themes'),
      await app.request('/api/v1/themes'),
    ]
    for (const response of responses) {
      expect(response.headers.get('www-authenticate')).toBe('Bearer')
      await expectError(response, 401, 'missing_token')
    }
    const token = await tokenFor(app, SANDBOX_DEMO_KEY)
    const themes = await app.request('/v1/themes', { headers: { authorization: `Bearer ${token}` } })
    expect(themes.status).toBe(200)
    themesResponseSchema.parse(await themes.json())
  })

  it('a raw API key as Bearer → 401 api_key_not_token', async () => {
    const { app } = clockApp(secret)
    const key = await signApiKey(secret, 'partner-app')
    for (const raw of [SANDBOX_DEMO_KEY, key, 'bsk_live_abcdef', 'bsk_whatever']) {
      const response = await read(app, `Bearer ${raw}`)
      expect(response.status).toBe(401)
      expect(response.headers.get('www-authenticate')).toBe('Bearer')
      const json = (await response.json()) as ErrorBody
      expect(json.error.code).toBe('api_key_not_token')
      expect(json.error.message).toContain('POST /v1/auth/token')
      expect(json.error.message).not.toContain(raw)
    }
    await expectError(await app.request('/v1/themes', { headers: { authorization: `Bearer ${SANDBOX_DEMO_KEY}` } }), 401, 'api_key_not_token')
  })

  it('an expired token → 401 token_expired', async () => {
    const { app, clock } = clockApp(secret)
    const token = await tokenFor(app, SANDBOX_DEMO_KEY)
    clock.ms = START + 3599_999
    expect((await read(app, `Bearer ${token}`)).status).toBe(200)
    clock.ms = START + 3600_000
    const expired = await read(app, `Bearer ${token}`)
    expect(expired.headers.get('www-authenticate')).toBe('Bearer')
    await expectError(expired, 401, 'token_expired')
    await expectError(await app.request('/v1/themes', { headers: { authorization: `Bearer ${token}` } }), 401, 'token_expired')
    // 새로 받으면 다시 된다.
    const renewed = await tokenFor(app, SANDBOX_DEMO_KEY)
    expect(claimsOf(renewed)).toMatchObject({ iat: START_S + 3600, exp: START_S + 7200 })
    expect((await read(app, `Bearer ${renewed}`)).status).toBe(200)
  })

  it('a tampered or malformed token → 401 invalid_token', async () => {
    const { app } = clockApp(secret)
    const key = tokenKey(secret)
    // 손으로 만든 토큰도 키와 클레임이 맞으면 통한다(아래 거절들이 forge()의 실수 때문이 아니라는 확인).
    expect((await read(app, `Bearer ${forge(key, goodClaims)}`)).status).toBe(200)

    const token = await tokenFor(app, await signApiKey(secret, 'partner-app'))
    const [header, payload, signature] = token.split('.')
    const bad: Record<string, string> = {
      'signature changed': `${header}.${payload}.${signature[0] === 'A' ? 'B' : 'A'}${signature.slice(1)}`,
      'payload swapped': `${header}.${b64({ ...goodClaims, sub: 'someone-else' })}.${signature}`,
      'exp pushed out': `${header}.${b64({ ...goodClaims, exp: START_S + 999_999 })}.${signature}`,
      'no signature': `${header}.${payload}.`,
      'two parts': `${header}.${payload}`,
      'four parts': `${token}.x`,
      'alg none': `${b64({ alg: 'none', typ: 'JWT' })}.${payload}.`,
      'alg HS512 header, HS256 mac': forge(key, goodClaims, { alg: 'HS512', typ: 'JWT' }),
      'not base64url': `${header}.${payload}.***`,
      garbage: 'abc',
      'env production': forge(key, { ...goodClaims, env: 'production' }),
      'env missing': forge(key, { iss: goodClaims.iss, sub: goodClaims.sub, iat: goodClaims.iat, exp: goodClaims.exp }),
      'other issuer': forge(key, { ...goodClaims, iss: 'api.byeolsamak.com' }),
      'no exp': forge(key, { iss: goodClaims.iss, sub: goodClaims.sub, env: goodClaims.env, iat: goodClaims.iat }),
      'exp as string': forge(key, { ...goodClaims, exp: String(START_S + 3600) }),
      'sub not a client id': forge(key, { ...goodClaims, sub: 'Not_A_Client' }),
      'payload not an object': forge(key, [] as unknown as Record<string, unknown>),
      // API 키를 서명하는 키(시크릿 원문)로는 토큰을 만들 수 없다.
      'signed with the raw secret': forge(secret, goodClaims),
    }
    for (const [name, candidate] of Object.entries(bad)) {
      const response = await read(app, `Bearer ${candidate}`)
      expect(response.status, name).toBe(401)
      expect(((await response.json()) as ErrorBody).error.code, name).toBe('invalid_token')
    }
    // 서명이 틀린 만료 토큰은 token_expired가 아니라 invalid_token이다.
    const forgedExpired = forge(tokenKey(otherSecret), { ...goodClaims, iat: START_S - 7200, exp: START_S - 3600 })
    await expectError(await read(app, `Bearer ${forgedExpired}`), 401, 'invalid_token')
  })

  it('a token signed for another secret → 401 invalid_token', async () => {
    const { app } = clockApp(secret)
    const { app: otherApp } = clockApp(otherSecret)
    const { app: noSecretApp } = clockApp()
    const foreign = await tokenFor(otherApp, await signApiKey(otherSecret, 'partner-app'))
    expect((await read(otherApp, `Bearer ${foreign}`)).status).toBe(200)
    await expectError(await read(app, `Bearer ${foreign}`), 401, 'invalid_token')
    await expectError(await read(noSecretApp, `Bearer ${foreign}`), 401, 'invalid_token')
    // 시크릿이 없는 스테이징의 데모 토큰(공개 키 서명)은 시크릿이 있는 스테이징에서 통하지 않는다.
    const publicDemo = await tokenFor(noSecretApp, SANDBOX_DEMO_KEY)
    expect((await read(noSecretApp, `Bearer ${publicDemo}`)).status).toBe(200)
    await expectError(await read(app, `Bearer ${publicDemo}`), 401, 'invalid_token')
    // 반대로, 시크릿으로 서명한 데모 토큰은 시크릿이 없는 스테이징에서 통하지 않는다.
    await expectError(await read(noSecretApp, `Bearer ${await tokenFor(app, SANDBOX_DEMO_KEY)}`), 401, 'invalid_token')
  })

  it('health is public', async () => {
    const { app } = clockApp(secret)
    for (const path of ['/v1/health', '/api/v1/health']) {
      const response = await app.request(path)
      expect(response.status).toBe(200)
      expect(response.headers.get('www-authenticate')).toBeNull()
      const json = (await response.json()) as Record<string, unknown>
      expect(json).toMatchObject({ environment: 'sandbox', provider: 'sandbox-template', model: 'none', sample: true })
      expect(json.auth).toEqual({ tokenEndpoint: '/v1/auth/token' })
    }
    // 틀린 Authorization이 붙어 있어도 health는 본다. 값을 되돌려 적지 않는다.
    const withJunk = await app.request('/v1/health', { headers: { authorization: 'Bearer bsk_live_abcdef' } })
    expect(withJunk.status).toBe(200)
    expect(await withJunk.text()).not.toContain('bsk_live')
  })

  it('two different tokens get byte-identical readings', async () => {
    const { app, clock } = clockApp(secret)
    const demo = await tokenFor(app, SANDBOX_DEMO_KEY)
    clock.ms = START + 120_000
    const partner = await tokenFor(app, await signApiKey(secret, 'partner-app'))
    const later = await tokenFor(app, SANDBOX_DEMO_KEY)
    expect(new Set([demo, partner, later]).size).toBe(3)

    for (const path of ['/v1/readings/natal', '/v1/readings/new-year-2027']) {
      const responses = [await read(app, `Bearer ${demo}`, path), await read(app, `Bearer ${partner}`, path), await read(app, `Bearer ${later}`, path)]
      const texts = await Promise.all(responses.map((response) => response.text()))
      expect(texts[1]).toBe(texts[0])
      expect(texts[2]).toBe(texts[0])
      expect(new Set(responses.map((response) => response.headers.get('etag'))).size).toBe(1)
      expect(texts[0]).not.toMatch(/partner-app|"sub"|access_token/)
      // 시크릿이 없는 앱의 데모 토큰으로 받은 응답과도 같다.
      expect(await (await post(createSandboxApp(), path, { person })).text()).toBe(texts[0])
    }
  })

  it('X-Saju-Simulate only works after token auth', async () => {
    const { app } = clockApp(secret)
    const simulate = { 'x-saju-simulate': 'rate_limited' }
    await expectError(await read(app, undefined, '/v1/readings/natal', simulate), 401, 'missing_token')
    await expectError(await read(app, `Bearer ${SANDBOX_DEMO_KEY}`, '/v1/readings/natal', simulate), 401, 'api_key_not_token')
    await expectError(await read(app, `Bearer ${forge(tokenKey(otherSecret), goodClaims)}`, '/v1/readings/natal', simulate), 401, 'invalid_token')
    const token = await tokenFor(app, SANDBOX_DEMO_KEY)
    await expectError(await read(app, `Bearer ${token}`, '/v1/readings/natal', simulate), 429, 'rate_limited')
    // 토큰 발급 경로는 이 헤더를 보지 않는다.
    const issued = await app.request('/v1/auth/token', { method: 'POST', headers: { authorization: `Bearer ${SANDBOX_DEMO_KEY}`, ...simulate } })
    expect(issued.status).toBe(200)
  })

  it('without API_KEY_SIGNING_SECRET only the demo key works', async () => {
    for (const signingSecret of [undefined, '', '   ']) {
      const { app } = clockApp(signingSecret)
      const token = await tokenFor(app, SANDBOX_DEMO_KEY)
      expect(claimsOf(token).sub).toBe('demo')
      expect((await read(app, `Bearer ${token}`)).status).toBe(200)
      await expectError(await exchange(app, await signApiKey(secret, 'partner-app')), 401, 'invalid_api_key')
      // 공개 데모 서명 키로 demo가 아닌 sub를 만들어도 통하지 않는다.
      const publicKey = 'byeolsamak-sandbox-public-demo-token-key-v1'
      expect((await read(app, `Bearer ${forge(publicKey, { ...goodClaims, sub: 'demo' })}`)).status).toBe(200)
      await expectError(await read(app, `Bearer ${forge(publicKey, goodClaims)}`), 401, 'invalid_token')
    }
  })

  it('exposes pure helpers', async () => {
    const key = await signApiKey(secret, 'partner-app')
    expect(await verifyApiKey(key, secret)).toEqual({ ok: true, clientId: 'partner-app' })
    expect(await verifyApiKey(SANDBOX_DEMO_KEY, secret)).toEqual({ ok: true, clientId: 'demo' })
    expect(await verifyApiKey(SANDBOX_DEMO_KEY, undefined)).toEqual({ ok: true, clientId: 'demo' })
    expect(await verifyApiKey(key, undefined)).toMatchObject({ ok: false, status: 401, code: 'invalid_api_key' })
    expect(await verifyApiKey(key, otherSecret)).toMatchObject({ ok: false, status: 401, code: 'invalid_api_key' })
    expect(await verifyApiKey(undefined, secret)).toMatchObject({ ok: false, status: 401, code: 'invalid_api_key' })
    expect(await verifyApiKey('bsk_live_x', secret)).toMatchObject({ ok: false, status: 403, code: 'live_key_on_test' })
    for (const clientId of ['ab', 'Has-Upper', 'under_score', 'x'.repeat(33), '', 'demo']) {
      await expect(signApiKey(secret, clientId), clientId).rejects.toThrow()
    }
    await expect(signApiKey('  ', 'partner-app')).rejects.toThrow()
    await expect(issueAccessToken(undefined, 'partner-app', START)).rejects.toThrow()

    const { token, claims } = await issueAccessToken(secret, 'partner-app', START)
    expect(claims).toEqual(goodClaims)
    expect(await verifyAccessToken(token, secret, START)).toEqual({ ok: true, clientId: 'partner-app', exp: START_S + 3600 })
    expect(await verifyAccessToken(token, secret, START + 3600_000)).toMatchObject({ ok: false, code: 'token_expired' })
    expect(await verifyAccessToken(token, otherSecret, START)).toMatchObject({ ok: false, code: 'invalid_token' })
    expect(await verifyAccessToken(null, secret, START)).toMatchObject({ ok: false, code: 'missing_token' })

    expect(checkLiveKeyPrefix(`Bearer ${SANDBOX_DEMO_KEY}`)).toMatchObject({ ok: false, status: 403, code: 'test_key_on_live' })
    expect(checkLiveKeyPrefix('Bearer bsk_live_abcdef')).toEqual({ ok: true })
    expect(checkLiveKeyPrefix(undefined)).toEqual({ ok: true })
  })

  it('the worker entry reads API_KEY_SIGNING_SECRET, and boots without it', async () => {
    const origin = 'https://api-staging.byeolsamak.com'
    type Entry = typeof staging
    const tokenFrom = async (entry: Entry, env: Record<string, string>, apiKey: string) =>
      entry.fetch(new Request(`${origin}/v1/auth/token`, { method: 'POST', headers: { authorization: `Bearer ${apiKey}` } }), env)
    const readWith = (entry: Entry, env: Record<string, string>, token: string) =>
      entry.fetch(
        new Request(`${origin}/v1/readings/natal`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
          body: JSON.stringify({ person }),
        }),
        env,
      )
    const key = await signApiKey(secret, 'partner-app')

    const withSecret = { SAJU_ENV: 'staging', CORS_ALLOW_ORIGINS: '*', API_KEY_SIGNING_SECRET: secret }
    const issued = await tokenFrom(staging, withSecret, key)
    expect(issued.status).toBe(200)
    const token = ((await issued.json()) as { access_token: string }).access_token
    expect(claimsOf(token)).toMatchObject({ sub: 'partner-app', env: 'staging', iss: TOKEN_ISSUER })
    expect((await readWith(staging, withSecret, token)).status).toBe(200)
    expect((await tokenFrom(staging, withSecret, SANDBOX_DEMO_KEY)).status).toBe(200)
    expect((await tokenFrom(staging, withSecret, await signApiKey(otherSecret, 'partner-app'))).status).toBe(401)

    // 엔트리는 앱을 한 번 만들어 둔다. 시크릿이 없는 Worker는 모듈을 새로 불러서 본다.
    vi.resetModules()
    const fresh = (await import('../src/staging.js')).default
    const noSecret = { SAJU_ENV: 'staging', CORS_ALLOW_ORIGINS: '*' }
    expect((await fresh.fetch(new Request(`${origin}/v1/health`), noSecret)).status).toBe(200)
    const demo = await tokenFrom(fresh, noSecret, SANDBOX_DEMO_KEY)
    expect(demo.status).toBe(200)
    const demoAccess = ((await demo.json()) as { access_token: string }).access_token
    expect((await readWith(fresh, noSecret, demoAccess)).status).toBe(200)
    expect((await tokenFrom(fresh, noSecret, key)).status).toBe(401)
    expect((await readWith(fresh, noSecret, token)).status).toBe(401)
  })
})

describe('health and themes', () => {
  const app = createSandboxApp()

  it('says it is the sandbox', async () => {
    for (const prefix of ['/v1', '/api/v1']) {
      const response = await app.request(`${prefix}/health`)
      expect(response.status).toBe(200)
      expect(response.headers.get('x-saju-environment')).toBe('sandbox')
      const json = await response.json()
      expect(json).toEqual({
        ok: true,
        service: 'byeolsamak',
        environment: 'sandbox',
        provider: 'sandbox-template',
        model: 'none',
        sample: true,
        sandboxTemplateVersion: SANDBOX_TEMPLATE_VERSION,
        auth: { tokenEndpoint: '/v1/auth/token' },
      })
      expect(healthResponseSchema.parse(json)).toEqual(json)
    }
    expect((await app.request('/health')).status).toBe(404)
  })

  it('lists the same themes as production', async () => {
    const production = createApp({ provider: new MockProvider(), cache: new MemoryCache() })
    const expected = await (await production.request('/v1/themes')).json()
    const json = await (await app.request('/v1/themes', { headers: auth })).json()
    expect(json).toEqual(expected)
    themesResponseSchema.parse(json)
  })

  it('keeps production responses valid under the widened contract', async () => {
    const production = createApp({ provider: new MockProvider(), cache: new MemoryCache() })
    const response = await production.request('/v1/readings/natal', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ person }),
    })
    const parsed = readingResponseSchema.parse(await response.json())
    expect(parsed.cache).toBe('miss')
    expect(parsed.environment).toBeUndefined()
    expect(response.headers.get('x-saju-environment')).toBeNull()
  })
})

describe('readings', () => {
  const app = createSandboxApp()
  /** 응답의 차트는 프로덕션의 chartView와 같은 네 칸이다. 받은 값(닉네임, 생일, 시간, 출생지)과 거기서 나온 날짜는 없다. */
  const view = (chart: Chart) =>
    JSON.parse(JSON.stringify({ pillars: chart.pillars, elements: chart.elements, caveats: chart.caveats, uncertain: chart.uncertain }))

  for (const theme of THEME_IDS) {
    for (const preview of [false, true]) {
      it(`${theme} preview=${preview}`, async () => {
        const response = await post(app, `/v1/readings/${theme}`, { person, preview })
        expect(response.status).toBe(200)
        const json = await loose(response)
        const parsed = readingResponseSchema.parse(json)
        readingSchema(theme, preview).parse(json.reading)
        expect(parsed).toMatchObject({
          theme,
          preview,
          cache: 'none',
          attempts: 1,
          provider: 'sandbox-template',
          model: 'none',
          sample: true,
          environment: 'sandbox',
          sandboxTemplateVersion: SANDBOX_TEMPLATE_VERSION,
        })
        expect(json.usage).toEqual({
          inputTokens: 0,
          outputTokens: 0,
          thoughtsTokens: 0,
          estimatedTokens: false,
          estimatedKrw: 0,
          latencyMs: 0,
        })
        // 차트는 프로덕션과 같은 calculateChart() 결과에서 고른 네 칸이다.
        expect(json.charts).toEqual([view(calculateChart(person))])
        // 요청 ID는 시드에서 나온다(같은 요청이면 같은 바이트). 헤더와 같은 값이다.
        expect(parsed.requestId).toBe(`sbx-${parsed.seed?.slice(0, 32)}`)
        expect(response.headers.get('x-request-id')).toBe(parsed.requestId)
        expect(json.reading.summary.startsWith('[샌드박스 예시] ')).toBe(true)
        expect(json.reading.factLine).toContain('모래 사주 연주 乙亥(을해) 월주 己卯(기묘) 일주 乙巳(을사) 시주 癸未(계미)')
        expect(JSON.stringify(json.reading)).not.toMatch(/결제|대추야자|여울이|손님/)
        expect(JSON.stringify(json.reading)).toContain('모래님')
        expect(json.reading.months?.length).toBe(!preview && theme !== 'natal' && theme !== 'christmas-love' ? 12 : undefined)
        expect(response.headers.get('x-saju-sandbox-seed')).toBe(parsed.seed)
        expect(response.headers.get('etag')).toBe(`"${parsed.seed}"`)
        expect(response.headers.get('cache-control')).toBe('private, max-age=0')
      })
    }
  }

  for (const preview of [false, true]) {
    it(`compatibility preview=${preview}`, async () => {
      const response = await post(app, '/v1/readings/compatibility', { personA: person, personB: other, preview })
      expect(response.status).toBe(200)
      const json = await loose(response)
      const parsed = readingResponseSchema.parse(json)
      readingSchema('christmas-love', preview).parse(json.reading)
      expect(parsed.theme).toBe('compatibility')
      expect(parsed.title).toBe('궁합')
      expect(json.charts).toEqual([view(calculateChart(person)), view(calculateChart(other))])
      expect(json.reading.factLine).toContain('|| 별 사주')
      expect(json.reading.summary.startsWith('[샌드박스 예시] ')).toBe(true)
      expect(json.reading.months).toBeUndefined()
    })
  }

  it('passes calc options to the engine', async () => {
    const late = { ...person, time: '23:30' }
    const options: CalcOptions = { trueSolarTime: false, dayBoundary: 'jasi' }
    const json = await loose(post(app, '/v1/readings/natal', { person: late, options }))
    expect(json.charts[0]).toEqual(view(calculateChart(late, options)))
    const base = await loose(post(app, '/v1/readings/natal', { person: late }))
    expect(base.seed).not.toBe(json.seed)
  })

  it('answers the same bytes for the same request, and 304 for a matching ETag', async () => {
    const body = { person, preview: false }
    const first = await post(app, '/v1/readings/new-year-2027', body)
    const second = await post(app, '/api/v1/readings/new-year-2027', body)
    const text = await first.text()
    expect(await second.text()).toBe(text)
    const seed = JSON.parse(text).seed as string
    expect(seed).toMatch(/^[0-9a-f]{64}$/)
    expect(first.headers.get('etag')).toBe(`"${seed}"`)

    for (const value of [`"${seed}"`, `W/"${seed}"`, `"zzz", "${seed}"`]) {
      const cached = await post(app, '/v1/readings/new-year-2027', body, { 'if-none-match': value })
      expect(cached.status).toBe(304)
      expect(await cached.text()).toBe('')
      expect(cached.headers.get('etag')).toBe(`"${seed}"`)
      expect(cached.headers.get('x-saju-sandbox-seed')).toBe(seed)
      expect(cached.headers.get('x-saju-environment')).toBe('sandbox')
    }
    const stale = await post(app, '/v1/readings/new-year-2027', body, { 'if-none-match': '"other"' })
    expect(stale.status).toBe(200)
  })

  it('keeps the seed when only the nickname changes, and changes it with the birth date', async () => {
    const read = async (who: unknown, theme = 'natal', preview = false) =>
      (await (await post(app, `/v1/readings/${theme}`, { person: who, preview })).json()) as {
        seed: string
        charts: Array<{ pillars: { day: { hanja: string } } }>
        reading: { intro: string; sections: Array<{ body: string }> }
      }
    const base = await read(person)
    const renamed = await read({ ...person, nickname: '  노을  ' })
    expect(renamed.seed).toBe(base.seed)
    expect(JSON.stringify(renamed.reading)).toBe(JSON.stringify(base.reading).replaceAll('모래', '노을'))

    const moved = await read({ ...person, date: '1995-03-16' })
    expect(moved.seed).not.toBe(base.seed)
    expect(moved.charts[0].pillars.day.hanja).not.toBe(base.charts[0].pillars.day.hanja)

    expect((await read(person, 'love-2027')).seed).not.toBe(base.seed)
    expect((await read(person, 'natal', true)).seed).not.toBe(base.seed)
    // options가 비어 있는 것과 없는 것은 같은 입력이다.
    const empty = await loose(post(app, '/v1/readings/natal', { person, options: {} }))
    expect(empty.seed).toBe(base.seed)

    // 시드가 다르면 다른 문장이 뽑힌다.
    const texts = new Set<string>()
    for (let day = 10; day < 28; day++) {
      const reading = (await read({ ...person, nickname: 'x', date: `1995-03-${day}` })).reading
      texts.add(reading.intro.replace(/乙|[一-鿿]/g, ''))
    }
    expect(texts.size).toBeGreaterThan(1)
  })

  it('gives back none of the birth details it was given, outside the reading sentences', async () => {
    const guest = { nickname: '도토리', gender: 'female', calendar: 'solar', date: '1993-07-21', time: '06:10', birthplace: { name: '강릉', longitude: 128.876 } }
    for (const preview of [false, true]) {
      const response = await post(app, '/v1/readings/natal', { person: guest, preview })
      const text = await response.text()
      for (const value of ['1993-07-21', '1993', '06:10', '강릉', '128.876', 'female']) expect(text, value).not.toContain(value)
      const json = JSON.parse(text) as { charts: Array<Record<string, unknown>>; reading: unknown }
      expect(Object.keys(json.charts[0]).sort()).toEqual(['caveats', 'elements', 'pillars', 'uncertain'])
      // 닉네임은 풀이 문장 안에서만 나온다.
      expect(JSON.stringify(json.reading)).toContain('도토리')
      expect(JSON.stringify({ ...json, reading: null })).not.toContain('도토리')
    }
    // 오류 문장도 받은 값을 되풀이하지 않는다.
    // 1994년 음력 4월은 29일까지다.
    for (const bad of [{ ...guest, date: '1800-01-01' }, { ...guest, calendar: 'lunar', date: '1994-04-30' }, { ...guest, gender: 'nonbinary-1993' }]) {
      const response = await post(app, '/v1/readings/natal', { person: bad })
      expect(response.status).toBe(400)
      const text = await response.text()
      for (const value of ['1800', '1993', '1994', '04-30', '강릉', '도토리']) expect(text, value).not.toContain(value)
    }
    const missing = await post(app, '/v1/readings/nope-1993', { person: guest })
    expect(await missing.text()).not.toContain('1993')
  })

  it('validates input like production', async () => {
    await expectError(await post(app, '/v1/readings/nope', { person }), 404, 'unknown_theme')
    await expectError(await post(app, '/v1/readings/natal', '{not json'), 400, 'invalid_json')
    await expectError(await post(app, '/v1/readings/natal', { person: { ...person, date: '95-3-15' } }), 400, 'invalid_input')
    await expectError(await post(app, '/v1/readings/natal', { person: { ...person, date: '1800-01-01' } }), 400, 'invalid_chart')
    await expectError(await post(app, '/v1/readings/compatibility', { personA: person }), 400, 'invalid_input')
    await expectError(
      await post(app, '/v1/readings/compatibility', { personA: person, personB: { ...other, date: '2300-12-31' } }),
      400,
      'invalid_chart',
    )
  })

  it('refuses bodies over 16KB', async () => {
    const big = JSON.stringify({ person, pad: 'x'.repeat(MAX_BODY_BYTES) })
    await expectError(await post(app, '/v1/readings/natal', big), 413, 'payload_too_large')
    await expectError(
      await post(app, '/v1/readings/natal', JSON.stringify({ person }), { 'content-length': String(MAX_BODY_BYTES + 1) }),
      413,
      'payload_too_large',
    )
    const justUnder = JSON.stringify({ person, pad: 'x'.repeat(MAX_BODY_BYTES - 400) })
    expect(new TextEncoder().encode(justUnder).byteLength).toBeLessThanOrEqual(MAX_BODY_BYTES)
    expect((await post(app, '/v1/readings/natal', justUnder)).status).toBe(200)
  })

  it('rewrites adult themes for a child and names the solar term on a boundary chart', async () => {
    const child = { ...person, nickname: '새싹', date: '2015-04-03' }
    for (const theme of THEME_IDS) {
      const json = await loose(post(app, `/v1/readings/${theme}`, { person: child }))
      const { factLine: _factLine, ...text } = json.reading
      expect(JSON.stringify(text), theme).not.toMatch(/연애|연인|데이트|고백|결혼|투자|계약|주식|취업/)
    }
    const pair = await post(app, '/v1/readings/compatibility', { personA: person, personB: child })
    expect(pair.status).toBe(200)

    const boundary = { ...person, nickname: '입춘둥이', date: '2024-02-04', time: null }
    const json = await loose(post(app, '/v1/readings/natal', { person: boundary }))
    expect(json.charts[0].uncertain).toEqual(['year', 'month', 'daeun'])
    expect(json.reading.summary).toContain('입춘')
  })

  it('passes the production guards for every fixture persona, theme and preview', async () => {
    const personas = loadPersonas()
    expect(personas.length).toBeGreaterThan(10)
    const failures: string[] = []
    for (const persona of personas) {
      const who = {
        nickname: persona.id.slice(0, 20),
        gender: persona.input.gender === 'M' ? 'male' : 'female',
        calendar: persona.input.calendar,
        isLeapMonth: persona.input.isLeapMonth,
        date: persona.input.date,
        time: persona.input.time,
        birthplace: { name: persona.input.place.name, longitude: persona.input.place.lon },
      }
      for (const preview of [false, true]) {
        for (const theme of THEME_IDS) {
          const response = await post(app, `/v1/readings/${theme}`, { person: who, preview })
          if (response.status !== 200) failures.push(`${persona.id} ${theme} ${preview}: ${await response.text()}`)
        }
        const pair = await post(app, '/v1/readings/compatibility', { personA: who, personB: person, preview })
        if (pair.status !== 200) failures.push(`${persona.id} compatibility ${preview}: ${await pair.text()}`)
      }
    }
    expect(failures).toEqual([])
  })
})

describe('X-Saju-Simulate', () => {
  function appWithSleep() {
    const slept: number[] = []
    const deps: SandboxDeps = { sleep: async (ms) => void slept.push(ms) }
    return { app: createSandboxApp(deps), slept }
  }
  const simulate = (app: ReturnType<typeof createSandboxApp>, value: string, body: unknown = { person }) =>
    post(app, '/v1/readings/natal', body, { 'x-saju-simulate': value })

  it('answers the production error codes', async () => {
    const { app } = appWithSleep()
    const limited = await simulate(app, 'rate_limited')
    expect(limited.headers.get('retry-after')).toBe('30')
    await expectError(limited, 429, 'rate_limited')
    await expectError(await simulate(app, 'upstream_error'), 502, 'upstream_error')
    await expectError(await simulate(app, 'timeout'), 504, 'upstream_timeout')
    await expectError(await simulate(app, 'invalid_model_output'), 502, 'invalid_model_output')
    await expectError(await simulate(app, 'nope'), 400, 'invalid_simulate')
    await expectError(await simulate(app, 'slow:abc'), 400, 'invalid_simulate')
    await expectError(await simulate(app, 'slow:-5'), 400, 'invalid_simulate')
    const pair = await post(app, '/v1/readings/compatibility', { personA: person, personB: other }, { 'x-saju-simulate': 'timeout' })
    await expectError(pair, 504, 'upstream_timeout')
  })

  it('uses the same codes and messages as reading/service.ts', () => {
    const service = readFileSync(here('../src/reading/service.ts'), 'utf8')
    for (const name of ['upstream_error', 'timeout', 'invalid_model_output'] as const) {
      const { status, code } = SIMULATED_ERRORS[name]
      expect(service).toContain(`new ReadingError(${status}, '${code}'`)
    }
    expect(service).toContain(SIMULATED_ERRORS.upstream_error.message)
    expect(service).toContain(SIMULATED_ERRORS.timeout.message)
    expect(service).toContain(SIMULATED_ERRORS.invalid_model_output.message)
  })

  it('comes after auth and after input validation, except rate_limited', async () => {
    const { app } = appWithSleep()
    const noKey = await app.request('/v1/readings/natal', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-saju-simulate': 'rate_limited' },
      body: JSON.stringify({ person }),
    })
    await expectError(noKey, 401, 'missing_token')
    await expectError(await simulate(app, 'upstream_error', { person: { ...person, date: 'bad' } }), 400, 'invalid_input')
    await expectError(await simulate(app, 'rate_limited', { person: { ...person, date: 'bad' } }), 429, 'rate_limited')
    await expectError(await post(app, '/v1/readings/nope', { person }, { 'x-saju-simulate': 'timeout' }), 404, 'unknown_theme')
    // health와 themes는 이 헤더를 보지 않는다.
    expect((await app.request('/v1/health', { headers: { 'x-saju-simulate': 'timeout' } })).status).toBe(200)
    expect((await app.request('/v1/themes', { headers: { ...auth, 'x-saju-simulate': 'timeout' } })).status).toBe(200)
  })

  it('delays slow:<ms>, clamps it to 5000 and then answers normally', async () => {
    const { app, slept } = appWithSleep()
    const normal = await (await post(app, '/v1/readings/natal', { person })).text()
    const slow = await simulate(app, 'slow:20')
    expect(slow.status).toBe(200)
    expect(await slow.text()).toBe(normal)
    expect((await simulate(app, 'slow:999999')).status).toBe(200)
    expect(slept).toEqual([20, 5000])
    expect(parseSimulate('slow:5001')).toEqual({ kind: 'slow', ms: 5000 })
    expect(parseSimulate(' slow:0 ')).toEqual({ kind: 'slow', ms: 0 })
    expect(parseSimulate(undefined)).toEqual({ kind: 'none' })

    // 실제 타이머로도 기다린다.
    const real = createSandboxApp()
    const started = Date.now()
    expect((await simulate(real, 'slow:30')).status).toBe(200)
    expect(Date.now() - started).toBeGreaterThanOrEqual(25)
  })
})

describe('CORS', () => {
  it('allows any origin on the sandbox, including preflight without a key', async () => {
    const app = createSandboxApp()
    const origin = 'https://partner.example'
    const preflight = await app.request('/v1/readings/natal', {
      method: 'OPTIONS',
      headers: {
        origin,
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'authorization,content-type,x-saju-simulate',
      },
    })
    expect(preflight.status).toBe(204)
    expect(preflight.headers.get('access-control-allow-origin')).toBe('*')
    expect(preflight.headers.get('x-saju-environment')).toBe('sandbox')
    const allowHeaders = preflight.headers.get('access-control-allow-headers')?.toLowerCase() ?? ''
    for (const name of ['content-type', 'authorization', 'x-saju-simulate', 'if-none-match']) expect(allowHeaders).toContain(name)

    const reading = await post(app, '/v1/readings/natal', { person }, { origin })
    expect(reading.headers.get('access-control-allow-origin')).toBe('*')
    const exposed = reading.headers.get('access-control-expose-headers') ?? ''
    for (const name of ['X-Saju-Environment', 'X-Saju-Sandbox-Seed', 'ETag', 'Retry-After']) expect(exposed).toContain(name)

    // 브라우저가 401 본문을 읽을 수 있어야 한다.
    const denied = await app.request('/v1/themes', { headers: { origin } })
    expect(denied.status).toBe(401)
    expect(denied.headers.get('access-control-allow-origin')).toBe('*')

    // 브라우저에서 토큰을 받는 경로도 프리플라이트와 CORS가 된다.
    const tokenPreflight = await app.request('/v1/auth/token', {
      method: 'OPTIONS',
      headers: { origin, 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization,content-type' },
    })
    expect(tokenPreflight.status).toBe(204)
    const issued = await app.request('/v1/auth/token', {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ api_key: SANDBOX_DEMO_KEY }),
    })
    expect(issued.status).toBe(200)
    expect(issued.headers.get('access-control-allow-origin')).toBe('*')
  })

  it('can be narrowed to a list', async () => {
    const app = createSandboxApp({ corsOrigins: ['https://a.example'] })
    const listed = await app.request('/v1/health', { headers: { ...auth, origin: 'https://a.example' } })
    expect(listed.headers.get('access-control-allow-origin')).toBe('https://a.example')
    const unlisted = await app.request('/v1/health', { headers: { ...auth, origin: 'https://b.example' } })
    expect(unlisted.headers.get('access-control-allow-origin')).toBeNull()
  })
})

describe('the staging bundle has no model code', () => {
  const FORBIDDEN_TEXT = /generativelanguage|generateContent|GEMINI_API_KEY/
  const FORBIDDEN_FILES = ['llm/gemini.ts', 'llm/index.ts', 'reading/service.ts', 'reading/prompts.ts', 'reading/gemini-schema.ts']

  function walk(entry: string): string[] {
    const seen = new Set<string>()
    const queue = [entry]
    while (queue.length > 0) {
      const file = queue.pop() as string
      if (seen.has(file)) continue
      seen.add(file)
      const source = readFileSync(file, 'utf8')
      // 타입만 가져오는 import는 번들에 남지 않는다.
      for (const match of source.matchAll(/(?:import|export)\s+(type\s+)?[^;'"]*?from\s+'(\.[^']+)'/g)) {
        if (match[1]) continue
        const target = resolve(dirname(file), match[2].replace(/\.js$/, '.ts'))
        expect(existsSync(target), `${file} → ${match[2]}`).toBe(true)
        queue.push(target)
      }
    }
    return [...seen]
  }

  it('by walking imports from src/staging.ts', () => {
    const files = walk(here('../src/staging.ts'))
    expect(files.some((file) => file.endsWith('sandbox/render.ts'))).toBe(true)
    for (const file of files) {
      for (const forbidden of FORBIDDEN_FILES) expect(file.endsWith(forbidden), file).toBe(false)
      expect(readFileSync(file, 'utf8'), file).not.toMatch(FORBIDDEN_TEXT)
    }
    // 같은 검사가 프로덕션 엔트리에서는 모델 코드를 찾는다(검사가 살아 있다는 확인).
    expect(walk(here('../src/index.ts')).some((file) => file.endsWith('llm/gemini.ts'))).toBe(true)
  })

  it('by bundling src/staging.ts with esbuild', async () => {
    const { build } = await import('esbuild')
    const bundle = async (entry: string) => {
      const result = await build({
        entryPoints: [here(entry)],
        bundle: true,
        write: false,
        format: 'esm',
        platform: 'neutral',
        mainFields: ['browser', 'module', 'main'],
        conditions: ['workerd', 'worker', 'browser'],
        logLevel: 'silent',
      })
      return result.outputFiles[0].text
    }
    const text = await bundle('../src/staging.ts')
    expect(text).toContain('sandbox-template')
    expect(text).not.toMatch(FORBIDDEN_TEXT)
    // 페르소나 목록(reading/personas.ts)의 이름 '여울이'는 번들에 있다. 프롬프트 문장(persona-voice.ts, prompts.ts)은 없어야 한다.
    expect(text).not.toMatch(/대추야자|모래색 털|사막여우 점술사\)|\[장면\]/)
    expect(text).not.toContain('가격과 결제를 말하지 않는다')
    expect(await bundle('../src/index.ts')).toMatch(FORBIDDEN_TEXT)
  })
})

interface GoldenCase {
  id: string
  path: string
  body: Record<string, unknown>
  expect: { status: number; seed: string; bodySha256: string; pillars: Array<Array<string | null>> } | null
}

describe('golden fixtures', () => {
  const file = here('../fixtures/sandbox-golden.json')
  const golden = JSON.parse(readFileSync(file, 'utf8')) as { note: string; cases: GoldenCase[] }
  const app = createSandboxApp()

  const observe = async (entry: GoldenCase): Promise<NonNullable<GoldenCase['expect']>> => {
    const response = await post(app, entry.path, entry.body)
    const text = await response.text()
    const json = JSON.parse(text) as { seed: string; charts: Array<{ pillars: Record<string, { hanja: string } | null> }> }
    return {
      status: response.status,
      seed: json.seed,
      bodySha256: sha256(text),
      pillars: json.charts.map((chart) => ['year', 'month', 'day', 'hour'].map((key) => chart.pillars[key]?.hanja ?? null)),
    }
  }

  // 다시 만들기: UPDATE_GOLDEN=1 npx vitest run test/sandbox.test.ts
  if (process.env.UPDATE_GOLDEN === '1') {
    it('rewrites fixtures/sandbox-golden.json', async () => {
      for (const entry of golden.cases) entry.expect = await observe(entry)
      writeFileSync(file, `${JSON.stringify(golden, null, 2)}\n`)
    })
    return
  }

  it('has 6 or more cases', () => {
    expect(golden.cases.length).toBeGreaterThanOrEqual(6)
  })

  for (const entry of golden.cases) {
    it(entry.id, async () => {
      expect(entry.expect, 'UPDATE_GOLDEN=1 로 먼저 만든다').not.toBeNull()
      expect(await observe(entry)).toEqual(entry.expect)
      // 골든의 기둥은 엔진이 지금 내는 값과도 같다.
      const people = (entry.body.person ? [entry.body.person] : [entry.body.personA, entry.body.personB]) as BirthRequest[]
      const options = (entry.body.options ?? {}) as CalcOptions
      expect(entry.expect?.pillars).toEqual(
        people.map((who) => {
          const { year, month, day, hour } = calculateChart(who, options).pillars
          return [year.hanja, month.hanja, day.hanja, hour?.hanja ?? null]
        }),
      )
    })
  }
})
