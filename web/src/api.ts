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

export function readPerson(form: HTMLFormElement, prefix = ''): PersonInput {
  const field = (name: string) => form.elements.namedItem(prefix + name) as HTMLInputElement | HTMLSelectElement | null
  const nickname = field('nickname')?.value.trim() ?? ''
  const gender = field('gender')?.value === 'male' ? 'male' : 'female'
  const calendar = field('calendar')?.value === 'lunar' ? 'lunar' : 'solar'
  const leap = (form.elements.namedItem(prefix + 'leap') as HTMLInputElement | null)?.checked === true
  const date = field('date')?.value ?? ''
  const unknown = (form.elements.namedItem(prefix + 'unknown') as HTMLInputElement | null)?.checked === true
  const timeValue = field('time')?.value ?? ''
  const place = field('place')?.value.trim() ?? ''
  const lonRaw = field('longitude')?.value.trim() ?? ''
  if (!nickname || !date || !place) throw new Error('이름, 날짜, 출생지를 입력해 주세요.')
  if (!unknown && !timeValue) throw new Error('시간을 입력하거나, 시간을 모른다고 표시해 주세요.')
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
    date,
    time: unknown ? null : timeValue,
    birthplace,
  }
}

export function renderReading(target: HTMLElement, payload: ReadingResponse): void {
  const people = payload.charts
    .map((chart) => {
      const hour = chart.pillars.hour ? chart.pillars.hour.hanja : '시주 없음'
      const elements = ['목', '화', '토', '금', '수']
        .map((name) => `${name} ${chart.elements[name] ?? 0}`)
        .join(' ')
      return `<p class="pillars">${chart.nickname} ${chart.pillars.year.hanja} ${chart.pillars.month.hanja} ${chart.pillars.day.hanja} ${hour}</p><p class="note">오행 ${elements}</p>`
    })
    .join('')
  const sections = payload.reading.sections
    .map((section) => `<h2>${escapeHtml(section.title)}</h2><p>${escapeHtml(section.body)}</p>`)
    .join('')
  const scores = payload.reading.scores
    .map((score) => `<div class="score"><span>${escapeHtml(score.label)}</span><span>${score.score}</span></div>`)
    .join('')
  const sample = payload.sample
    ? '<p class="sample">예시 풀이예요. Gemini 키가 없어 고정된 문장으로 보여 드려요.</p>'
    : ''
  target.innerHTML = `
    ${sample}
    <h1>${escapeHtml(payload.title)} 미리보기</h1>
    ${people}
    <p>${escapeHtml(payload.reading.intro)}</p>
    <p>${escapeHtml(payload.reading.summary)}</p>
    ${sections}
    ${scores}
    <p class="note">행운의 색 ${escapeHtml(payload.reading.lucky.color)} · ${escapeHtml(payload.reading.lucky.direction)} · 숫자 ${payload.reading.lucky.number} · ${escapeHtml(payload.reading.lucky.item)}</p>
    <p>${escapeHtml(payload.reading.outro)}</p>
    <button class="cta" type="button" disabled>대추야자 1알로 전체 보기</button>
    <p class="note">결제는 아직 열리지 않았어요. 전체 풀이는 대추야자 1알, 990원이에요.</p>
  `
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

export function wireCalendar(form: HTMLFormElement, prefix = ''): void {
  const calendar = form.elements.namedItem(prefix + 'calendar') as HTMLSelectElement | null
  const leap = form.querySelector<HTMLElement>(`[data-leap="${prefix}"]`)
  const unknown = form.elements.namedItem(prefix + 'unknown') as HTMLInputElement | null
  const time = form.elements.namedItem(prefix + 'time') as HTMLInputElement | null
  const sync = () => {
    if (leap) leap.hidden = calendar?.value !== 'lunar'
    if (time && unknown) time.disabled = unknown.checked
  }
  calendar?.addEventListener('change', sync)
  unknown?.addEventListener('change', sync)
  sync()
}
