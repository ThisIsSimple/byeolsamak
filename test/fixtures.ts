import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { BirthRequest, CalcOptions } from '../src/calc/chart.js'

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
  const file = JSON.parse(readFileSync(resolve('fixtures/personas.json'), 'utf8')) as { personas: Persona[] }
  return file.personas
}

export function loadGolden(): {
  tst: Record<string, GoldenCase>
  variants: Array<{ id: string; trueSolarTime: boolean; dayBoundary: CalcOptions['dayBoundary']; expect: GoldenCase }>
} {
  return JSON.parse(readFileSync(resolve('fixtures/golden.json'), 'utf8'))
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
