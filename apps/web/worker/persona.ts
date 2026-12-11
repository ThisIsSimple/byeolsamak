/**
 * 공식 화면(byeolsamak.com)의 풀이는 여울이(기본), 밤눈이, 산타 할아버지 가운데 손님이 고른 쪽이다. 모두 public 페르소나다. 산타는 화면이 산타 선물 확인서 입력 화면에서만 고르게 한다(서버는 주제를 가리지 않는다).
 * 브라우저가 보낸 풀이 요청 본문의 `persona`가 허용 목록(WEB_PERSONAS)에 있으면 그대로 두고, 없거나 다른 값(private 페르소나 포함)이면
 * 서버 쪽에서 여울이로 덮어쓴다. 화면이 private 페르소나를 쓰지 못하게 하는 자리가 여기다.
 * 프로덕션은 화면 Worker(worker/index.ts), 로컬 개발은 Vite 개발 서버(vite.config.ts)가 이 함수를 쓴다.
 */
export const WEB_PERSONAS = ['yeoul', 'bamnuni', 'santa'] as const
export type WebPersona = (typeof WEB_PERSONAS)[number]

/** 고르지 않았거나 허용되지 않은 값일 때의 페르소나. */
export const WEB_PERSONA: WebPersona = 'yeoul'

export const READING_PATH = /^\/v1\/readings\/[a-z0-9-]{1,40}$/

export function webPersonaOf(value: unknown): WebPersona {
  return WEB_PERSONAS.find((id) => id === value) ?? WEB_PERSONA
}

/**
 * JSON 객체 본문이면 persona를 허용 목록의 값으로 맞춘 본문을 돌려준다(허용되지 않으면 여울이).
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
  const body = value as Record<string, unknown>
  return JSON.stringify({ ...body, persona: webPersonaOf(body.persona) })
}
