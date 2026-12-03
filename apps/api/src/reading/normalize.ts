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
  // 긴 본편의 조각은 칸을 배열이 아니라 키(natal, timing, 영역 id)로 받는다. 그 칸의 본문 별칭도 같이 고친다.
  for (const [key, block] of Object.entries(next)) {
    if (key !== 'lucky' && isRecord(block)) next[key] = normalizeSection(block)
  }
  // factLine은 서버 문자열과 글자가 같아야 한다. 다만 모델이 끝에 공백이나 구분자(" |")를 하나 더 붙일 때가 있다.
  // 그것으로 다시 부르지 않게 앞뒤의 공백과 세로줄만 뗀다. 안쪽 글자는 건드리지 않는다.
  if (typeof next.factLine === 'string') next.factLine = next.factLine.replace(/^[\s|]+|[\s|]+$/g, '')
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
