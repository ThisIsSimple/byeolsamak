import { z } from 'zod'
import { formatZodError } from '../reading/schema.js'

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
  birthplace: z.object({
    name: plainText(40),
    longitude: z.number().gte(-180).lte(180).optional(),
  }),
})

export const optionsSchema = z
  .object({
    trueSolarTime: z.boolean().optional(),
    dayBoundary: z.enum(['midnight', 'jasi', 'splitJasi']).optional(),
  })
  .optional()

export const readingBodySchema = z.object({
  person: personSchema,
  preview: z.boolean().optional(),
  options: optionsSchema,
})

export const compatibilityBodySchema = z.object({
  personA: personSchema,
  personB: personSchema,
  preview: z.boolean().optional(),
  options: optionsSchema,
})

export type ReadingBody = z.infer<typeof readingBodySchema>
export type CompatibilityBody = z.infer<typeof compatibilityBodySchema>

export function inputError(error: z.ZodError): { error: { code: 'invalid_input'; message: string } } {
  return { error: { code: 'invalid_input', message: formatZodError(error) } }
}
