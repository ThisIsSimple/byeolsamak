import { z } from 'zod'

/**
 * Gemini responseSchema (Schema proto: STRING, INTEGER, OBJECT, ARRAY, 문자열 enum).
 * Built from the same zod object the server validates, so the two cannot drift.
 */
export function toGeminiSchema(schema: z.ZodTypeAny): Record<string, unknown> {
  const peeled = peel(schema)
  if (peeled instanceof z.ZodObject) return objectSchema(peeled)
  if (peeled instanceof z.ZodArray) return arraySchema(peeled)
  if (peeled instanceof z.ZodString) return stringSchema(peeled)
  if (peeled instanceof z.ZodNumber) return numberSchema(peeled)
  if (peeled instanceof z.ZodEnum) return { type: 'STRING', format: 'enum', enum: [...peeled.options] }
  throw new Error(`Gemini 스키마로 바꿀 수 없습니다: ${peeled.constructor.name}`)
}

function objectSchema(schema: z.ZodObject<z.ZodRawShape>): Record<string, unknown> {
  const properties: Record<string, unknown> = {}
  const required: string[] = []
  for (const [key, field] of Object.entries(schema.shape)) {
    const peeled = peel(field)
    const optional = peeled instanceof z.ZodOptional
    // A partial month list is not a product shape. Ask only for the full table.
    if (key === 'months' && optional) continue
    const core = optional ? peel(peeled.unwrap()) : peeled
    properties[key] = toGeminiSchema(core)
    if (!optional) required.push(key)
  }
  const result: Record<string, unknown> = { type: 'OBJECT', properties }
  if (required.length > 0) result.required = required
  const description = schema.description
  if (description) result.description = description
  return result
}

function arraySchema(schema: z.ZodArray<z.ZodTypeAny>): Record<string, unknown> {
  const result: Record<string, unknown> = { type: 'ARRAY', items: toGeminiSchema(schema._def.type) }
  const exact = schema._def.exactLength?.value
  const min = exact ?? schema._def.minLength?.value
  const max = exact ?? schema._def.maxLength?.value
  if (typeof min === 'number') result.minItems = min
  if (typeof max === 'number') result.maxItems = max
  const description = schema.description
  if (description) result.description = description
  return result
}

function stringSchema(schema: z.ZodString): Record<string, unknown> {
  const result: Record<string, unknown> = { type: 'STRING' }
  for (const check of schema._def.checks) {
    if (check.kind === 'min') result.minLength = check.value
    if (check.kind === 'max') result.maxLength = check.value
  }
  const description = schema.description
  if (description) result.description = description
  return result
}

function numberSchema(schema: z.ZodNumber): Record<string, unknown> {
  const checks = schema._def.checks
  const result: Record<string, unknown> = {
    type: checks.some((check) => check.kind === 'int') ? 'INTEGER' : 'NUMBER',
  }
  for (const check of checks) {
    if (check.kind === 'min') result.minimum = check.value
    if (check.kind === 'max') result.maximum = check.value
  }
  const description = schema.description
  if (description) result.description = description
  return result
}

function peel(schema: z.ZodTypeAny): z.ZodTypeAny {
  if (schema instanceof z.ZodEffects) return peel(schema.innerType())
  if (schema instanceof z.ZodDefault) return peel(schema.removeDefault())
  return schema
}
