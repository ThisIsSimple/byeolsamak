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
export interface Catalog { books: Book[]; characters: Character[] }
export interface Example {
  input: object
  calls: { part: PartId; messages: LlmMessage[]; schema: object }[]
  response: ReadingResponse | DailyReadingResponse | TodayFortuneResponse
}
