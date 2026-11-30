import { z } from 'zod'
import type { ThemeId } from './themes.js'
import { THEMES } from './themes.js'

const sectionSchema = z.object({
  id: z.string().min(1).max(40),
  title: z.string().min(1).max(40),
  body: z.string().min(1).max(900).describe('해요체 본문. 키 이름은 body이며 content가 아니다.'),
})

const scoreSchema = z.object({
  key: z.string().min(1).max(40),
  label: z.string().min(1).max(40),
  score: z.number().int().min(0).max(100),
  note: z.string().max(200).optional(),
})

const luckySchema = z.object({
  color: z.string().min(1).max(20),
  direction: z.string().min(1).max(20).describe('방향. direction 키는 필수다.'),
  number: z.number().int().min(0).max(99),
  item: z.string().min(1).max(40).describe('물건. item 키는 필수다.'),
})

export const monthSchema = z.object({
  month: z.number().int().min(1).max(12),
  keyword: z.string().min(1).max(40).describe('그 달의 짧은 낱말.'),
  body: z
    .string()
    .min(1)
    .max(160)
    .describe('조언 한 문장, 해요체. 절기 이름과 간지를 다시 적지 않는다.'),
  score: z.number().int().min(0).max(100),
})

const baseFields = {
  intro: z.string().min(1).max(280),
  summary: z.string().min(1).max(500),
  scores: z.array(scoreSchema).min(1).max(6),
  lucky: luckySchema,
  outro: z.string().min(1).max(280),
  factLine: z.string().min(1),
}

export const readingSchema = (theme: ThemeId, preview: boolean) => {
  const needsMonths = !preview && THEMES[theme].months
  return z
    .object({
      ...baseFields,
      sections: z.array(sectionSchema).min(preview ? 1 : 2).max(preview ? 2 : 6),
      months: needsMonths ? z.array(monthSchema).length(12) : z.array(monthSchema).max(1).optional(),
    })
    .superRefine((value, ctx) => {
      if (!value.months) return
      const seen = new Set<number>()
      for (const month of value.months) {
        if (seen.has(month.month)) {
          ctx.addIssue({ code: 'custom', message: `달 ${month.month}이 중복입니다.`, path: ['months'] })
        }
        seen.add(month.month)
      }
      if (needsMonths) {
        for (let month = 1; month <= 12; month++) {
          if (!seen.has(month)) {
            ctx.addIssue({ code: 'custom', message: `${month}월이 없습니다.`, path: ['months'] })
          }
        }
      }
    })
}

export type Reading = z.infer<ReturnType<typeof readingSchema>>

export function formatZodError(error: z.ZodError): string {
  return error.issues
    .slice(0, 6)
    .map((issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`)
    .join('; ')
}
