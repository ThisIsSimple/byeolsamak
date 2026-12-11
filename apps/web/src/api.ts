import { todayFortuneResponseSchema } from '@byeolsamak/contracts'
import type { ChartView, GlossaryResponse, ManseResponse, PairRelationView, PairView, PersonInput, ReadingResponse, ReadingView } from '@byeolsamak/contracts'

export type { ChartView, GlossaryResponse, ManseResponse, PairRelationView, PairView, PersonInput, ReadingResponse, ReadingView }

/**
 * Reading API의 주소. 빌드할 때 VITE_API_BASE_URL로 정한다(프로덕션은 .env.production).
 * 비어 있으면 같은 출처이고, 개발에서는 Vite가 /v1 을 localhost:3000 으로 넘긴다.
 */
const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '')

export const apiUrl = (path: string): string => `${API_BASE}/v1${path}`

/**
 * 풀이를 받지 못했다. message는 손님에게 그대로 보여 줄 문장이다.
 * 서버·모델·네트워크 문제면 다시 눌러 달라는 말까지 들어 있다. 입력이 틀렸을 때(4xx)는 서버가 준 이유를 그대로 싣는다.
 */
export class ReadingRequestError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ReadingRequestError'
  }
}

const TRY_AGAIN = '풀이를 받지 못했어요. 잠시 뒤에 다시 눌러 주세요.'

export async function postReading(path: string, body: unknown): Promise<ReadingResponse> {
  const payload = await callApi(path, { method: 'POST', body })
  if (!isRecord(payload.reading)) throw new ReadingRequestError(TRY_AGAIN)
  return payload as unknown as ReadingResponse
}

/** 만세력. 계산만 하므로 모델을 부르지 않는다. on은 세운·월운의 기준 날짜(손님 기기의 오늘). */
export async function postManse(person: PersonInput, on: string): Promise<ManseResponse> {
  const payload = await callApi('/manse', { method: 'POST', body: { person, on } })
  if (!isRecord(payload.manse)) throw new ReadingRequestError(TRY_AGAIN)
  return payload as unknown as ManseResponse
}

let glossary: Promise<GlossaryResponse> | null = null

/** 용어 풀이. 한 번만 받아 둔다. 실패하면 다음에 다시 받는다. */
export function getGlossary(): Promise<GlossaryResponse> {
  glossary ??= callApi('/glossary', { method: 'GET' })
    .then((payload) => {
      if (!Array.isArray(payload.entries)) throw new ReadingRequestError(TRY_AGAIN)
      return payload as unknown as GlossaryResponse
    })
    .catch((error: unknown) => {
      glossary = null
      throw error
    })
  return glossary
}

async function callApi(path: string, init: { method: 'GET' | 'POST'; body?: unknown }): Promise<Record<string, unknown>> {
  let response: Response
  try {
    response = await fetch(apiUrl(path), {
      method: init.method,
      headers: init.body === undefined ? {} : { 'content-type': 'application/json' },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    })
  } catch {
    throw new ReadingRequestError('별사막에 닿지 못했어요. 연결을 확인하고 다시 눌러 주세요.')
  }
  // 본문이 JSON이 아니거나("Bad Gateway") 객체가 아닐 수 있다. 모양을 본 뒤에만 읽는다.
  const payload: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const error = isRecord(payload) && isRecord(payload.error) ? payload.error : null
    // 5xx의 문장은 다음에 할 일까지 담고 있다. 덧붙이지 않는다.
    throw new ReadingRequestError(error && typeof error.message === 'string' && error.message ? error.message : TRY_AGAIN)
  }
  if (!isRecord(payload)) throw new ReadingRequestError(TRY_AGAIN)
  return payload
}

export async function postTodayFortune(body: unknown) {
  const result = todayFortuneResponseSchema.safeParse(await callApi('/readings/today-fortune', { method: 'POST', body }))
  if (!result.success) throw new ReadingRequestError(TRY_AGAIN)
  return result.data
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/** 폼 값을 API 입력으로 바꾼다. 이름이 비면 "손님", 출생지가 비면 "서울". 날짜 8자리 → YYYY-MM-DD, 시간 4자리 → HH:MM. */
export function readBirth(form: HTMLFormElement, prefix = ''): Omit<PersonInput, 'gender' | 'nickname'> {
  const field = (name: string) => form.elements.namedItem(prefix + name) as HTMLInputElement | HTMLSelectElement | null
  const calendar = field('calendar')?.value === 'lunar' ? 'lunar' : 'solar'
  const leap = (form.elements.namedItem(prefix + 'leap') as HTMLInputElement | null)?.checked === true
  const dateDigits = (field('date')?.value ?? '').replace(/\D/g, '')
  const unknown = (form.elements.namedItem(prefix + 'unknown') as HTMLInputElement | null)?.checked === true
  const timeDigits = (field('time')?.value ?? '').replace(/\D/g, '')
  const place = field('place')?.value.trim() || '서울'
  const lonRaw = field('longitude')?.value.trim() ?? ''
  if (dateDigits.length !== 8) throw new ReadingRequestError('생년월일을 숫자 8자리로 적어 주세요.')
  if (!unknown && timeDigits.length !== 4) throw new ReadingRequestError('시간을 숫자 4자리로 적거나, 모른다고 표시해 주세요.')
  const birthplace: PersonInput['birthplace'] = { name: place }
  if (lonRaw) {
    const longitude = Number(lonRaw)
    if (!Number.isFinite(longitude)) throw new ReadingRequestError('경도는 숫자여야 해요.')
    birthplace.longitude = longitude
  }
  return {
    calendar,
    isLeapMonth: calendar === 'lunar' && leap,
    date: `${dateDigits.slice(0, 4)}-${dateDigits.slice(4, 6)}-${dateDigits.slice(6, 8)}`,
    time: unknown ? null : `${timeDigits.slice(0, 2)}:${timeDigits.slice(2, 4)}`,
    birthplace,
  }
}

export function readPerson(form: HTMLFormElement, prefix = ''): PersonInput {
  const fields = new FormData(form)
  return {
    ...readBirth(form, prefix),
    nickname: String(fields.get(prefix + 'nickname') ?? '').trim() || '손님',
    gender: fields.get(prefix + 'gender') === 'male' ? 'male' : 'female',
  }
}
