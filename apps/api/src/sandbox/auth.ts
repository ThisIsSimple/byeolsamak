/**
 * 스테이징(샌드박스) 인증. 두 단계다.
 *   1. API 키 → `POST /v1/auth/token` → 액세스 토큰(1시간)
 *   2. 풀이·주제 경로는 `Authorization: Bearer <액세스 토큰>`
 *
 * DB가 없다. 키와 토큰은 Worker 시크릿 `API_KEY_SIGNING_SECRET` 하나로 서명하고 검증한다.
 * Web Crypto(crypto.subtle)만 써서 Workers와 Node에서 같이 돈다. 프로덕션 앱에는 연결하지 않는다.
 */

/**
 * 공개 데모 키. 비밀이 아니다. 문서와 예제에 그대로 적는다.
 * 이 키로는 예시 풀이만 나오고, 프로덕션에서는 받지 않는다.
 */
export const SANDBOX_DEMO_KEY = 'bsk_test_demo'
export const DEMO_CLIENT_ID = 'demo'

export const TOKEN_ENDPOINT = '/auth/token'
export const TOKEN_ISSUER = 'api-staging.saju.yeodam.ai'
export const TOKEN_ENV = 'staging'
export const TOKEN_TTL_SECONDS = 3600

/**
 * 시크릿이 없을 때 데모 토큰을 서명하는 고정 키. **공개 값이다. 비밀이 아니다.**
 * `API_KEY_SIGNING_SECRET`이 비어 있는 스테이징에서만, 그리고 `sub`가 demo인 토큰에만 쓴다.
 * 누구나 이 키로 데모 토큰을 만들 수 있지만, 데모 키 자체가 공개이고 스테이징은 예시 풀이만 돌려주므로
 * 얻는 것이 없다. 시크릿이 설정되면 이 키는 쓰지 않는다(데모 토큰도 시크릿에서 나온 키로 서명한다).
 */
export const DEMO_TOKEN_SIGNING_KEY = 'byeolsamak-sandbox-public-demo-token-key-v1'

const TEST_PREFIX = 'bsk_test_'
const LIVE_PREFIX = 'bsk_live_'
const API_KEY_PREFIX = 'bsk_'
const CLIENT_ID = /^[a-z0-9-]{3,32}$/
const SIGNATURE_LENGTH = 32
/** clientId에는 밑줄이 없어서, 접두사 뒤의 첫 밑줄이 clientId와 서명을 가른다. */
const SIGNED_KEY = /^bsk_test_([a-z0-9-]{3,32})_([A-Za-z0-9_-]{32})$/
export const TOKEN_KEY_LABEL = 'access-token-v1'
export const JWT_HEADER = { alg: 'HS256', typ: 'JWT' } as const

const encoder = new TextEncoder()
const decoder = new TextDecoder()

export type AuthErrorCode =
  | 'invalid_api_key'
  | 'live_key_on_test'
  | 'test_key_on_live'
  | 'missing_token'
  | 'token_expired'
  | 'invalid_token'
  | 'api_key_not_token'

export interface AuthFailure {
  ok: false
  status: 401 | 403
  code: AuthErrorCode
  message: string
}

export type KeyCheck = { ok: true; clientId: string } | AuthFailure
export type TokenCheck = { ok: true; clientId: string; exp: number } | AuthFailure
export type PrefixCheck = { ok: true } | AuthFailure

export interface AccessTokenClaims {
  iss: string
  sub: string
  env: string
  iat: number
  exp: number
}

/** 빈 문자열과 공백만 있는 값은 "설정 안 됨"으로 본다. */
export function normalizeSecret(secret: string | null | undefined): string | null {
  const trimmed = secret?.trim()
  return trimmed ? trimmed : null
}

export function isClientId(value: string): boolean {
  return CLIENT_ID.test(value)
}

export function base64url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function fromBase64url(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null
  try {
    const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'))
    return Uint8Array.from(binary, (char) => char.charCodeAt(0))
  } catch {
    return null
  }
}

/** 타입 설정(types: node)에 전역 CryptoKey 타입이 없어서 importKey의 반환형에서 가져온다. */
export type HmacKey = Awaited<ReturnType<typeof crypto.subtle.importKey>>

export async function hmacKey(raw: Uint8Array): Promise<HmacKey> {
  return crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
}

export async function hmac(keyBytes: Uint8Array, message: string): Promise<Uint8Array> {
  const key = await hmacKey(keyBytes)
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(message)))
}

/** 길이가 같은 두 문자열을 끝까지 비교한다. 먼저 틀린 자리에서 멈추지 않는다. */
export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

async function keySignature(secret: string, clientId: string): Promise<string> {
  const mac = await hmac(encoder.encode(secret), `${TEST_PREFIX}${clientId}`)
  return base64url(mac).slice(0, SIGNATURE_LENGTH)
}

/**
 * 서비스별 샌드박스 키를 만든다: `bsk_test_<clientId>_<sig>`.
 * sig = base64url(HMAC-SHA256(secret, "bsk_test_" + clientId))의 앞 32자.
 * 순수 함수다. 같은 시크릿과 clientId는 늘 같은 키를 낸다. 발급 목록을 따로 두지 않는다.
 */
export async function signApiKey(secret: string, clientId: string): Promise<string> {
  const normalized = normalizeSecret(secret)
  if (!normalized) throw new Error('API_KEY_SIGNING_SECRET이 비어 있습니다.')
  if (!isClientId(clientId)) throw new Error('clientId는 [a-z0-9-] 3~32자입니다. 밑줄은 쓸 수 없습니다.')
  if (clientId === DEMO_CLIENT_ID) throw new Error(`clientId "${DEMO_CLIENT_ID}"는 공개 데모 키(${SANDBOX_DEMO_KEY})의 자리입니다.`)
  return `${TEST_PREFIX}${clientId}_${await keySignature(normalized, clientId)}`
}

/**
 * API 키 검사. 받는 키는 공개 데모 키와, 이 시크릿으로 서명한 bsk_test_ 키뿐이다.
 * 시크릿이 없으면 데모 키만 통한다.
 */
export async function verifyApiKey(key: string | null | undefined, secret: string | null | undefined): Promise<KeyCheck> {
  const invalid: KeyCheck = { ok: false, status: 401, code: 'invalid_api_key', message: '알 수 없는 샌드박스 API 키입니다.' }
  if (!key) return { ...invalid, message: 'API 키가 필요합니다. 본문 {"api_key":"..."} 또는 Authorization: Bearer <API 키>로 보내세요.' }
  if (key.startsWith(LIVE_PREFIX)) {
    return {
      ok: false,
      status: 403,
      code: 'live_key_on_test',
      message: '샌드박스에서는 bsk_live_ 키를 쓸 수 없습니다. bsk_test_ 키를 쓰세요.',
    }
  }
  if (key === SANDBOX_DEMO_KEY) return { ok: true, clientId: DEMO_CLIENT_ID }
  const match = SIGNED_KEY.exec(key)
  const normalized = normalizeSecret(secret)
  if (!match || !normalized) return invalid
  const [, clientId, signature] = match
  const expected = await keySignature(normalized, clientId)
  return constantTimeEqual(signature, expected) ? { ok: true, clientId } : invalid
}

/**
 * 토큰 서명 키. 시크릿이 있으면 HMAC(secret, "access-token-v1"), 없으면 공개 데모 키(DEMO_TOKEN_SIGNING_KEY).
 * API 키 서명과 다른 키를 써서, 키 서명과 토큰 서명이 서로의 자리에 쓰이지 않게 한다.
 */
async function tokenSigningKey(secret: string | null): Promise<HmacKey> {
  if (secret === null) return hmacKey(encoder.encode(DEMO_TOKEN_SIGNING_KEY))
  return hmacKey(await hmac(encoder.encode(secret), TOKEN_KEY_LABEL))
}

export const encodeJson = (value: unknown) => base64url(encoder.encode(JSON.stringify(value)))

/**
 * 액세스 토큰(HS256 JWT)을 만든다. nowMs는 Date.now()와 같은 밀리초다.
 * 시크릿이 없으면 demo 클라이언트의 토큰만 만든다.
 */
export async function issueAccessToken(
  secret: string | null | undefined,
  clientId: string,
  nowMs: number,
): Promise<{ token: string; claims: AccessTokenClaims }> {
  const normalized = normalizeSecret(secret)
  if (normalized === null && clientId !== DEMO_CLIENT_ID) {
    throw new Error('시크릿 없이는 demo 클라이언트의 토큰만 만들 수 있습니다.')
  }
  const iat = Math.floor(nowMs / 1000)
  const claims: AccessTokenClaims = { iss: TOKEN_ISSUER, sub: clientId, env: TOKEN_ENV, iat, exp: iat + TOKEN_TTL_SECONDS }
  const signingInput = `${encodeJson(JWT_HEADER)}.${encodeJson(claims)}`
  const key = await tokenSigningKey(normalized)
  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(signingInput)))
  return { token: `${signingInput}.${base64url(signature)}`, claims }
}

export function parseJsonPart(part: string): Record<string, unknown> | null {
  const bytes = fromBase64url(part)
  if (!bytes) return null
  try {
    const value: unknown = JSON.parse(decoder.decode(bytes))
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/** 액세스 토큰 검사. 서명 → 클레임(iss, env, sub) → 만료 순이다. 서명이 틀린 토큰은 만료 여부를 알려 주지 않는다. */
export async function verifyAccessToken(
  token: string | null | undefined,
  secret: string | null | undefined,
  nowMs: number,
): Promise<TokenCheck> {
  if (!token) {
    return {
      ok: false,
      status: 401,
      code: 'missing_token',
      message: `Authorization: Bearer <액세스 토큰> 헤더가 필요합니다. 토큰은 POST /v1${TOKEN_ENDPOINT} 에서 받습니다.`,
    }
  }
  if (token.startsWith(API_KEY_PREFIX)) {
    return {
      ok: false,
      status: 401,
      code: 'api_key_not_token',
      message: `API 키는 이 경로에 바로 쓸 수 없습니다. POST /v1${TOKEN_ENDPOINT} 에서 액세스 토큰으로 바꾼 뒤 그 토큰을 Bearer로 보내세요.`,
    }
  }
  const invalid: TokenCheck = { ok: false, status: 401, code: 'invalid_token', message: '액세스 토큰이 올바르지 않습니다.' }
  const parts = token.split('.')
  if (parts.length !== 3) return invalid
  const [headerPart, payloadPart, signaturePart] = parts
  const header = parseJsonPart(headerPart)
  // alg는 HS256만 받는다. none이나 다른 알고리즘으로 바꿔 낸 토큰은 서명을 보기 전에 버린다.
  if (!header || header.alg !== JWT_HEADER.alg) return invalid
  const signature = fromBase64url(signaturePart)
  if (!signature) return invalid

  const normalized = normalizeSecret(secret)
  const key = await tokenSigningKey(normalized)
  // crypto.subtle.verify는 일정 시간 비교다.
  const signed = await crypto.subtle.verify('HMAC', key, signature, encoder.encode(`${headerPart}.${payloadPart}`))
  if (!signed) return invalid

  const claims = parseJsonPart(payloadPart)
  if (!claims) return invalid
  const { iss, sub, env, exp } = claims
  if (iss !== TOKEN_ISSUER || env !== TOKEN_ENV) return invalid
  if (typeof sub !== 'string' || !isClientId(sub)) return invalid
  if (typeof exp !== 'number' || !Number.isFinite(exp)) return invalid
  // 공개 데모 키로 서명한 토큰은 demo 클라이언트만 될 수 있다.
  if (normalized === null && sub !== DEMO_CLIENT_ID) return invalid
  if (Math.floor(nowMs / 1000) >= exp) {
    return {
      ok: false,
      status: 401,
      code: 'token_expired',
      message: `액세스 토큰이 만료됐습니다. POST /v1${TOKEN_ENDPOINT} 에서 새로 받으세요.`,
    }
  }
  return { ok: true, clientId: sub, exp }
}

/** `Authorization: Bearer <값>`에서 값만 꺼낸다. 모양이 다르면 null. */
export function bearerToken(header: string | null | undefined): string | null {
  if (!header) return null
  const match = /^Bearer[ ]+(\S+)$/i.exec(header.trim())
  return match ? match[1] : null
}

/**
 * bsk_test_ 키가 프로덕션에 오면 403 test_key_on_live. 프로덕션 인증은 auth/live.ts가 같은 검사를 한다.
 */
export function checkLiveKeyPrefix(authorization: string | null | undefined): PrefixCheck {
  const key = bearerToken(authorization)
  if (key?.startsWith(TEST_PREFIX)) {
    return {
      ok: false,
      status: 403,
      code: 'test_key_on_live',
      message: '프로덕션에서는 bsk_test_ 키를 쓸 수 없습니다. 샌드박스 주소를 쓰세요.',
    }
  }
  return { ok: true }
}
