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
  /** 적용한 페르소나 id. 요청에 persona를 적었을 때만 싣는다. 없으면 기본 페르소나(yeoul)로 쓴 풀이다. */
  persona: z.string().optional(),
  /** none: 캐시를 쓰지 않는 응답(스테이징 샌드박스). */
  cache: z.enum(['hit', 'miss', 'none']),
  attempts: z.number(),
  provider: z.string(),
  model: z.string(),
  /** mock 제공자의 예시 풀이면 true. 화면은 예시라고 표시한다. */
  sample: z.boolean(),
  /** 스테이징 샌드박스만 싣는다. 프로덕션 응답에는 없다. */
  environment: z.enum(['production', 'sandbox']).optional(),
  sandboxTemplateVersion: z.string().optional(),
  /** 샌드박스 풀이를 정한 시드(sha256 16진수). 같은 입력이면 같다. */
  seed: z.string().optional(),
  charts: z.array(chartViewSchema).min(1).max(2),
  reading: readingViewSchema,
  usage: usageSchema,
})

/** 일일 풀이의 차트. 원국과 전제만 있다. 대운, `fortune2027`, `tenGods2027`은 없다. `nickname`은 요청에 있었을 때만 있다. */
export const dailyChartViewSchema = chartViewSchema.extend({
  nickname: z.string().optional(),
  uncertain: z.array(z.enum(['year', 'month'])).optional(),
})

const ganjiPartSchema = z.object({ hanja: z.string(), ko: z.string().optional(), element: z.enum(['목', '화', '토', '금', '수']) })

/** 그날(`on`)의 일진과 오행. 서버가 계산한다. `element`는 일진 천간의 오행이다. */
export const todaySchema = z.object({
  pillar: pillarSchema.extend({ stem: ganjiPartSchema, branch: ganjiPartSchema }),
  element: z.enum(['목', '화', '토', '금', '수']),
})

/** 일일 풀이의 문장. `line`은 60자 이내, `body`는 200자 이내다. 서버가 길이를 검사하고, 넘는 문장은 자르지 않고 내보내지 않는다(502). */
export const dailyReadingViewSchema = z.object({
  line: z.string().min(1).max(60),
  body: z.string().min(1).max(200).optional(),
  factLine: z.string(),
})

/** `POST /v1/readings/daily`. 주제 풀이의 `summary`·`sections`·`scores`·`lucky`·`months`는 없다. */
export const dailyReadingResponseSchema = z.object({
  theme: z.literal('daily'),
  title: z.string(),
  /** 풀이한 날(한국 날짜, YYYY-MM-DD). 요청의 `on` 그대로다. */
  on: z.string(),
  preview: z.boolean(),
  persona: z.string().optional(),
  cache: z.enum(['hit', 'miss', 'none']),
  attempts: z.number(),
  provider: z.string(),
  model: z.string(),
  sample: z.boolean(),
  environment: z.enum(['production', 'sandbox']).optional(),
  sandboxTemplateVersion: z.string().optional(),
  seed: z.string().optional(),
  charts: z.array(dailyChartViewSchema).length(1),
  today: todaySchema,
  reading: dailyReadingViewSchema,
  usage: usageSchema,
})

export const errorResponseSchema =z.object({
  error: z.object({ code: z.string(), message: z.string() }),
})

export const healthResponseSchema = z.object({
  ok: z.literal(true),
  service: z.string(),
  provider: z.string(),
  model: z.string(),
  sample: z.boolean(),
  environment: z.enum(['production', 'sandbox']).optional(),
  sandboxTemplateVersion: z.string().optional(),
  /** 스테이징(샌드박스)만 싣는다. 프로덕션에는 아직 인증이 없다. */
  auth: z.object({ tokenEndpoint: z.string() }).optional(),
})

export const themesResponseSchema = z.object({
  themes: z.array(z.object({ id: z.string(), title: z.string(), priceWon: z.number(), months: z.boolean() })),
  compatibility: z.object({ path: z.string(), title: z.string(), priceWon: z.number() }),
  preview: z.object({ priceWon: z.number() }),
})

/** `GET /v1/personas`. 부른 클라이언트가 쓸 수 있는 페르소나만 온다. 프롬프트 문장은 없다. */
export const personasResponseSchema = z.object({
  personas: z.array(z.object({ id: z.string(), displayName: z.string(), description: z.string(), default: z.boolean() })),
})

export type PersonasResponse = z.infer<typeof personasResponseSchema>
export type Pillar =z.infer<typeof pillarSchema>
export type ChartView = z.infer<typeof chartViewSchema>
export type ReadingView = z.infer<typeof readingViewSchema>
export type ReadingResponse = z.infer<typeof readingResponseSchema>
export type DailyChartView = z.infer<typeof dailyChartViewSchema>
export type Today = z.infer<typeof todaySchema>
export type DailyReadingView = z.infer<typeof dailyReadingViewSchema>
export type DailyReadingResponse = z.infer<typeof dailyReadingResponseSchema>
export type ErrorResponse =z.infer<typeof errorResponseSchema>
export type HealthResponse = z.infer<typeof healthResponseSchema>
export type ThemesResponse = z.infer<typeof themesResponseSchema>
