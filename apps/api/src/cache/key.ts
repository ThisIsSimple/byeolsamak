import { CALC_VERSION, ENGINE, PROMPT_VERSION } from '../version.js'

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(',')}]`
  const record = value as Record<string, unknown>
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
    .join(',')}}`
}

export async function readingCacheKey(material: unknown): Promise<string> {
  const body = stableStringify({
    calc: CALC_VERSION,
    prompt: PROMPT_VERSION,
    engine: ENGINE,
    material,
  })
  return `reading:${await sha256Hex(body)}`
}
