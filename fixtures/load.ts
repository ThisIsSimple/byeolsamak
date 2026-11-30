import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { BirthRequest, CalcOptions } from '@byeolsamak/saju-engine'

/** 작업 디렉터리와 무관하게 이 폴더의 JSON을 읽는다. 워크스페이스마다 cwd가 다르다. */
const here = (name: string) => fileURLToPath(new URL(name, import.meta.url))

export interface Persona {
  id: string
  title: string
  input: {
    calendar: 'solar' | 'lunar'
    isLeapMonth: boolean
    gender: 'M' | 'F'
    date: string
    time: string | null
    place: { name: string; lon: number }
  }
}

export interface GoldenCase {
  pillars: { year: string; month: string; day: string; hour: string | null }
  daeun: { direction: 'forward' | 'backward'; startAge: number }
  solarDate: string
}

export function loadPersonas(): Persona[] {
  const file = JSON.parse(readFileSync(here('./personas.json'), 'utf8')) as { personas: Persona[] }
  return file.personas
}

export function loadGolden(): {
  tst: Record<string, GoldenCase>
  variants: Array<{ id: string; trueSolarTime: boolean; dayBoundary: CalcOptions['dayBoundary']; expect: GoldenCase }>
} {
  return JSON.parse(readFileSync(here('./golden.json'), 'utf8'))
}

export function toRequest(persona: Persona): BirthRequest {
  return {
    nickname: persona.id,
    gender: persona.input.gender === 'M' ? 'male' : 'female',
    calendar: persona.input.calendar,
    isLeapMonth: persona.input.isLeapMonth,
    date: persona.input.date,
    time: persona.input.time,
    birthplace: { name: persona.input.place.name, longitude: persona.input.place.lon },
  }
}
