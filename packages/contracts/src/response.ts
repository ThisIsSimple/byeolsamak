import { z } from 'zod'

/**
 * 응답 계약. 응답에는 여기 적힌 필드만 있다.
 * 받은 개인 정보(닉네임, 성별, 생년월일, 시간, 출생지)와 거기서 나온 날짜·시각·나이는 돌려주지 않는다.
 * 요청을 가리킬 때는 requestId를 쓴다. 닉네임은 풀이 문장(reading) 안에서 손님을 부르는 말로만 나온다.
 * 풀이의 주제별 길이·개수 제한은 apps/api/src/reading/schema.ts가 검사한다.
 */
export const pillarSchema = z.object({ hanja: z.string(), ko: z.string() })

const elementSchema = z.enum(['목', '화', '토', '금', '수'])
const charSchema = z.object({ hanja: z.string(), ko: z.string(), element: elementSchema, yinYang: z.enum(['양', '음']) })

/**
 * 원국 한 기둥. hanja·ko 밖의 칸은 엔진이 계산한 값이다(천간·지지의 오행과 음양, 일간 기준 십성, 일간이 그 지지에서 맞는 12운성).
 * 일주의 천간 십성은 '일간'이다. 화면은 이 칸으로 나의 오행·일주 동물·원국 표를 그린다.
 */
export const chartPillarSchema = pillarSchema.extend({
  stem: charSchema.optional(),
  branch: charSchema.optional(),
  tenGod: z.object({ stem: z.string(), branch: z.string() }).optional(),
  stage: z.string().optional(),
})

/** 계산 결과만 담는다. 요청의 사람 순서와 같다(person, 또는 personA·personB). */
export const chartViewSchema = z.object({
  elements: z.record(z.number()),
  pillars: z.object({
    year: chartPillarSchema,
    month: chartPillarSchema,
    day: chartPillarSchema,
    hour: chartPillarSchema.nullable(),
  }),
  /** 이 사람에게만 해당하는 계산 전제(시간 모름, 진태양시로 날짜가 넘어감, 절입 경계 등). 화면에 그대로 보여 줄 수 있다. 날짜와 시각은 적혀 있지 않다. */
  caveats: z.array(z.string()).optional(),
  /**
   * 단정할 수 없는 값. 비어 있으면 없다. year·month·daeun은 절입 경계라 갈린다.
   * day·hour는 보정 방식에 따라 갈린다: 차트는 균시차까지 넣은 진태양시 값이고, 출생지 경도만 보정하면 그 기둥이 다르다(값은 caveats에 있다).
   */
  uncertain: z.array(z.enum(['year', 'month', 'day', 'hour', 'daeun'])).optional(),
})


const positionSchema = z.enum(['year', 'month', 'day', 'hour'])
const whoSchema = z.union([z.literal(0), z.literal(1)])

/** 두 사람의 한 자리씩이 맺는 관계. positions·chars·ko는 [첫째(personA)의 것, 둘째(personB)의 것] 순서다. */
export const pairRelationSchema = z.object({
  kind: z.enum(['천간합', '천간충', '육합', '삼합', '반합', '방합', '충', '형', '파', '해', '원진']),
  layer: z.enum(['stem', 'branch']),
  positions: z.tuple([positionSchema, positionSchema]),
  chars: z.tuple([z.string(), z.string()]),
  ko: z.tuple([z.string(), z.string()]),
  /** 합이 만드는 오행(천간합, 반합, 방합). */
  element: elementSchema.optional(),
})

/**
 * 궁합의 두 사람 사이(엔진의 calculatePair). 두 원국의 글자끼리 표를 찾은 계산 결과이고, 받은 값은 없다.
 * 어느 한쪽의 기둥이 갈리거나(uncertain) 시간을 모르면 그 자리는 보지 않고 skipped에 적는다.
 * dayStem·dayBranch·yearBranch가 null이면 그 자리를 보지 않은 것이고, 빈 배열이면 보았지만 관계가 없는 것이다.
 */
export const pairViewSchema = z.object({
  dayStem: z
    .object({
      chars: z.tuple([z.string(), z.string()]),
      ko: z.tuple([z.string(), z.string()]),
      elements: z.tuple([elementSchema, elementSchema]),
      /** 두 일간의 오행 사이. from은 생하거나 극하는 쪽이다(같음이면 없다). */
      flow: z.object({ kind: z.enum(['같음', '생', '극']), from: whoSchema.optional() }),
      /** [첫째의 일간에서 본 둘째의 일간, 둘째에서 본 첫째]. */
      tenGods: z.tuple([z.string(), z.string()]),
      relation: pairRelationSchema.optional(),
    })
    .nullable(),
  dayBranch: z.array(pairRelationSchema).nullable(),
  yearBranch: z.array(pairRelationSchema).nullable(),
  /** 일간끼리·일지끼리·연지끼리를 뺀 나머지 자리끼리의 관계. */
  others: z.array(pairRelationSchema),
  /** 한쪽에 없거나 모자란 오행을 상대가 2개 이상 가졌을 때. to가 받는 사람이다. */
  fills: z.array(z.object({ to: whoSchema, element: elementSchema, level: z.enum(['없음', '부족']), giverCount: z.number() })),
  skipped: z.array(z.object({ who: whoSchema, position: positionSchema, reason: z.enum(['unknown', 'uncertain']) })),
})

/**
 * 긴 본편(outline이 있는 주제의 본편)에서만 오는 칸: keywords, lucky.note.
 * sections[].basis(근거 한 줄)는 기본 풀이의 미리보기와 궁합에도 온다. 용어와 간지는 이 줄에만 한글로 있다.
 * 긴 본편의 sections는 서버가 정한 id와 제목을 쓴다(natal, 영역 칸들, timing). months의 body는 3~4문장이다.
 */
export const readingViewSchema = z.object({
  intro: z.string(),
  /** 풀이의 열쇠말 세 개. */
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
  /** 긴 본편이 있는 주제면 그 본편의 차례(칸 제목)와 글자 수 어림. 미리보기에도 온다: 무엇이 잠겨 있는지 보여 줄 때 쓴다. */
  outline: z.object({ sections: z.array(z.string()), approxChars: z.number() }).optional(),
  /** 궁합(`POST /v1/readings/compatibility`)에서만 온다. 두 사람 사이의 계산 결과. */
  pair: pairViewSchema.optional(),
  reading: readingViewSchema,
  usage: usageSchema,
})

/** 일일 풀이의 차트. 주제 풀이와 같은 네 칸이다. 대운을 계산하지 않으므로 `uncertain`에 daeun이 없다. */
export const dailyChartViewSchema = chartViewSchema.extend({
  uncertain: z.array(z.enum(['year', 'month', 'day', 'hour'])).optional(),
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
  /** 이 요청의 ID. 응답 헤더 x-request-id와 같다. */
  requestId: z.string(),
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
  requestId: z.string(),
})

export const healthResponseSchema = z.object({
  ok: z.literal(true),
  service: z.string(),
  provider: z.string(),
  model: z.string(),
  sample: z.boolean(),
  environment: z.enum(['production', 'sandbox']).optional(),
  sandboxTemplateVersion: z.string().optional(),
  /** 토큰 인증이 걸려 있으면 토큰 발급 경로를 싣는다. */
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
export type ChartPillar = z.infer<typeof chartPillarSchema>
export type ChartView = z.infer<typeof chartViewSchema>
export type ReadingView = z.infer<typeof readingViewSchema>
export type ReadingResponse = z.infer<typeof readingResponseSchema>
export type PairView = z.infer<typeof pairViewSchema>
export type PairRelationView = z.infer<typeof pairRelationSchema>
export type DailyChartView = z.infer<typeof dailyChartViewSchema>
export type Today = z.infer<typeof todaySchema>
export type DailyReadingView = z.infer<typeof dailyReadingViewSchema>
export type DailyReadingResponse = z.infer<typeof dailyReadingResponseSchema>
export type ErrorResponse =z.infer<typeof errorResponseSchema>
export type HealthResponse = z.infer<typeof healthResponseSchema>
export type ThemesResponse = z.infer<typeof themesResponseSchema>
