import { describe, expect, it } from 'vitest'
import worker, { type WebEnv } from '../worker/index'
import { WEB_PERSONA, withWebPersona } from '../worker/persona'

const KEY = 'bsk_live_saju-web_not-a-real-key'
const TOKEN = 'header.payload.signature'

/** Reading API 자리에 서는 가짜. 받은 요청을 적어 두고, 풀이 요청에는 받은 본문을 그대로 돌려준다. */
function fakeEnv() {
  const calls: Array<{ path: string; method: string; authorization: string | null; contentType: string | null; body: string }> = []
  const env: WebEnv = {
    ASSETS: { fetch: async () => new Response('asset') },
    SAJU_API_KEY: KEY,
    API: {
      fetch: async (input) => {
        const request = input as Request
        const path = new URL(request.url).pathname
        const body = request.method === 'POST' ? await request.text() : ''
        calls.push({ path, method: request.method, authorization: request.headers.get('authorization'), contentType: request.headers.get('content-type'), body })
        if (path === '/v1/auth/token') return Response.json({ access_token: TOKEN, token_type: 'Bearer', expires_in: 3600 })
        if (path.startsWith('/v1/readings/')) return Response.json({ echoed: JSON.parse(body) }, { headers: { 'x-request-id': 'upstream-request-id' } })
        return Response.json({ ok: true })
      },
    },
  }
  return { env, calls }
}

const post = (path: string, body: string, headers: Record<string, string> = {}) =>
  new Request(`https://byeolsamak.com${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body })

describe('withWebPersona', () => {
  it('adds persona yeoul, keeps bamnuni, and overwrites anything else that was sent', () => {
    expect(WEB_PERSONA).toBe('yeoul')
    expect(JSON.parse(withWebPersona('{"person":{"nickname":"모래"},"preview":true}'))).toEqual({ person: { nickname: '모래' }, preview: true, persona: 'yeoul' })
    for (const sent of ['"sarak"', '7', 'null', '["sarak"]', '{"id":"sarak"}']) {
      expect(JSON.parse(withWebPersona(`{"person":{},"persona":${sent}}`)).persona).toBe('yeoul')
    }
    // 화면이 고를 수 있는 밤눈이는 그대로 통과한다. 사락 같은 private 페르소나와 모르는 값은 여울이가 된다.
    expect(JSON.parse(withWebPersona('{"person":{},"persona":"bamnuni"}')).persona).toBe('bamnuni')
    expect(JSON.parse(withWebPersona('{"person":{},"persona":"yeoul"}')).persona).toBe('yeoul')
    expect(JSON.parse(withWebPersona('{"person":{},"persona":"santa"}')).persona).toBe('santa')
    expect(JSON.parse(withWebPersona('{"person":{},"persona":"Santa"}')).persona).toBe('yeoul')
    for (const sent of ['"Bamnuni"', '"bamnuni "', '"sarak"', '["bamnuni"]']) {
      expect(JSON.parse(withWebPersona(`{"person":{},"persona":${sent}}`)).persona).toBe('yeoul')
    }
    // 같은 키를 두 번 적어도 하나만 남는다.
    expect(withWebPersona('{"persona":"sarak","person":{},"persona":"sarak"}')).toBe('{"persona":"yeoul","person":{}}')
  })

  it('leaves non-object bodies alone, for the API to reject', () => {
    for (const text of ['', 'not json', '[1,2]', '"sarak"', 'null', '7']) expect(withWebPersona(text)).toBe(text)
  })
})

describe('web worker proxy', () => {
  it('lets a visitor pick bamnuni but never a private persona, server-side, with the token', async () => {
    const { env, calls } = fakeEnv()
    for (const [path, sent] of [
      ['/v1/readings/natal', { person: { nickname: '모래' }, preview: true }],
      ['/v1/readings/natal', { person: { nickname: '모래' }, persona: 'sarak' }],
      ['/v1/readings/compatibility', { personA: {}, personB: {}, persona: 'anything' }],
      ['/v1/readings/natal', { person: { nickname: '모래' }, persona: 'bamnuni' }],
    ] as const) {
      const response = await worker.fetch(post(path, JSON.stringify(sent)), env)
      expect(response.status).toBe(200)
      const { echoed } = (await response.json()) as { echoed: Record<string, unknown> }
      expect(echoed).toEqual({ ...sent, persona: 'persona' in sent && sent.persona === 'bamnuni' ? 'bamnuni' : 'yeoul' })
    }
    const readings = calls.filter((call) => call.path.startsWith('/v1/readings/'))
    expect(readings.length).toBe(4)
    expect(readings.map((call) => JSON.parse(call.body).persona)).toEqual(['yeoul', 'yeoul', 'yeoul', 'bamnuni'])
    for (const call of readings) {
      expect(call.authorization).toBe(`Bearer ${TOKEN}`)
      expect(call.contentType).toBe('application/json')
    }
  })

  it('forwards the compatibility relationship untouched', async () => {
    const { env, calls } = fakeEnv()
    await worker.fetch(post('/v1/readings/compatibility', JSON.stringify({ personA: {}, personB: {}, relationship: 'friend' })), env)
    const call = calls.find((item) => item.path === '/v1/readings/compatibility')
    expect(JSON.parse(call?.body ?? '{}').relationship).toBe('friend')
  })

  it('never sends the key or the token back to the browser', async () => {
    const { env } = fakeEnv()
    const response = await worker.fetch(post('/v1/readings/natal', JSON.stringify({ person: {}, note: 'x' })), env)
    const text = await response.text()
    expect(text).not.toContain(KEY)
    expect(text).not.toContain(TOKEN)
    expect([...response.headers.keys()]).not.toContain('authorization')
    // API가 만든 요청 ID는 화면까지 넘긴다.
    expect(response.headers.get('x-request-id')).toBe('upstream-request-id')
    // 토큰 발급 경로는 넘기지 않는다.
    expect((await worker.fetch(post('/v1/auth/token', '{}'), env)).status).toBe(404)
  })

  it('forwards the 만세력 POST with the token, and nothing else outside the list', async () => {
    const { env, calls } = fakeEnv()
    const response = await worker.fetch(post('/v1/manse', JSON.stringify({ person: {}, on: '2026-12-04' })), env)
    expect(response.status).toBe(200)
    const call = calls.find((item) => item.path === '/v1/manse')
    expect(call?.authorization).toBe(`Bearer ${TOKEN}`)
    expect(JSON.parse(call?.body ?? '{}').on).toBe('2026-12-04')
    expect((await worker.fetch(new Request('https://byeolsamak.com/v1/manse'), env)).status).toBe(404)
    expect((await worker.fetch(post('/v1/glossary', '{}'), env)).status).toBe(404)
  })

  it('does not touch GET paths, and still refuses other origins and oversized bodies', async () => {
    const { env, calls } = fakeEnv()
    for (const path of ['/v1/health', '/v1/themes', '/v1/personas', '/v1/glossary']) {
      expect((await worker.fetch(new Request(`https://byeolsamak.com${path}`), env)).status).toBe(200)
    }
    expect(calls.filter((call) => call.method === 'GET').every((call) => call.body === '')).toBe(true)
    const foreign = await worker.fetch(post('/v1/readings/natal', '{}', { origin: 'https://example.com' }), env)
    expect(foreign.status).toBe(403)
    // Worker가 직접 내는 오류도 API의 오류와 같은 모양이다.
    const refused = (await foreign.json()) as { error: { code: string }; requestId: string }
    expect(Object.keys(refused)).toEqual(['error', 'requestId'])
    expect(foreign.headers.get('x-request-id')).toBe(refused.requestId)
    const big = await worker.fetch(post('/v1/readings/natal', JSON.stringify({ pad: 'x'.repeat(17 * 1024) })), env)
    expect(big.status).toBe(413)
    // JSON이 아닌 본문은 손대지 않고 넘긴다(API가 400으로 답한다).
    await worker.fetch(post('/v1/readings/natal', 'not json'), env)
    expect(calls.at(-1)?.body).toBe('not json')
  })
})
