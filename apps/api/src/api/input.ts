import type { z } from 'zod'

/**
 * 요청 스키마는 @byeolsamak/contracts에 있다. 여기는 그 오류를 응답 문장으로 바꾸는 일만 한다.
 * 어느 칸이 왜 틀렸는지만 말한다. zod의 기본 문장은 받은 값을 되풀이할 수 있어(received '…') 그 문장은 쓰지 않는다.
 */
export function inputError(error: z.ZodError): string {
  return error.issues.slice(0, 6).map(describe).join('; ')
}

function describe(issue: z.ZodIssue): string {
  const path = issue.path.join('.') || 'root'
  if (issue.code === 'invalid_enum_value') return `${path}: ${issue.options.join(' | ')} 가운데 하나여야 합니다.`
  if (issue.code === 'invalid_literal') return `${path}: 정해진 값이 아닙니다.`
  return `${path}: ${issue.message}`
}
