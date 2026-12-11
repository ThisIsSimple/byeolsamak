import type { PersonInput, ReadingOptions } from '@byeolsamak/contracts'
import type { DailyBirthRequest } from '@byeolsamak/saju-engine'
import { sha256Hex, stableStringify } from '../cache/key.js'
import { configuredSections, type ThemeId } from '../reading/themes.js'
import { CALC_VERSION, ENGINE } from '../version.js'

/** 샌드박스 문장 틀의 버전. 문장 묶음이나 고르는 방식을 바꾸면 올린다. 시드와 골든 값이 함께 바뀐다. */
export const SANDBOX_TEMPLATE_VERSION = 'sandbox-1'

/**
 * 궁합 응답에 pair(두 사람 사이)를 실은 뒤의 모양. 궁합 시드에만 넣는다: 같은 시드면 같은 바이트(ETag)여야 해서,
 * pair가 없던 응답의 ETag로 304를 받지 않게 한다. 다섯 주제의 시드는 그대로다.
 */
export const SANDBOX_PAIR_SHAPE = 'pair-1'

export interface SeedMaterial {
  theme: ThemeId | 'compatibility'
  preview: boolean
  /** 한 사람이면 1명, 궁합이면 personA, personB 순서. */
  persons: PersonInput[]
  options: ReadingOptions
  /** 기본 페르소나가 아닐 때만 넣는다. 없으면 시드는 persona를 받기 전과 같다. */
  persona?: string
}

/**
 * 시드에 들어가는 입력. 닉네임은 뺀다(표시용이라 풀이를 바꾸지 않는다).
 * 빠진 값은 null/false로 채워서 `options: {}`와 options 없음이 같은 시드가 되게 한다.
 */
export function normalizeInput(material: Pick<SeedMaterial, 'persons' | 'options'>) {
  return {
    persons: material.persons.map((person) => ({
      gender: person.gender,
      calendar: person.calendar,
      isLeapMonth: person.isLeapMonth === true,
      date: person.date.trim(),
      time: person.time === null ? null : person.time.trim(),
      birthplace: person.birthplace
        ? { name: person.birthplace.name.trim(), longitude: person.birthplace.longitude ?? null }
        : null,
    })),
    options: {
      trueSolarTime: material.options?.trueSolarTime ?? null,
      dayBoundary: material.options?.dayBoundary ?? null,
    },
  }
}

/** 같은 입력이면 언제 어디서 불러도 같은 64자 16진수. */
export function sandboxSeed(material: SeedMaterial): Promise<string> {
  const sections = configuredSections(material.theme, material.preview)
  return sha256Hex(
    stableStringify({
      engine: ENGINE,
      calcVersion: CALC_VERSION,
      sandboxTemplateVersion: SANDBOX_TEMPLATE_VERSION,
      theme: material.theme,
      ...(material.theme === 'compatibility' ? { pairShape: SANDBOX_PAIR_SHAPE } : {}),
      ...(sections ? { sections } : {}),
      preview: material.preview,
      normalizedInput: normalizeInput(material),
      ...(material.persona === undefined ? {} : { persona: material.persona }),
    }),
  )
}

/**
 * 일일 풀이 문장 틀(reading/daily-sample.ts)의 버전. 그 문장이나 고르는 방식을 바꾸면 이 값만 올린다.
 * SANDBOX_TEMPLATE_VERSION은 그대로 두어 주제 풀이의 시드와 골든이 바뀌지 않게 한다.
 */
export const DAILY_SANDBOX_TEMPLATE_VERSION = 'daily-sandbox-1'

export interface DailySeedMaterial {
  on: string
  preview: boolean
  /** dailyBirthRequest()를 거친 사람. hourBranch가 있으면 time은 null이다. */
  person: DailyBirthRequest
  options: ReadingOptions
  /** 기본 페르소나가 아닐 때만 넣는다. */
  persona?: string
  /** 오늘의 운세 점수면 'today-score'. 없으면 일일 풀이('daily')이고 시드는 이 칸이 생기기 전과 같다. */
  theme?: 'daily' | 'today-score'
}

/** 일일 풀이의 시드. 주제 풀이와 같이 닉네임은 뺀다. 빠진 값은 null로 채운다. */
export function dailySandboxSeed(material: DailySeedMaterial): Promise<string> {
  const { person } = material
  return sha256Hex(
    stableStringify({
      engine: ENGINE,
      calcVersion: CALC_VERSION,
      sandboxTemplateVersion: SANDBOX_TEMPLATE_VERSION,
      dailyTemplateVersion: DAILY_SANDBOX_TEMPLATE_VERSION,
      theme: material.theme ?? 'daily',
      on: material.on,
      preview: material.preview,
      normalizedInput: {
        person: {
          gender: person.gender ?? null,
          calendar: person.calendar,
          isLeapMonth: person.isLeapMonth === true,
          date: person.date.trim(),
          time: person.time === null ? null : person.time.trim(),
          hourBranch: person.hourBranch ?? null,
          birthplace: person.birthplace ? { name: person.birthplace.name.trim(), longitude: person.birthplace.longitude ?? null } : null,
        },
        options: {
          trueSolarTime: material.options?.trueSolarTime ?? null,
          dayBoundary: material.options?.dayBoundary ?? null,
        },
      },
      ...(material.persona === undefined ? {} : { persona: material.persona }),
    }),
  )
}

/** 시드와 칸 이름으로 0 이상의 정수를 만든다(FNV-1a). 같은 시드의 칸마다 다른 문장이 뽑히게 한다. */
export function seedNumber(seed: string, slot: string): number {
  let hash = 0x811c9dc5
  const text = `${seed}|${slot}`
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

export function pick<T>(pool: readonly T[], seed: string, slot: string): T {
  return pool[seedNumber(seed, slot) % pool.length]
}
