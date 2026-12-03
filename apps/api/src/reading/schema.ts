import { z } from 'zod'
import { todayFortuneDraftSchema } from '@byeolsamak/contracts'
import { areasOfPart, configuredSections, hasMonths, todaySections, type Area, type PartId, type ThemeId } from './themes.js'

const sectionSchema = z.object({
  id: z.string().min(1).max(40),
  title: z.string().min(1).max(40),
  basis: z.string().min(1).max(120).optional().describe('이 칸이 기대는 [사실]의 값 2~3개를 이은 한 줄. 한글로만, 문장이 아니다.'),
  body: z.string().min(1).max(900).describe('해요체 본문. 키 이름은 body이며 content가 아니다.'),
})

/** 모양·개수는 Gemini에도 전달하고, id·제목·순서는 서버에서 다시 대조한다. */
export function configuredSectionSchema(sections: Area[]) {
  const order = sections.map(({ id, title }) => `${id} (${title})`).join(', ')
  return z.array(sectionSchema).length(sections.length).describe(`id와 제목 순서: ${order}`).superRefine((values, ctx) => {
    values.forEach((value, index) => {
      const expected = sections[index]
      if (expected && (value.id !== expected.id || value.title !== expected.title)) {
        ctx.addIssue({ code: 'custom', path: [index], message: `이 칸의 id는 ${expected.id}, 제목은 ${expected.title}이다.` })
      }
    })
  })
}

export function extraTodaySections(preview: boolean) {
  return todaySections(preview).filter(({ id }) => id !== 'body' && id !== 'action')
}

export function todayModelSchema(preview: boolean) {
  const extra = extraTodaySections(preview)
  return extra.length ? todayFortuneDraftSchema.extend({ sections: configuredSectionSchema(extra) }) : todayFortuneDraftSchema
}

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

type MonthLike = { month: number }

/** 달이 겹치지 않고, full이면 1~12월이 다 있다. */
function checkMonths(months: MonthLike[] | undefined, full: boolean, ctx: z.RefinementCtx): void {
  if (!months) return
  const seen = new Set<number>()
  for (const month of months) {
    if (seen.has(month.month)) {
      ctx.addIssue({ code: 'custom', message: `달 ${month.month}이 중복입니다.`, path: ['months'] })
    }
    seen.add(month.month)
  }
  if (!full) return
  for (let month = 1; month <= 12; month++) {
    if (!seen.has(month)) ctx.addIssue({ code: 'custom', message: `${month}월이 없습니다.`, path: ['months'] })
  }
}

/** 한 번에 받는 풀이(미리보기, 궁합, 짧은 본편)의 모양. */
export const readingSchema = (theme: ThemeId | 'compatibility', preview: boolean) => {
  const needsMonths = !preview && hasMonths(theme)
  const sections = configuredSections(theme, preview)
  return z
    .object({
      ...baseFields,
      sections: sections ? configuredSectionSchema(sections) : z.array(sectionSchema).min(preview ? 1 : 2).max(preview ? 2 : 6),
      months: needsMonths ? z.array(monthSchema).length(12) : z.array(monthSchema).max(1).optional(),
    })
    .superRefine((value, ctx) => checkMonths(value.months, needsMonths, ctx))
}

/**
 * 긴 본편의 칸. 길이의 아래쪽도 본다: 길게 읽어 준다는 것이 상품의 약속이라, 짧게 오면 그 조각만 다시 받는다.
 * 아래쪽 값은 프롬프트가 청하는 길이(칸 약 400자, 달 150~200자)의 절반 남짓이다. 맞는 풀이를 길이로 자주 거절하지 않게 낮게 둔다.
 */
const blockSchema = (minBody: number, sentences: string) =>
  z.object({
    basis: z
      .string()
      .min(1)
      .max(120)
      .describe('이 칸이 기대는 [사실]의 값 2~3개를 이은 한 줄. 한글로만, 문장이 아니다.'),
    body: z
      .string()
      .min(minBody, `너무 짧다. ${sentences}으로 쓴다.`)
      .max(900)
      .describe('해요체 본문. 키 이름은 body이며 content가 아니다.'),
  })

const longMonthSchema = z.object({
  month: z.number().int().min(1).max(12),
  keyword: z.string().min(1).max(40).describe('그 달의 짧은 낱말.'),
  body: z
    .string()
    .min(80, '너무 짧다. 4문장(160~200자)으로 쓴다.')
    .max(360)
    .describe('4문장, 해요체. 흐름 2문장과 해 볼 일 2문장. 절기 이름과 간지를 다시 적지 않는다.'),
  score: z.number().int().min(0).max(100),
})

const openingSchema = z.object({
  intro: baseFields.intro,
  keywords: z.array(z.string().min(1).max(12)).length(3).describe('풀이의 열쇠말 세 개. 짧은 낱말.'),
  summary: z.string().min(250, '너무 짧다. 6~8문장(400~500자)으로 쓴다.').max(800).describe('총평. 해요체.'),
  natal: blockSchema(220, '6~7문장(400자 이상)'),
  lucky: luckySchema.extend({
    note: z.string().min(40, '너무 짧다. 2~3문장으로 쓴다.').max(400).describe('왜 그 오행을 보태는지, 2~3문장, 해요체.'),
  }),
  outro: baseFields.outro,
  factLine: baseFields.factLine,
})

const areaSchema = blockSchema(220, '7~8문장(400자 이상)').extend({
  score: z.number().int().min(0).max(100),
  note: z.string().min(1).max(200).describe('점수의 이유 한 문장, 해요체.'),
})

const monthsPartSchema = z
  .object({
    months: z.array(longMonthSchema).length(12),
    timing: blockSchema(160, '5~6문장(약 300자)'),
  })
  .superRefine((value, ctx) => checkMonths(value.months, true, ctx))

export type OpeningPart = z.infer<typeof openingSchema>
export type AreaBlock = z.infer<typeof areaSchema>
export type MonthsPart = z.infer<typeof monthsPartSchema>

/** 모델에게 한 번에 받는 조각의 모양. whole은 readingSchema와 같다. 영역 칸의 키는 주제(와 미성년 여부)가 정한다. */
export function partSchema(theme: ThemeId | 'compatibility', preview: boolean, part: PartId, minor: boolean): z.ZodTypeAny {
  if (part === 'whole' || theme === 'compatibility') return readingSchema(theme, preview)
  if (part === 'opening') return openingSchema
  if (part === 'months') return monthsPartSchema
  return z.object(Object.fromEntries(areasOfPart(theme, minor, part).map((area) => [area.id, areaSchema])))
}

/**
 * 손님에게 나가는 풀이. 긴 본편에서는 조각을 이어 붙인 것이고, 그때만 keywords, 칸의 basis, lucky.note가 있다.
 * 화면이 읽는 계약은 packages/contracts의 readingViewSchema다.
 */
export interface Reading {
  intro: string
  keywords?: string[]
  summary: string
  sections: Array<{ id: string; title: string; basis?: string; body: string }>
  scores: Array<{ key: string; label: string; score: number; note?: string }>
  lucky: { color: string; direction: string; number: number; item: string; note?: string }
  months?: Array<{ month: number; keyword: string; body: string; score: number }>
  outro: string
  factLine: string
}

/** 조각 하나가 채우는 만큼의 풀이. 검증기는 있는 칸만 본다. */
export type ReadingPart = Partial<Reading>

export function formatZodError(error: z.ZodError): string {
  return error.issues
    .slice(0, 6)
    .map((issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`)
    .join('; ')
}
