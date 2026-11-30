export interface PersonInput {
  nickname: string
  gender: 'male' | 'female'
  calendar: 'solar' | 'lunar'
  isLeapMonth?: boolean
  date: string
  time: string | null
  birthplace: { name: string; longitude?: number }
}

export interface Pillar {
  hanja: string
  ko: string
}

export interface ChartView {
  nickname: string
  elements: Record<string, number>
  pillars: {
    year: Pillar
    month: Pillar
    day: Pillar
    hour: Pillar | null
  }
}

export interface ReadingView {
  intro: string
  summary: string
  sections: Array<{ id: string; title: string; body: string }>
  scores: Array<{ key: string; label: string; score: number }>
  lucky: { color: string; direction: string; number: number; item: string }
  months?: Array<{ month: number; keyword: string; body: string; score: number }>
  outro: string
  factLine: string
}

export interface ReadingResponse {
  title: string
  sample: boolean
  preview: boolean
  charts: ChartView[]
  reading: ReadingView
}

export async function postReading(path: string, body: unknown): Promise<ReadingResponse> {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const payload = (await response.json().catch(() => null)) as
    | ReadingResponse
    | { error?: { message?: string } }
    | null
  if (!response.ok) {
    const message = payload && 'error' in payload ? payload.error?.message : undefined
    throw new Error(message || '풀이를 받지 못했어요.')
  }
  return payload as ReadingResponse
}

/** 폼 값을 API 입력으로 바꾼다. 이름이 비면 "손님", 출생지가 비면 "서울". 날짜 8자리 → YYYY-MM-DD, 시간 4자리 → HH:MM. */
export function readPerson(form: HTMLFormElement, prefix = ''): PersonInput {
  const field = (name: string) => form.elements.namedItem(prefix + name) as HTMLInputElement | HTMLSelectElement | null
  const nickname = field('nickname')?.value.trim() || '손님'
  const gender = field('gender')?.value === 'male' ? 'male' : 'female'
  const calendar = field('calendar')?.value === 'lunar' ? 'lunar' : 'solar'
  const leap = (form.elements.namedItem(prefix + 'leap') as HTMLInputElement | null)?.checked === true
  const dateDigits = (field('date')?.value ?? '').replace(/\D/g, '')
  const unknown = (form.elements.namedItem(prefix + 'unknown') as HTMLInputElement | null)?.checked === true
  const timeDigits = (field('time')?.value ?? '').replace(/\D/g, '')
  const place = field('place')?.value.trim() || '서울'
  const lonRaw = field('longitude')?.value.trim() ?? ''
  if (dateDigits.length !== 8) throw new Error('생년월일을 숫자 8자리로 적어 주세요.')
  if (!unknown && timeDigits.length !== 4) throw new Error('시간을 숫자 4자리로 적거나, 모른다고 표시해 주세요.')
  const birthplace: PersonInput['birthplace'] = { name: place }
  if (lonRaw) {
    const longitude = Number(lonRaw)
    if (!Number.isFinite(longitude)) throw new Error('경도는 숫자여야 해요.')
    birthplace.longitude = longitude
  }
  return {
    nickname,
    gender,
    calendar,
    isLeapMonth: calendar === 'lunar' && leap,
    date: `${dateDigits.slice(0, 4)}-${dateDigits.slice(4, 6)}-${dateDigits.slice(6, 8)}`,
    time: unknown ? null : `${timeDigits.slice(0, 2)}:${timeDigits.slice(2, 4)}`,
    birthplace,
  }
}
