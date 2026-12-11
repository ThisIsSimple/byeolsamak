/**
 * 도감 예시의 입력. 실측(record.ts)과 빌드(generate.ts)가 같은 함수로 요청을 만든다.
 * 둘이 같은 입력을 만들어야 실측 응답을 빌드에서 그대로 붙일 수 있다.
 *
 * 손님은 fixtures/personas.json의 가상 페르소나다. record.ts가 어른 페르소나 하나(궁합은 둘)를 무작위로 골라
 * recorded/subject.json에 적는다. 그 파일이 없으면 예전 기본 손님(별이)을 쓴다.
 */
import { existsSync, readFileSync } from 'node:fs'
import { PERSONAS, PERSONA_IDS } from '../api/src/reading/personas.js'
import type { PersonaId } from '../api/src/reading/personas.js'
import type { ReadingId } from '../api/src/reading/themes.js'

export const RECORDED = new URL('./recorded/', import.meta.url)
/** 일진·오늘의 운세·만세력 세운의 기준 날짜. 실측한 날과 같다. */
export const EXAMPLE_ON = '2026-12-04'

export interface SubjectPerson {
  nickname: string
  gender: 'male' | 'female'
  calendar: 'solar' | 'lunar'
  isLeapMonth: boolean
  date: string
  time: string | null
  birthplace: { name: string; longitude: number }
}
export interface Subject {
  pickedAt: string
  /** 고른 페르소나(fixtures/personas.json의 id와 제목). */
  fixtures: { main: { id: string; title: string }; partner: { id: string; title: string } }
  person: SubjectPerson
  partner: SubjectPerson
}

const FALLBACK: Subject = {
  pickedAt: '',
  fixtures: { main: { id: '-', title: '기본 예시 손님' }, partner: { id: '-', title: '기본 예시 상대' } },
  person: { nickname: '별이', gender: 'female', calendar: 'solar', isLeapMonth: false, date: '1994-08-17', time: '09:30', birthplace: { name: '서울', longitude: 126.978 } },
  partner: { nickname: '달이', gender: 'male', calendar: 'solar', isLeapMonth: false, date: '1993-03-12', time: null, birthplace: { name: '서울', longitude: 126.978 } },
}

export function loadSubject(): Subject {
  const file = new URL('subject.json', RECORDED)
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Subject) : FALLBACK
}

export const covers: Record<ReadingId, [topic: string, subtitle: string, image: string]> = {
  'today-fortune': ['하루', '내 일정에 맞춰 읽는 오늘의 기운', 'expr-guide'],
  'new-year-2027': ['한 해', '다가올 열두 달, 기회와 쉬어갈 때', 'sticker-newyear-star'],
  natal: ['타고난 결', '네 기둥에 담긴 기질과 재능', 'sticker-natal-dune'],
  'love-2027': ['인연', '마음이 움직이는 시기와 인연의 흐름', 'sticker-love-heart'],
  'money-work-2027': ['한 해', '돈을 모으는 방식과 일에서 맡을 자리', 'expr-thanks-dates'],
  'christmas-love': ['인연', '크리스마스 이틀의 마음 날씨', 'sticker-eve-moon'],
  'santa-gift': ['연말', '올해의 착한 일을 확인하고 받는 선물', 'expr-thanks-dates'],
  compatibility: ['두 사람', '두 명의 사주를 나란히 놓고 읽는 관계', 'expr-greeting'],
  daily: ['외부 연동', '일진으로 읽는 짧은 한 줄과 본문', 'expr-thinking'],
}
export const READING_IDS = Object.keys(covers) as ReadingId[]

/** 도감에서 공개를 승인한 파트너 캐릭터만 예시에 포함한다. 운영 API의 사용 권한은 등록부가 결정한다. */
export const CHARACTER_IDS: PersonaId[] = PERSONA_IDS.filter((id) => PERSONAS[id].visibility === 'public' || id === 'sarak')

/** 생년월일만 받는 경로(일일 풀이, 오늘의 운세, 오늘의 운세 점수)의 손님. */
function dayPerson(person: SubjectPerson) {
  return { date: person.date, calendar: person.calendar, ...(person.isLeapMonth ? { isLeapMonth: true } : {}) }
}

export function inputFor(theme: ReadingId, persona: PersonaId, preview: boolean, subject: Subject) {
  const mode = { persona, preview }
  if (theme === 'today-fortune' || theme === 'daily') {
    return { ...mode, on: EXAMPLE_ON, person: dayPerson(subject.person), ...(theme === 'today-fortune' ? { schedule: 'rest' } : {}) }
  }
  if (theme === 'compatibility') return { ...mode, personA: subject.person, personB: subject.partner }
  return { ...mode, person: subject.person }
}

/** 오늘의 운세 점수(점신식). 캐릭터가 없다. */
export function todayScoreInput(preview: boolean, subject: Subject) {
  return { on: EXAMPLE_ON, preview, person: dayPerson(subject.person) }
}

/** 만세력. 모델을 부르지 않는다. */
export function manseInput(subject: Subject) {
  return { on: EXAMPLE_ON, person: subject.person }
}

/** 실측 파일 하나. 응답은 Reading API가 돌려준 그대로다. */
export interface Recording {
  recordedAt: string
  /** 그때의 버전. 지금 코드와 다르면 빌드가 경고한다. */
  versions: Record<string, string>
  path: string
  input: unknown
  status: number
  /** 요청부터 응답까지 잰 시간(ms). 응답의 usage.latencyMs는 모델 호출만 잰 값이다. */
  wallMs: number
  response: unknown
}
