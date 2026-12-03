/**
 * 공식 화면(saju.yeodam.ai)의 풀이는 늘 여울이다. 화면에는 페르소나를 고르는 자리가 없다.
 * 브라우저가 보낸 풀이 요청 본문에 서버 쪽에서 `persona`를 적어 넣는다. 브라우저가 다른 값을 보냈어도 덮어쓴다.
 * 프로덕션은 화면 Worker(worker/index.ts), 로컬 개발은 Vite 개발 서버(vite.config.ts)가 이 함수를 쓴다.
 */
export const WEB_PERSONA = 'yeoul'

export const READING_PATH = /^\/v1\/readings\/[a-z0-9-]{1,40}$/

/**
 * JSON 객체 본문이면 persona를 WEB_PERSONA로 맞춘 본문을 돌려준다.
 * JSON이 아니거나 객체가 아니면 그대로 돌려준다(API가 400 invalid_json / invalid_input으로 답한다).
 */
export function withWebPersona(bodyText: string): string {
  let value: unknown
  try {
    value = JSON.parse(bodyText)
  } catch {
    return bodyText
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return bodyText
  return JSON.stringify({ ...(value as Record<string, unknown>), persona: WEB_PERSONA })
}
