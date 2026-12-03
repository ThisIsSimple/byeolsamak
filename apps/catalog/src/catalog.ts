import type { ReadingId, PartId } from '../../api/src/reading/themes.js'
import type { PersonaId } from '../../api/src/reading/personas.js'
import type { LlmMessage } from '../../api/src/llm/types.js'
import type { ReadingResponse, DailyReadingResponse, TodayFortuneResponse } from '@byeolsamak/contracts'

export interface Book {
  id: ReadingId
  title: string
  subtitle: string
  topic: string
  art: string
  model: string
  provider: string
  fields: Array<{ key: string; label: string; required: boolean }>
}
export interface Character {
  id: PersonaId
  name: string
  description: string
  access: string
}
/** 예시 손님. fixtures/personas.json의 가상 페르소나다(실제 사람이 아니다). */
export interface SubjectView {
  main: { id: string; title: string }
  partner: { id: string; title: string }
  /** 요청에 넣은 손님(person)과 궁합 상대(partner). */
  person: Record<string, unknown>
  partnerPerson: Record<string, unknown>
  on: string
}
/** 한 표로 보는 길이·시간·비용. 테마 × 캐릭터 × 본편/미리보기. */
export interface MeasurementRow { id: string; persona: string; edition: 'full' | 'preview'; measured: Measured }
export interface Catalog { books: Book[]; characters: Character[]; subject: SubjectView; builtAt: string; measurements: MeasurementRow[] }
/** 예시 하나의 출처와 길이·시간·비용. */
export interface Measured {
  source: 'gemini' | 'mock' | 'engine'
  recordedAt?: string
  model?: string
  /** 손님이 읽는 글자 수. */
  chars?: number
  sections?: Array<{ title: string; chars: number }>
  /** 요청~응답 시간(ms). */
  wallMs?: number
  attempts?: number
  inputTokens?: number
  outputTokens?: number
  thoughtsTokens?: number
  estimatedKrw?: number
  responseBytes: number
}
export interface Example {
  input: object
  calls: { part: PartId; messages: LlmMessage[]; schema: object }[]
  response: ReadingResponse | DailyReadingResponse | TodayFortuneResponse
  measured: Measured
}
