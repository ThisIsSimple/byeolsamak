import { z } from 'zod'
import { dailyBodySchema } from './request.js'
import { dailyReadingResponseSchema, readingViewSchema } from './response.js'

export const TODAY_FORTUNE = { id: 'today-fortune', title: '오늘의 운세', months: false, priceWon: 990 } as const
export const scheduleSchema = z.enum(['presentation', 'meeting', 'backlog', 'rest', 'none'])
export type TodaySchedule = z.infer<typeof scheduleSchema>
export const SCHEDULE_LABELS: Record<TodaySchedule, string> = {
  presentation: '발표·시험', meeting: '사람 만나기', backlog: '밀린 일', rest: '휴식', none: '건너뛰기',
}

export const todayFortuneBodySchema = dailyBodySchema.extend({
  on: dailyBodySchema.shape.on.optional(),
  schedule: scheduleSchema.default('none'),
})

export const todayFortuneDraftSchema = z.object({
  line: z.string().trim().min(1).max(60).regex(/^[^\r\n]+$/),
  body: z.string().trim().min(1).max(600),
  action: z.string().trim().min(1).max(100),
})

export const todayFortuneResponseSchema = dailyReadingResponseSchema.extend({
  theme: z.literal(TODAY_FORTUNE.id),
  reading: todayFortuneDraftSchema.extend({
    basis: z.string().min(1),
    sections: readingViewSchema.shape.sections.optional(),
  }),
})
export type TodayFortuneBody = z.infer<typeof todayFortuneBodySchema>
export type TodayFortuneResponse = z.infer<typeof todayFortuneResponseSchema>
export type TodayFortuneDraft = z.infer<typeof todayFortuneDraftSchema>
