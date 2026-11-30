/**
 * Gemini sometimes uses nearby key names. Map them onto the zod shape
 * before validation. Missing values stay missing.
 */
export function normalizeReading(value: unknown): unknown {
  if (!isRecord(value)) return value
  const next = { ...value }
  if (Array.isArray(next.sections)) next.sections = next.sections.map(normalizeSection)
  if (Array.isArray(next.months)) next.months = next.months.map(normalizeMonth)
  if (isRecord(next.lucky)) next.lucky = normalizeLucky(next.lucky)
  return next
}

function normalizeSection(value: unknown): unknown {
  if (!isRecord(value)) return value
  const next = { ...value }
  if (typeof next.body !== 'string') {
    const body = firstString(next, ['content', 'text', 'description'])
    if (body) next.body = body
  }
  return next
}

function normalizeMonth(value: unknown): unknown {
  if (!isRecord(value)) return value
  const next = { ...value }
  if (typeof next.body !== 'string') {
    const body = firstString(next, ['advice', 'summary', 'fortune', 'content', 'text'])
    if (body) next.body = body
  }
  if (typeof next.keyword !== 'string') {
    const keyword = firstString(next, ['title', 'label', 'name'])
    if (keyword) next.keyword = keyword
  }
  if (typeof next.score !== 'number') {
    const raw = next.score ?? next.point ?? next.rating
    const parsed = typeof raw === 'string' ? Number(raw) : raw
    if (typeof parsed === 'number' && Number.isFinite(parsed)) next.score = Math.round(parsed)
  }
  if (typeof next.month === 'string') {
    const parsed = Number(next.month)
    if (Number.isInteger(parsed)) next.month = parsed
  }
  return next
}

function normalizeLucky(value: Record<string, unknown>): Record<string, unknown> {
  const next = { ...value }
  if (typeof next.item !== 'string') {
    const item = firstString(next, ['object', 'thing', 'goods', 'luckyItem'])
    if (item) next.item = item
  }
  if (typeof next.direction !== 'string') {
    const direction = firstString(next, ['dir', 'way', 'bearing'])
    if (direction) next.direction = direction
  }
  if (typeof next.color !== 'string') {
    const color = firstString(next, ['colour', 'luckyColor'])
    if (color) next.color = color
  }
  if (typeof next.number !== 'number') {
    const raw = next.number ?? next.num
    const parsed = typeof raw === 'string' ? Number(raw) : raw
    if (typeof parsed === 'number' && Number.isFinite(parsed)) next.number = Math.round(parsed)
  }
  return next
}

function firstString(value: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const found = value[key]
    if (typeof found === 'string' && found.trim()) return found
  }
  return undefined
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
