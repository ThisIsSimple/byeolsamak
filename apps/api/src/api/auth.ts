import type { Context as HonoContext, Hono } from 'hono'
import {
  TOKEN_ENDPOINT,
  TOKEN_TTL_SECONDS,
  bearerToken,
  issueLiveAccessToken,
  normalizeSecret,
  verifyLiveAccessToken,
  verifyLiveApiKey,
} from '../auth/live.js'

export interface LiveAuthOptions {
  /** 프로덕션 Worker 시크릿 `API_KEY_SIGNING_SECRET`. 비어 있으면 주제·풀이·토큰 경로가 모두 503이다(열리지 않는다). */
  signingSecret: string | null | undefined
  /** 지금 시각(밀리초). 테스트가 바꿔 끼운다. */
  now?: () => number
  log?: (entry: Record<string, unknown>) => void
}

/** 요청 ID는 앱(api/app.ts)의 첫 미들웨어가 만든다. 오류 본문에 그 값을 싣는다. */
type AuthEnv = { Variables: { requestId: string } }
type Context = HonoContext<AuthEnv>

const MAX_TOKEN_BODY_BYTES = 16 * 1024

const UNAVAILABLE = { code: 'auth_unavailable', message: '지금은 인증을 처리할 수 없습니다. 잠시 뒤 다시 시도해 주세요.' } as const

/**
 * 프로덕션 API에 키 → 토큰 → Bearer 인증을 건다. 라우트보다 먼저 불러야 미들웨어가 앞에 선다.
 * health는 열어 둔다. 토큰 발급 경로는 키를 응답·로그에 되돌려 적지 않는다.
 */
export function installLiveAuth(api: Hono<AuthEnv>, options: LiveAuthOptions): { clientIdOf: (c: Context) => string | null } {
  // 토큰 검사를 통과한 요청의 clientId(토큰의 sub). 응답에는 싣지 않고, 페르소나 권한을 볼 때만 쓴다.
  const clients = new WeakMap<Request, string>()
  const secret = normalizeSecret(options.signingSecret)
  const now = options.now ?? (() => Date.now())
  const log = options.log ?? ((entry: Record<string, unknown>) => console.error(JSON.stringify(entry)))

  const errorJson = (c: Context, status: 400 | 401 | 403 | 413 | 503, code: string, message: string): Response =>
    c.json({ error: { code, message }, requestId: c.get('requestId') }, status)

  const deny = (c: Context, failure: { status: 401 | 403; code: string; message: string }): Response => {
    if (failure.status === 401) c.header('WWW-Authenticate', 'Bearer')
    return errorJson(c, failure.status, failure.code, failure.message)
  }

  const requireToken = async (c: Context, next: () => Promise<void>) => {
    if (!secret) {
      log({ event: 'auth_unconfigured', requestId: c.get('requestId'), path: c.req.path })
      return errorJson(c, 503, UNAVAILABLE.code, UNAVAILABLE.message)
    }
    const checked = await verifyLiveAccessToken(bearerToken(c.req.header('authorization')), secret, now())
    if (!checked.ok) return deny(c, checked)
    log({ event: 'auth_ok', requestId: c.get('requestId'), client: checked.clientId, path: c.req.path })
    clients.set(c.req.raw, checked.clientId)
    await next()
  }
  api.use('/themes', requireToken)
  api.use('/personas', requireToken)
  api.use('/readings/*', requireToken)
  api.use('/manse', requireToken)
  api.use('/glossary', requireToken)

  api.post(TOKEN_ENDPOINT, async (c) => {
    c.header('Cache-Control', 'no-store')
    if (!secret) {
      log({ event: 'auth_unconfigured', requestId: c.get('requestId'), path: c.req.path })
      return errorJson(c, 503, UNAVAILABLE.code, UNAVAILABLE.message)
    }
    const declared = Number(c.req.header('content-length'))
    if (Number.isFinite(declared) && declared > MAX_TOKEN_BODY_BYTES) {
      return errorJson(c, 413, 'payload_too_large', `본문은 ${MAX_TOKEN_BODY_BYTES}바이트까지 받습니다.`)
    }
    const text = await c.req.text()
    if (text.length > MAX_TOKEN_BODY_BYTES) {
      return errorJson(c, 413, 'payload_too_large', `본문은 ${MAX_TOKEN_BODY_BYTES}바이트까지 받습니다.`)
    }
    let apiKey = bearerToken(c.req.header('authorization'))
    if (text.trim() !== '') {
      let value: unknown
      try {
        value = JSON.parse(text)
      } catch {
        return errorJson(c, 400, 'invalid_json', 'JSON 본문이 아닙니다.')
      }
      const fromBody = (value as { api_key?: unknown } | null)?.api_key
      if (typeof fromBody === 'string') apiKey = fromBody.trim()
    }
    const checked = await verifyLiveApiKey(apiKey, secret)
    if (!checked.ok) return deny(c, checked)
    const { token } = await issueLiveAccessToken(secret, checked.clientId, now())
    log({ event: 'token_issued', requestId: c.get('requestId'), client: checked.clientId })
    return c.json({ access_token: token, token_type: 'Bearer', expires_in: TOKEN_TTL_SECONDS })
  })

  return { clientIdOf: (c) => clients.get(c.req.raw) ?? null }
}
