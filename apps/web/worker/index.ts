/**
 * 화면 Worker(byeolsamak, https://byeolsamak.com). 정적 자산은 ASSETS가 그대로 내고, `/v1/*`만 이 코드가 받는다.
 *
 * 브라우저는 같은 출처(`/v1/...`)로 부르고, 이 Worker가 서버 쪽에서 Reading API(byeolsamak-api)로 넘긴다.
 * 넘길 때 웹 전용 API 키(Worker 시크릿 `SAJU_API_KEY`, bsk_live_…)로 받은 액세스 토큰을 붙인다.
 * 키와 토큰은 브라우저로 나가지 않는다. 토큰은 isolate 메모리에만 두고 만료 5분 전에 새로 받는다.
 *
 * 넘기는 경로는 화면이 쓰는 것만이다: GET /v1/health, GET /v1/themes, GET /v1/personas, GET /v1/glossary, POST /v1/readings/<주제>, POST /v1/manse.
 * 풀이 요청 본문에는 이 Worker가 `persona: "yeoul"`을 적어 넣는다(worker/persona.ts). 화면은 persona를 보내지 않고, 보내도 덮어쓴다.
 * 토큰 발급 경로(/v1/auth/token)는 넘기지 않는다. 다른 출처에서 온 브라우저 요청(Origin이 다름)은 403이다.
 */
import { READING_PATH, withWebPersona } from './persona'

interface Fetcher {
  fetch(input: Request | string, init?: RequestInit): Promise<Response>
}

export interface WebEnv {
  ASSETS: Fetcher
  /** byeolsamak-api 서비스 바인딩. 없으면 API_ORIGIN으로 공용 인터넷을 거쳐 부른다. */
  API?: Fetcher
  API_ORIGIN?: string
  /** Worker 시크릿. vars에 적지 않는다. */
  SAJU_API_KEY?: string
}

const DEFAULT_API_ORIGIN = 'https://api.byeolsamak.com'
const SITE_ORIGINS = new Set(['https://byeolsamak.com'])
const REFRESH_MARGIN_MS = 5 * 60 * 1000
const MAX_BODY_BYTES = 16 * 1024

let cached: { token: string; expiresAt: number } | null = null

/** 이 Worker가 직접 내는 오류. API의 오류와 같은 모양이다(무엇이 틀렸는지와 요청 ID). */
function json(status: number, code: string, message: string): Response {
  const requestId = crypto.randomUUID()
  return new Response(JSON.stringify({ error: { code, message }, requestId }), {
    status,
    headers: { 'content-type': 'application/json; charset=UTF-8', 'cache-control': 'no-store', 'x-request-id': requestId },
  })
}

function callApi(env: WebEnv, path: string, init: RequestInit): Promise<Response> {
  const origin = (env.API_ORIGIN || DEFAULT_API_ORIGIN).replace(/\/+$/, '')
  const request = new Request(origin + path, init)
  return env.API ? env.API.fetch(request) : fetch(request)
}

async function accessToken(env: WebEnv, force = false): Promise<string | null> {
  const now = Date.now()
  if (!force && cached && cached.expiresAt - REFRESH_MARGIN_MS > now) return cached.token
  const key = env.SAJU_API_KEY?.trim()
  if (!key) return null
  const response = await callApi(env, '/v1/auth/token', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ api_key: key }),
  })
  if (!response.ok) {
    console.error(JSON.stringify({ event: 'web_token_failed', status: response.status }))
    cached = null
    return null
  }
  const body = (await response.json()) as { access_token?: string; expires_in?: number }
  if (!body.access_token) return null
  cached = { token: body.access_token, expiresAt: now + (body.expires_in ?? 3600) * 1000 }
  return cached.token
}

async function forward(env: WebEnv, request: Request, path: string): Promise<Response> {
  let body: string | undefined
  if (request.method === 'POST') {
    const declared = Number(request.headers.get('content-length'))
    if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return json(413, 'payload_too_large', `본문은 ${MAX_BODY_BYTES}바이트까지 받습니다.`)
    const raw = await request.arrayBuffer()
    if (raw.byteLength > MAX_BODY_BYTES) return json(413, 'payload_too_large', `본문은 ${MAX_BODY_BYTES}바이트까지 받습니다.`)
    // 화면의 풀이는 늘 여울이다. 브라우저가 고르지 못하게 여기서 persona를 적어 넣는다(덮어쓴다).
    body = withWebPersona(new TextDecoder().decode(raw))
  }
  const send = (token: string | null) => {
    const headers: Record<string, string> = { accept: 'application/json' }
    if (body !== undefined) headers['content-type'] = 'application/json'
    if (token) headers.authorization = `Bearer ${token}`
    return callApi(env, path, { method: request.method, headers, body })
  }
  const needsToken = path !== '/v1/health'
  let token = needsToken ? await accessToken(env) : null
  let upstream = await send(token)
  // 토큰이 막 만료됐거나 시크릿이 바뀐 경우 한 번만 새로 받아 다시 보낸다. 401이면 API는 본문을 처리하지 않았다.
  if (needsToken && upstream.status === 401) {
    token = await accessToken(env, true)
    if (token) upstream = await send(token)
  }
  if (needsToken && (upstream.status === 401 || upstream.status === 403)) {
    console.error(JSON.stringify({ event: 'web_upstream_auth', status: upstream.status }))
    return json(503, 'service_unavailable', '지금은 풀이를 받을 수 없어요. 잠시 뒤 다시 시도해 주세요.')
  }
  const headers = new Headers()
  // x-request-id는 API가 만든 요청 ID다. 문의할 때 쓰는 값이라 화면까지 넘긴다.
  for (const name of ['content-type', 'cache-control', 'etag', 'retry-after', 'x-request-id']) {
    const value = upstream.headers.get(name)
    if (value) headers.set(name, value)
  }
  headers.set('x-content-type-options', 'nosniff')
  return new Response(upstream.body, { status: upstream.status, headers })
}

export default {
  async fetch(request: Request, env: WebEnv): Promise<Response> {
    const url = new URL(request.url)
    const path = url.pathname
    if (!path.startsWith('/v1/')) return env.ASSETS.fetch(request)

    const origin = request.headers.get('origin')
    if (origin && !SITE_ORIGINS.has(origin)) return json(403, 'forbidden_origin', '이 주소는 별사막 화면에서만 부를 수 있습니다.')

    const allowed =
      (request.method === 'GET' && (path === '/v1/health' || path === '/v1/themes' || path === '/v1/personas' || path === '/v1/glossary')) ||
      (request.method === 'POST' && (READING_PATH.test(path) || path === '/v1/manse'))
    if (!allowed) return json(404, 'not_found', '없는 경로입니다.')
    try {
      return await forward(env, request, path)
    } catch (error) {
      console.error(JSON.stringify({ event: 'web_proxy_error', message: error instanceof Error ? error.message : String(error) }))
      return json(502, 'upstream_error', '풀이 서버에 닿지 못했어요. 잠시 뒤 다시 시도해 주세요.')
    }
  },
}
