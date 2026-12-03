/**
 * 프로덕션(라이브) 인증. 스테이징(sandbox/auth.ts)과 같은 두 단계다.
 *   1. API 키(bsk_live_<clientId>_<sig>) → `POST /v1/auth/token` → 액세스 토큰(1시간, HS256 JWT)
 *   2. 주제·풀이 경로는 `Authorization: Bearer <액세스 토큰>`
 *
 * DB가 없다. 키와 토큰은 프로덕션 Worker 시크릿 `API_KEY_SIGNING_SECRET` 하나로 서명하고 검증한다.
 * 스테이징과 다른 시크릿을 쓴다. 공개 데모 키는 없다. 시크릿이 없으면 아무 키도 받지 않는다(닫힌 쪽으로 실패).
 * 키 하나만 따로 끊는 기능은 없다. 시크릿을 바꾸면 모든 키와 토큰이 한꺼번에 무효가 된다.
 */
import {
  JWT_HEADER,
  TOKEN_ENDPOINT,
  TOKEN_KEY_LABEL,
  TOKEN_TTL_SECONDS,
  base64url,
  constantTimeEqual,
  encodeJson,
  fromBase64url,
  hmac,
  hmacKey,
  isClientId,
  normalizeSecret,
  parseJsonPart,
  type AccessTokenClaims,
  type HmacKey,
  type KeyCheck,
  type TokenCheck,
} from '../sandbox/auth.js'

export { TOKEN_ENDPOINT, TOKEN_TTL_SECONDS, bearerToken, normalizeSecret } from '../sandbox/auth.js'

export const LIVE_PREFIX = 'bsk_live_'
const TEST_PREFIX = 'bsk_test_'
const API_KEY_PREFIX = 'bsk_'
export const LIVE_TOKEN_ISSUER = 'api.byeolsamak.com'
export const LIVE_TOKEN_ENV = 'production'
const SIGNATURE_LENGTH = 32
/** clientId에는 밑줄이 없어서, 접두사 뒤의 첫 밑줄이 clientId와 서명을 가른다. */
const SIGNED_LIVE_KEY = /^bsk_live_([a-z0-9-]{3,32})_([A-Za-z0-9_-]{32})$/
/** 프로덕션에서 쓰지 않는 clientId. 스테이징 데모 키 자리라 헷갈리지 않게 막는다. */
const RESERVED_CLIENT_IDS = new Set(['demo'])

const encoder = new TextEncoder()

async function liveKeySignature(secret: string, clientId: string): Promise<string> {
  const mac = await hmac(encoder.encode(secret), `${LIVE_PREFIX}${clientId}`)
  return base64url(mac).slice(0, SIGNATURE_LENGTH)
}

/** 서비스별 프로덕션 키를 만든다. 순수 함수다. 같은 시크릿과 clientId는 늘 같은 키다. */
export async function signLiveApiKey(secret: string, clientId: string): Promise<string> {
  const normalized = normalizeSecret(secret)
  if (!normalized) throw new Error('API_KEY_SIGNING_SECRET이 비어 있습니다.')
  if (!isClientId(clientId)) throw new Error('clientId는 [a-z0-9-] 3~32자입니다. 밑줄은 쓸 수 없습니다.')
  if (RESERVED_CLIENT_IDS.has(clientId)) throw new Error(`clientId "${clientId}"는 프로덕션에서 쓰지 않습니다.`)
  return `${LIVE_PREFIX}${clientId}_${await liveKeySignature(normalized, clientId)}`
}

/** 프로덕션 API 키 검사. 이 시크릿으로 서명한 bsk_live_ 키만 받는다. bsk_test_ 키는 403 test_key_on_live. */
export async function verifyLiveApiKey(key: string | null | undefined, secret: string | null | undefined): Promise<KeyCheck> {
  const invalid: KeyCheck = { ok: false, status: 401, code: 'invalid_api_key', message: '알 수 없는 API 키입니다.' }
  if (!key) {
    return { ...invalid, message: 'API 키가 필요합니다. 본문 {"api_key":"..."} 또는 Authorization: Bearer <API 키>로 보내세요.' }
  }
  if (key.startsWith(TEST_PREFIX)) {
    return {
      ok: false,
      status: 403,
      code: 'test_key_on_live',
      message: '프로덕션에서는 bsk_test_ 키를 쓸 수 없습니다. 샌드박스 주소를 쓰세요.',
    }
  }
  const match = SIGNED_LIVE_KEY.exec(key)
  const normalized = normalizeSecret(secret)
  if (!match || !normalized) return invalid
  const [, clientId, signature] = match
  if (RESERVED_CLIENT_IDS.has(clientId)) return invalid
  const expected = await liveKeySignature(normalized, clientId)
  return constantTimeEqual(signature, expected) ? { ok: true, clientId } : invalid
}

/** 토큰 서명 키는 HMAC(secret, "access-token-v1"). API 키 서명과 다른 키다. */
async function liveTokenKey(secret: string): Promise<HmacKey> {
  return hmacKey(await hmac(encoder.encode(secret), TOKEN_KEY_LABEL))
}

export async function issueLiveAccessToken(
  secret: string | null | undefined,
  clientId: string,
  nowMs: number,
): Promise<{ token: string; claims: AccessTokenClaims }> {
  const normalized = normalizeSecret(secret)
  if (!normalized) throw new Error('API_KEY_SIGNING_SECRET이 비어 있습니다.')
  if (!isClientId(clientId)) throw new Error('clientId 모양이 아닙니다.')
  const iat = Math.floor(nowMs / 1000)
  const claims: AccessTokenClaims = { iss: LIVE_TOKEN_ISSUER, sub: clientId, env: LIVE_TOKEN_ENV, iat, exp: iat + TOKEN_TTL_SECONDS }
  const signingInput = `${encodeJson(JWT_HEADER)}.${encodeJson(claims)}`
  const key = await liveTokenKey(normalized)
  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(signingInput)))
  return { token: `${signingInput}.${base64url(signature)}`, claims }
}

/** 프로덕션 액세스 토큰 검사. 서명 → 클레임(iss, env, sub) → 만료 순. 스테이징 토큰은 iss/env가 달라 통하지 않는다. */
export async function verifyLiveAccessToken(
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
  const normalized = normalizeSecret(secret)
  if (!normalized) return invalid
  const parts = token.split('.')
  if (parts.length !== 3) return invalid
  const [headerPart, payloadPart, signaturePart] = parts
  const header = parseJsonPart(headerPart)
  if (!header || header.alg !== JWT_HEADER.alg) return invalid
  const signature = fromBase64url(signaturePart)
  if (!signature) return invalid
  const key = await liveTokenKey(normalized)
  const signed = await crypto.subtle.verify('HMAC', key, signature, encoder.encode(`${headerPart}.${payloadPart}`))
  if (!signed) return invalid
  const claims = parseJsonPart(payloadPart)
  if (!claims) return invalid
  const { iss, sub, env, exp } = claims
  if (iss !== LIVE_TOKEN_ISSUER || env !== LIVE_TOKEN_ENV) return invalid
  if (typeof sub !== 'string' || !isClientId(sub)) return invalid
  if (typeof exp !== 'number' || !Number.isFinite(exp)) return invalid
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
