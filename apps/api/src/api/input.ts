import type { z } from 'zod'
import { formatZodError } from '../reading/schema.js'

/** 요청 스키마는 @byeolsamak/contracts에 있다. 여기는 그 오류를 응답 모양으로 바꾸는 일만 한다. */
export function inputError(error: z.ZodError): { error: { code: 'invalid_input'; message: string } } {
  return { error: { code: 'invalid_input', message: formatZodError(error) } }
}
