import { z } from 'zod'
import { dailyChartViewSchema, pillarSchema, todaySchema, usageSchema } from './response.js'

/**
 * 오늘의 운세 점수(`POST /v1/readings/today-score`)의 응답. 점신식 점수판: 총운·영역·시간대·닷새 흐름·행운 항목은 엔진이 정하고 문장만 모델이 쓴다.
 * main의 오늘의 운세 테마(`today-fortune`, 일정에 맞춘 990원 풀이)와 다른 경로다. 규칙은 docs/today-score.md.
 */
const element = z.enum(['목', '화', '토', '금', '수'])
const group = z.enum(['비겁', '식상', '재성', '관성', '인성'])

const factorSchema = z.object({ label: z.string(), delta: z.number() })

export const todayScoreSchema = z.object({
  /** 총운. 30~98. */
  total: z.number(),
  /** 총운이 60에서 움직인 원인. */
  factors: z.array(factorSchema),
  /** 그날이 든 절월의 기둥. */
  month: pillarSchema,
  /** 어른은 wealth·love·work·health·study, 그해 세는나이 15세 미만은 wealth·friends·family·health·study. */
  areas: z.array(z.object({ id: z.string(), title: z.string(), score: z.number(), factors: z.array(factorSchema) })),
  /** 오전(卯辰巳)·오후(午未申)·밤(酉戌亥). pillars는 그날의 시진 기둥. */
  slots: z.array(z.object({ id: z.enum(['morning', 'afternoon', 'night']), title: z.string(), score: z.number(), pillars: z.array(pillarSchema) })),
  /** 그제~모레의 총운. 계산 범위 끝이면 빠지는 날이 있다. */
  trend: z.array(z.object({ offset: z.number(), on: z.string(), pillar: pillarSchema, total: z.number() })),
  strength: z.object({ score: z.number(), label: z.string(), favorable: z.array(group), unfavorable: z.array(group) }),
})

export const todayScoreLuckySchema = z.object({
  element,
  basis: z.string(),
  colors: z.array(z.string()),
  direction: z.string(),
  numbers: z.array(z.number()),
  foods: z.array(z.string()),
  items: z.array(z.string()),
  place: z.string(),
  zodiac: z.object({ branch: z.string(), animal: z.string(), basis: z.string() }),
  person: z.string(),
  outfit: z.object({ colors: z.array(z.string()), top: z.string(), bottom: z.string(), accessory: z.string() }),
})

export const todayScoreReadingViewSchema = z.object({
  line: z.string(),
  total: z.string(),
  areas: z.array(z.object({ id: z.string(), body: z.string() })),
  slots: z.array(z.object({ id: z.string(), body: z.string() })),
  outfit: z.string(),
  factLine: z.string(),
})

export const todayScoreResponseSchema = z.object({
  requestId: z.string(),
  theme: z.literal('today-score'),
  title: z.string(),
  on: z.string(),
  preview: z.boolean(),
  /** none: 모델을 부르지 않은 응답(미리보기, 스테이징 샌드박스). */
  cache: z.enum(['hit', 'miss', 'none']),
  attempts: z.number(),
  provider: z.string(),
  model: z.string(),
  sample: z.boolean(),
  environment: z.enum(['production', 'sandbox']).optional(),
  charts: z.array(dailyChartViewSchema).length(1),
  today: todaySchema,
  fortune: todayScoreSchema,
  lucky: todayScoreLuckySchema,
  /** 미리보기에는 없다. */
  reading: todayScoreReadingViewSchema.optional(),
  usage: usageSchema,
})

export type TodayScoreView = z.infer<typeof todayScoreSchema>
export type TodayScoreLuckyView = z.infer<typeof todayScoreLuckySchema>
export type TodayScoreReadingView = z.infer<typeof todayScoreReadingViewSchema>
export type TodayScoreResponse = z.infer<typeof todayScoreResponseSchema>
