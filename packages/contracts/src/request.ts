import { z } from 'zod'

const plainText = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[^<>\r\n]+$/, '꺽쇠와 줄바꿈은 넣을 수 없습니다.')

export const personSchema = z.object({
  nickname: plainText(20),
  gender: z.enum(['male', 'female']),
  calendar: z.enum(['solar', 'lunar']),
  isLeapMonth: z.boolean().optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '날짜는 YYYY-MM-DD'),
  time: z.string().regex(/^\d{2}:\d{2}$/, '시간은 HH:mm').nullable(),
  /** 선택. 없으면 진태양시 보정을 하지 않는다(동경 135도 평균시. 과거 표준시·서머타임은 반영한다). */
  birthplace: z
    .object({
      name: plainText(40),
      longitude: z.number().gte(-180).lte(180).optional(),
    })
    .optional(),
})

export const optionsSchema = z
  .object({
    trueSolarTime: z.boolean().optional(),
    dayBoundary: z.enum(['midnight', 'jasi', 'splitJasi']).optional(),
  })
  .optional()

/**
 * intro·outro의 목소리를 고르는 페르소나 id. 없으면 기본(yeoul)이다. 쓸 수 있는 id는 `GET /v1/personas`가 알려 준다.
 * 모르는 id와 허용되지 않은 id는 400 `unknown_persona`다(서버가 판단한다. 여기서는 문자열인지만 본다).
 */
const personaField = z.string().optional()

export const readingBodySchema = z.object({
  person: personSchema,
  preview: z.boolean().optional(),
  options: optionsSchema,
  persona: personaField,
})

/**
 * 궁합의 두 사람이 어떤 사이인지. 손님이 고른 값이고 선택이다. 없으면 어느 사이인지 단정하지 않고 읽는다.
 * lover는 연인·부부, family는 부모·자녀·형제자매 같은 가족, coworker는 함께 일하는 사이다.
 */
export const PAIR_RELATIONSHIPS = ['lover', 'friend', 'family', 'coworker'] as const
export type PairRelationship = (typeof PAIR_RELATIONSHIPS)[number]

export const compatibilityBodySchema = z.object({
  personA: personSchema,
  personB: personSchema,
  relationship: z.enum(PAIR_RELATIONSHIPS).optional(),
  preview: z.boolean().optional(),
  options: optionsSchema,
  persona: personaField,
})

/** 시진(時辰)의 지지. 일일 풀이에서 태어난 시각 대신 보낼 수 있다. */
export const HOUR_BRANCHES = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'] as const

/**
 * 일일 풀이(`POST /v1/readings/daily`)의 사람. 이 경로에서만 `nickname`, `gender`가 선택이다(`birthplace`는 모든 경로에서 선택).
 * - `gender`: 받아도 대운을 계산하지 않는다(일일 풀이에는 대운이 없다).
 * - `birthplace`가 없으면 진태양시 보정을 하지 않는다.
 * - `hourBranch`: 시진, 또는 모르면 null. `time` 대신 보낸다. 칸이 있으면(null 포함) `time`보다 먼저다.
 *   시진으로 받으면 일주는 입력한 날짜 그대로이고 진태양시 보정이 없다.
 * - `time`도 `hourBranch`도 없으면 태어난 시각을 모르는 것으로 본다(`time: null`과 같다).
 */
export const dailyPersonSchema = z.object({
  nickname: plainText(20).optional(),
  gender: z.enum(['male', 'female']).optional(),
  calendar: z.enum(['solar', 'lunar']),
  isLeapMonth: z.boolean().optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '날짜는 YYYY-MM-DD'),
  time: z.string().regex(/^\d{2}:\d{2}$/, '시간은 HH:mm').nullable().optional(),
  hourBranch: z.enum(HOUR_BRANCHES).nullable().optional(),
  birthplace: z
    .object({
      name: plainText(40),
      longitude: z.number().gte(-180).lte(180).optional(),
    })
    .optional(),
})

/** `on`: 풀이할 날(한국 날짜). 모양만 여기서 본다. 없는 날짜와 범위 밖은 서버가 400 `invalid_chart`로 답한다. */
export const dailyBodySchema = z.object({
  on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '날짜는 YYYY-MM-DD'),
  person: dailyPersonSchema,
  preview: z.boolean().optional(),
  options: optionsSchema,
  persona: personaField,
})

export type DailyPersonInput = z.infer<typeof dailyPersonSchema>
export type DailyBody = z.infer<typeof dailyBodySchema>
export type PersonInput =z.infer<typeof personSchema>
export type ReadingOptions = z.infer<typeof optionsSchema>
export type ReadingBody = z.infer<typeof readingBodySchema>
export type CompatibilityBody = z.infer<typeof compatibilityBodySchema>

/**
 * 오늘의 운세 점수(`POST /v1/readings/today-score`). 사람은 일일 풀이와 같은 모양이다(성별·출생지·닉네임은 선택, 시진을 받는다).
 * 성별이 있으면 연애운이 이성의 자리(남성 재성, 여성 관성)만 본다. 없으면 둘 다 본다.
 * preview가 true면 점수·시간대·흐름·행운 항목만 돌려주고 문장(reading)은 없다(모델을 부르지 않는다).
 */
export const todayScoreBodySchema = z.object({
  on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '날짜는 YYYY-MM-DD'),
  person: dailyPersonSchema,
  preview: z.boolean().optional(),
  options: optionsSchema,
})

/**
 * 만세력(`POST /v1/manse`). 계산만 한다(모델 없음). 닉네임과 출생지는 선택이다. 대운 방향 때문에 성별은 필수다.
 * `on`은 세운 10년과 월운 12달의 기준 날짜다. 없으면 서버의 오늘(한국 날짜)이다.
 */
export const manseBodySchema = z.object({
  person: personSchema.partial({ nickname: true }),
  on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '날짜는 YYYY-MM-DD').optional(),
  options: optionsSchema,
})

export type TodayScoreBody = z.infer<typeof todayScoreBodySchema>
export type ManseBody = z.infer<typeof manseBodySchema>
