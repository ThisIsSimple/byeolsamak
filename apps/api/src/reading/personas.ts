/**
 * 캐릭터 페르소나 등록부. 풀이의 intro·outro를 누구의 말로 쓰는지 정한다. 사실(간지·오행)과 본문 해요체는 페르소나와 무관하다.
 *
 * 이 파일은 스테이징 샌드박스 번들에도 들어간다. 프롬프트 문장은 여기 두지 않는다:
 * - 모델 프롬프트의 말투 규칙: reading/persona-voice.ts (PERSONA_VOICE, 프로덕션만 import)
 * - 모델 없는 문장 틀: 기본은 sandbox/templates.ts, 사락은 reading/sarak-sample.ts
 * - 페르소나 전용 출력 검사: reading/persona-checks.ts
 * 페르소나를 더하면 PERSONA_IDS와 PERSONAS, 그리고 위의 곳들을 같이 채운다.
 */
export const PERSONA_IDS = ['yeoul', 'bamnuni', 'sarak', 'santa'] as const
export type PersonaId = (typeof PERSONA_IDS)[number]

/** 요청에 persona가 없을 때 쓰는 페르소나. 지금까지의 풀이가 곧 이 목소리다. */
export const DEFAULT_PERSONA_ID: PersonaId = 'yeoul'

export interface Persona {
  id: PersonaId
  /** public: 모든 클라이언트. private: clientIds에 적힌 클라이언트만 쓰고, 목록에서도 그들에게만 보인다. */
  visibility: 'public' | 'private'
  usesNicknames: boolean
  longReading: boolean
  /** 본문을 한자·사주 용어 없는 쉬운 말로 쓰는지(checkPlain이 본다). 여울이 풀이의 규칙을 그대로 쓰는 페르소나가 true다. */
  plainBody: boolean
  displayName: string
  description: string
  /**
   * private 페르소나를 쓸 수 있는 clientId. 액세스 토큰의 sub와 비교한다.
   * clientId `x`의 키는 프로덕션 `bsk_live_x_<sig>`, 스테이징 `bsk_test_x_<sig>`다(auth/live.ts, sandbox/auth.ts).
   */
  clientIds?: readonly string[]
}

export const PERSONAS: Record<PersonaId, Persona> = {
  yeoul: {
    id: 'yeoul',
    visibility: 'public',
    usesNicknames: true,
    longReading: true,
    plainBody: true,
    displayName: '여울이',
    description: '별사막의 사막여우 점술사. 기본 페르소나.',
  },
  // 여울이와 같은 긴 본편·같은 쉬운 말 규칙에 돌려 말하지 않는 말끝만 다르다. 프롬프트: persona-voice.ts, 문장 틀은 여울이의 것을 그대로 쓴다.
  bamnuni: {
    id: 'bamnuni',
    visibility: 'public',
    usesNicknames: true,
    longReading: true,
    plainBody: true,
    displayName: '밤눈이',
    description: '별사막 밤하늘을 지키는 사막 올빼미 점술사. 돌려 말하지 않고 약한 자리와 해 볼 일을 또렷하게 짚어 준다.',
  },
  // 크리스마스에 별사막을 찾아온 호탕한 산타 할아버지. 여울이와 같은 긴 본편·쉬운 말 규칙에 intro·outro의 웃음과 인사만 다르다.
  // 어느 주제에나 쓸 수 있다(주제와 묶이지 않는다). 화면은 santa-gift 입력 화면에서만 고르게 한다. 프롬프트: persona-voice.ts, 문장 틀은 여울이의 것을 그대로 쓴다.
  santa: {
    id: 'santa',
    visibility: 'public',
    usesNicknames: true,
    longReading: true,
    plainBody: true,
    displayName: '산타 할아버지',
    description: '크리스마스에 별사막을 찾아온 호탕한 산타 할아버지. 웃음과 인사로 크게 맞이하고, 풀이는 쉬운 말로 길고 자세하게 건네 준다.',
  },
  // 츠구미 월드의 캐릭터. 규칙의 출처는 docs/personas/sarak.md다. 그 문서에 없는 설정은 넣지 않는다.
  // 문서가 '제안'으로 적은 규칙은 운영자 확인을 기다린다(목록은 persona-voice.ts와 docs/personas.md).
  // 프롬프트 규칙: persona-voice.ts / 출력 검사: persona-checks.ts / 모델 없는 문장 틀: sarak-sample.ts
  sarak: {
    id: 'sarak',
    visibility: 'private',
    usesNicknames: false,
    longReading: false,
    plainBody: false,
    displayName: '사락',
    description: '사주집 「별사막」의 주인. 별 모래를 읽어 준다.',
    clientIds: ['tsugumi'],
  },
}

export function canUsePersona(persona: Persona, clientId: string | null | undefined): boolean {
  if (persona.visibility === 'public') return true
  return typeof clientId === 'string' && (persona.clientIds ?? []).includes(clientId)
}

/** 이 클라이언트가 쓸 수 있는 페르소나. 프롬프트 문장은 싣지 않는다. */
export function listPersonas(clientId: string | null | undefined) {
  return PERSONA_IDS.map((id) => PERSONAS[id])
    .filter((persona) => canUsePersona(persona, clientId))
    .map((persona) => ({
      id: persona.id,
      displayName: persona.displayName,
      description: persona.description,
      default: persona.id === DEFAULT_PERSONA_ID,
    }))
}

/** 없는 id와, 이 클라이언트에게 허용되지 않은 private id를 구분하지 않는다. private 페르소나가 있는지 드러내지 않기 위해서다. */
export const UNKNOWN_PERSONA = {
  code: 'unknown_persona',
  message: '쓸 수 없는 페르소나입니다. GET /v1/personas 의 id를 쓰세요.',
} as const

export type PersonaChoice =
  /** requested: 요청 본문에 persona가 있었다. 그때만 응답에 persona를 되돌려 적는다. */
  { ok: true; id: PersonaId; requested: boolean } | { ok: false }

export function resolvePersona(requested: string | undefined, clientId: string | null | undefined): PersonaChoice {
  if (requested === undefined) return { ok: true, id: DEFAULT_PERSONA_ID, requested: false }
  if (!Object.hasOwn(PERSONAS, requested)) return { ok: false }
  const persona = PERSONAS[requested as PersonaId]
  if (!canUsePersona(persona, clientId)) return { ok: false }
  return { ok: true, id: persona.id, requested: true }
}

/**
 * 손님 라벨을 닉네임으로 바꿔 내보내는지. 사락은 읽는 사람을 부르지 않는다: 문장에 이름도 라벨(손님)도 없어야 하고
 * (persona-checks.ts가 본다), 그래서 바꿀 것도 없다. factLine과 charts의 닉네임은 페르소나와 무관하게 그대로다.
 */
export function personaUsesNicknames(id: PersonaId): boolean {
  return PERSONAS[id].usesNicknames
}

/**
 * 긴 본편(조각으로 나눠 받는 본편)을 쓰는 페르소나인지. 긴 본편의 칸은 근거 줄(간지, 십신 이름)과 영역 칸(돈, 일, 인연)을 쓴다.
 * 사락은 한자와 전문 용어, 돈·만남의 예언을 쓰지 않으므로(persona-checks.ts) 본편도 한 번에 받는 짧은 모양이다.
 */
export function personaWritesLong(id: PersonaId): boolean {
  return PERSONAS[id].longReading
}

/** 본문에 쉬운 말 검사(checkPlain)를 거는 페르소나인지. 사락은 자기 검사(persona-checks.ts)를 쓴다. */
export function personaWritesPlain(id: PersonaId): boolean {
  return PERSONAS[id].plainBody
}
