import { z } from 'zod'

/**
 * 응답 계약. 응답에는 여기 적힌 필드만 있다.
 * 받은 개인 정보(닉네임, 성별, 생년월일, 시간, 출생지)와 거기서 나온 날짜·시각·나이는 돌려주지 않는다.
 * 요청을 가리킬 때는 requestId를 쓴다. 닉네임은 풀이 문장(reading) 안에서 손님을 부르는 말로만 나온다.
 * 풀이의 주제별 길이·개수 제한은 apps/api/src/reading/schema.ts가 검사한다.
 */
export const pillarSchema = z.object({ hanja: z.string(), ko: z.string() })

/** 계산 결과만 담는다. 요청의 사람 순서와 같다(person, 또는 personA·personB). */
export const chartViewSchema = z.object({
  elements: z.record(z.number()),
  pillars: z.object({
    year: pillarSchema,
    month: pillarSchema,
    day: pillarSchema,
    hour: pillarSchema.nullable(),
  }),
  /** 이 사람에게만 해당하는 계산 전제(시간 모름, 진태양시로 날짜가 넘어감, 절입 경계 등). 화면에 그대로 보여 줄 수 있다. 날짜와 시각은 적혀 있지 않다. */
  caveats: z.array(z.string()).optional(),
  /** 절입 경계라 단정할 수 없는 값. 비어 있으면 없다. */
  uncertain: z.array(z.enum(['year', 'month', 'daeun'])).optional(),
})
  

/**
 * 긴 본편(outline이 있는 주제의 본편)에서만 오는 칸: keywords, sections[].basis, lucky.note.
 * 긴 본편의 sections는 서버가 정한 id와 제목을 쓴다(natal, 영역 칸들, timing). months의 body는 3~4문장이다.
 */
export const readingViewSchema = z.object({
  intro: z.string(),
  /** 한 해의 열쇠말 세 개. */
  keywords: z.array(z.string()).optional(),
  summary: z.string(),
  sections: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      /** 이 칸이 기대는 계산값을 적은 한 줄. 본문과 따로 보여 준다. */
      basis: z.string().optional(),
      body: z.string(),
    }),
  ),
  scores: z.array(
    z.object({ key: z.string(), label: z.string(), score: z.number(), note: z.string().optional() }),
  ),
  lucky: z.object({
    color: z.string(),
    direction: z.string(),
    number: z.number(),
    item: z.string(),
    /** 왜 그 색과 방향인지. */
    note: z.string().optional(),
  }),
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
  /** 이 요청의 ID. 응답 헤더 x-request-id와 같다. 서버 로그에는 이 값만 남는다. 문의할 때 이 값을 쓴다. */
  requestId: z.string(),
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
  /** 긴 본편이 있는 주제면 그 본편의 차례(칸 제목)와 글자 수 어림. 미리보기에도 온다: 무엇이 잠겨 있는지 보여 줄 때 쓴다. */
  outline: z.object({ sections: z.array(z.string()), approxChars: z.number() }).optional(),
  reading: readingViewSchema,
  usage: usageSchema,
})

export const errorResponseSchema = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
  requestId: z.string(),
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
