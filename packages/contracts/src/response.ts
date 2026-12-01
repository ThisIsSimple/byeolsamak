import { z } from 'zod'

/**
 * 응답 계약. 화면이 읽는 필드만 적는다.
 * 차트는 서버가 더 많은 필드(대운, 세운, 월운 등)를 싣는다. 여기 없는 필드는 응답에 그대로 있고, 이 스키마로 parse하면 빠진다.
 * 풀이의 주제별 길이·개수 제한은 apps/api/src/reading/schema.ts가 검사한다.
 */
export const pillarSchema = z.object({ hanja: z.string(), ko: z.string() })

export const chartViewSchema = z.object({
  nickname: z.string(),
  elements: z.record(z.number()),
  pillars: z.object({
    year: pillarSchema,
    month: pillarSchema,
    day: pillarSchema,
    hour: pillarSchema.nullable(),
  }),
  /** 이 사람에게만 해당하는 계산 전제(시간 모름, 진태양시로 날짜가 넘어감, 절입 경계 등). 화면에 그대로 보여 줄 수 있다. */
  caveats: z.array(z.string()).optional(),
  /** 절입 경계라 단정할 수 없는 값. 비어 있으면 없다. */
  uncertain: z.array(z.enum(['year', 'month', 'daeun'])).optional(),
})
  

export const readingViewSchema = z.object({
  intro: z.string(),
  summary: z.string(),
  sections: z.array(z.object({ id: z.string(), title: z.string(), body: z.string() })),
  scores: z.array(
    z.object({ key: z.string(), label: z.string(), score: z.number(), note: z.string().optional() }),
  ),
  lucky: z.object({ color: z.string(), direction: z.string(), number: z.number(), item: z.string() }),
  months: z
    .array(z.object({ month: z.number(), keyword: z.string(), body: z.string(), score: z.number() }))
    .optional(),
  outro: z.string(),
  factLine: z.string(),
})

export const usageSchema = z.object({
  inputTokens: z.number(),
  /** 응답 본문 토큰. 생각 토큰은 thoughtsTokens에 따로 있다. */
  outputTokens: z.number(),
  thoughtsTokens: z.number().optional(),
  estimatedTokens: z.boolean(),
  estimatedKrw: z.number(),
  latencyMs: z.number(),
})
  

export const readingResponseSchema = z.object({
  theme: z.string(),
  title: z.string(),
  preview: z.boolean(),
  cache: z.enum(['hit', 'miss']),
  attempts: z.number(),
  provider: z.string(),
  model: z.string(),
  /** mock 제공자의 예시 풀이면 true. 화면은 예시라고 표시한다. */
  sample: z.boolean(),
  charts: z.array(chartViewSchema).min(1).max(2),
  reading: readingViewSchema,
  usage: usageSchema,
})

export const errorResponseSchema = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
})

export const healthResponseSchema = z.object({
  ok: z.literal(true),
  service: z.string(),
  provider: z.string(),
  model: z.string(),
  sample: z.boolean(),
})

export const themesResponseSchema = z.object({
  themes: z.array(z.object({ id: z.string(), title: z.string(), priceWon: z.number(), months: z.boolean() })),
  compatibility: z.object({ path: z.string(), title: z.string(), priceWon: z.number() }),
  preview: z.object({ priceWon: z.number() }),
})

export type Pillar = z.infer<typeof pillarSchema>
export type ChartView = z.infer<typeof chartViewSchema>
export type ReadingView = z.infer<typeof readingViewSchema>
export type ReadingResponse = z.infer<typeof readingResponseSchema>
export type ErrorResponse = z.infer<typeof errorResponseSchema>
export type HealthResponse = z.infer<typeof healthResponseSchema>
export type ThemesResponse = z.infer<typeof themesResponseSchema>
