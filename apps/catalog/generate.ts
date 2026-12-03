/**
 * 도감(dist/)을 만든다. 예시 응답은 recorded/의 Gemini 실측을 쓰고, 프롬프트와 응답 스키마는 같은 입력으로
 * 이 프로세스에서 앱을 돌려(mock 제공자) 모은다. 실측이 없거나 입력이 달라졌으면 mock 응답을 싣고 그렇다고 적는다.
 * 실측은 record.ts. API 명세는 dist/openapi.json(theme.byeolsamak.com/json).
 */
import { existsSync, readFileSync } from 'node:fs'
import { cp, mkdir, writeFile } from 'node:fs/promises'
import { z } from 'zod'
import {
  compatibilityBodySchema, dailyBodySchema, dailyReadingResponseSchema, glossaryResponseSchema, manseResponseSchema,
  readingBodySchema, readingResponseSchema, todayFortuneBodySchema, todayFortuneResponseSchema, todayScoreResponseSchema,
  TODAY_FORTUNE,
} from '@byeolsamak/contracts'
import { CALC_VERSION, ENGINE } from '@byeolsamak/saju-engine'
import { createApp } from '../api/src/api/app.js'
import { issueLiveAccessToken } from '../api/src/auth/live.js'
import { MemoryCache } from '../api/src/cache/memory.js'
import { MockProvider, type LlmRequest } from '../api/src/llm/index.js'
import { DEFAULT_MODEL } from '../api/src/llm/gemini.js'
import { DAILY_TITLE } from '../api/src/reading/daily.js'
import { PERSONAS, type PersonaId } from '../api/src/reading/personas.js'
import type { ReadingPart } from '../api/src/reading/schema.js'
import { readingLength } from '../api/src/reading/text.js'
import { READING_SETTINGS, THEMES, type ReadingId, type PartId } from '../api/src/reading/themes.js'
import { DAILY_PROMPT_VERSION, PROMPT_VERSION, TODAY_FORTUNE_PROMPT_VERSION, TODAY_SCORE_PROMPT_VERSION } from '../api/src/version.js'
import {
  CHARACTER_IDS, EXAMPLE_ON, READING_IDS, RECORDED, covers, inputFor, loadSubject, manseInput, todayScoreInput, type Recording,
} from './examples.js'
import { buildOpenApi, type Measured, type SpecExample } from './openapi.js'
import type { Book, Catalog, Example } from './src/catalog.js'

const art = new URL('../web/public/', import.meta.url)
const out = new URL('./dist/', import.meta.url)
const subject = loadSubject()
const VERSIONS: Record<string, string> = { CALC_VERSION, ENGINE, PROMPT_VERSION, DAILY_PROMPT_VERSION, TODAY_FORTUNE_PROMPT_VERSION, TODAY_SCORE_PROMPT_VERSION }

const fieldLabels: Record<string, string> = {
  person: '풀이할 사람', personA: '첫 번째 사람', personB: '두 번째 사람',
  nickname: '닉네임', gender: '성별 (male / female)', calendar: '양력 solar · 음력 lunar',
  isLeapMonth: '음력 윤달 여부', date: '생년월일 (YYYY-MM-DD)', time: '태어난 시각 (HH:mm), 모르면 null',
  birthplace: '출생지', name: '지역 이름', longitude: '경도', hourBranch: '태어난 시진 (time보다 우선)',
  preview: '미리보기 여부, 기본은 본편', persona: '캐릭터 ID, 기본은 yeoul', on: '풀이할 한국 날짜 (YYYY-MM-DD)',
  schedule: '일정 (발표·시험 / 만남 / 밀린 일 / 휴식 / 건너뛰기)', options: '계산 옵션',
  trueSolarTime: '진태양시 보정', dayBoundary: '하루 경계 (midnight / jasi / splitJasi)',
}
function inputFields(schema: z.AnyZodObject, prefix = '', parentRequired = true): Book['fields'] {
  return Object.entries(schema.shape as Record<string, z.ZodTypeAny>).flatMap(([id, field]) => {
    const key = prefix ? prefix + '.' + id : id
    const required = parentRequired && !field.isOptional()
    const inner = field instanceof z.ZodOptional ? field.unwrap() : field
    return [{ key, required, label: fieldLabels[id] ?? id }, ...(inner instanceof z.ZodObject ? inputFields(inner, key, required) : [])]
  })
}
const books: Book[] = READING_IDS.map(id => {
  const [topic, subtitle, art] = covers[id]
  const ai = READING_SETTINGS[id].ai
  const title = id === 'daily' ? DAILY_TITLE : id === 'compatibility' ? '궁합' : id === 'today-fortune' ? TODAY_FORTUNE.title : THEMES[id].title
  const schema = id === 'daily' ? dailyBodySchema : id === 'today-fortune' ? todayFortuneBodySchema : id === 'compatibility' ? compatibilityBodySchema : readingBodySchema
  return { id, title, topic, subtitle, art, fields: inputFields(schema), provider: ai?.provider ?? 'gemini', model: ai?.provider === 'mock' ? 'mock' : ai?.model || DEFAULT_MODEL }
})
const characters = CHARACTER_IDS.map(id => PERSONAS[id])
  .map(({ id, displayName: name, description, visibility }) => ({ id, name, description, access: visibility === 'private' ? '실제 API는 허용된 클라이언트 전용이에요.' : '기본 캐릭터예요.' }))

class PreviewProvider extends MockProvider {
  readonly calls: Example['calls'] = []
  override complete(request: LlmRequest) {
    const context = request.context as { part?: PartId }
    if (!request.responseSchema) throw new Error('미리보기 응답 스키마 누락')
    this.calls.push({ part: context.part ?? 'whole', messages: request.messages, schema: request.responseSchema })
    return super.complete(request)
  }
}
const signingSecret = crypto.randomUUID() // 빌드마다 폐기하는 로컬 모의 인증

async function callLocal(path: string, input: unknown, clientId: string, method: 'GET' | 'POST' = 'POST') {
  const provider = new PreviewProvider()
  const app = createApp({ provider, cache: new MemoryCache(), auth: { signingSecret }, log: () => {} })
  const { token } = await issueLiveAccessToken(signingSecret, clientId, Date.now())
  const result = await app.request(path, {
    method, headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, ...(method === 'POST' ? { body: JSON.stringify(input) } : {}),
  })
  if (!result.ok) throw new Error(`예시 생성 실패 ${path}: ${result.status}`)
  return { provider, response: await result.json() as Record<string, unknown> }
}

/** 실측 파일. 입력이 지금 만드는 입력과 같을 때만 쓴다. */
const stale = new Set<string>()
function recordingFor(name: string, input: unknown): Recording | null {
  const file = new URL(name, RECORDED)
  if (!existsSync(file)) return null
  const recording = JSON.parse(readFileSync(file, 'utf8')) as Recording
  if (JSON.stringify(recording.input) !== JSON.stringify(input)) return null
  for (const [key, value] of Object.entries(recording.versions)) if (VERSIONS[key] !== value) stale.add(`${name} ${key} ${value}→${VERSIONS[key]}`)
  return recording
}

/** 손님이 읽는 글자 수. 주제 풀이는 eval과 같은 셈(intro·본문·outro), 그 밖은 문자열 칸을 모두 더한다(id, factLine 제외). */
function textLength(value: unknown, key = ''): number {
  if (key === 'id' || key === 'factLine') return 0
  if (typeof value === 'string') return value.length
  if (Array.isArray(value)) return value.reduce((sum: number, item) => sum + textLength(item), 0)
  if (value && typeof value === 'object') return Object.entries(value).reduce((sum, [k, v]) => sum + textLength(v, k), 0)
  return 0
}
function measure(response: Record<string, unknown>, source: Measured['source'], recording?: Recording | null): Measured {
  const reading = response.reading as (ReadingPart & { sections?: Array<{ title: string; body: string; basis?: string }> }) | undefined
  const usage = response.usage as { inputTokens: number; outputTokens: number; thoughtsTokens?: number; estimatedKrw: number } | undefined
  const sections: Measured['sections'] = []
  if (reading) {
    if (reading.intro) sections.push({ title: 'intro', chars: reading.intro.length })
    if (reading.summary) sections.push({ title: '총평(summary)', chars: reading.summary.length })
    for (const s of reading.sections ?? []) sections.push({ title: s.title, chars: s.body.length + (s.basis?.length ?? 0) })
    if (reading.months?.length) sections.push({ title: `열두 달(${reading.months.length}칸)`, chars: reading.months.reduce((sum, m) => sum + m.keyword.length + m.body.length, 0) })
    if (reading.outro) sections.push({ title: 'outro', chars: reading.outro.length })
  }
  const themed = reading && ('sections' in reading || 'summary' in reading) && 'intro' in reading
  return {
    source,
    ...(recording ? { recordedAt: recording.recordedAt, wallMs: recording.wallMs } : {}),
    ...(typeof response.model === 'string' ? { model: response.model } : {}),
    ...(reading ? { chars: themed ? readingLength(reading) : textLength(reading) } : {}),
    ...(sections.length ? { sections } : {}),
    ...(typeof response.attempts === 'number' ? { attempts: response.attempts } : {}),
    ...(usage && source === 'gemini' ? { inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, thoughtsTokens: usage.thoughtsTokens ?? 0, estimatedKrw: usage.estimatedKrw } : {}),
    responseBytes: Buffer.byteLength(JSON.stringify(response)),
  }
}

const specExamples: SpecExample[] = []
const measurements: Catalog['measurements'] = []
const editionName = (preview: boolean) => (preview ? '미리보기' : '본편')

async function generate(id: ReadingId, persona: PersonaId, preview: boolean) {
  const input = inputFor(id, persona, preview, subject)
  const { provider, response: mock } = await callLocal('/v1/readings/' + id, input, PERSONAS[persona].clientIds?.[0] ?? 'catalog')
  if (mock.attempts !== 1 || !provider.calls.length) throw new Error('예시 생성 경로를 확인하세요.')
  const recording = recordingFor(`${id}/${persona}/${preview ? 'preview' : 'full'}.json`, input)
  const schema = id === 'today-fortune' ? todayFortuneResponseSchema : id === 'daily' ? dailyReadingResponseSchema : readingResponseSchema
  const response = schema.parse(recording?.response ?? mock) as Example['response']
  const measured = measure(response as Record<string, unknown>, recording ? 'gemini' : 'mock', recording)
  const example: Example = { input, calls: provider.calls, response, measured }
  measurements.push({ id, persona, edition: preview ? 'preview' : 'full', measured })
  const directory = new URL(`examples/${id}/${persona}/`, out)
  await mkdir(directory, { recursive: true })
  await writeFile(new URL(preview ? 'preview.json' : 'full.json', directory), JSON.stringify(example))
  // 명세에는 기본 캐릭터(여울이)의 예시만 싣는다. 사락은 허용된 클라이언트 전용이다.
  if (persona === 'yeoul') {
    const path = id === 'compatibility' || id === 'daily' || id === 'today-fortune' ? '/v1/readings/' + id : '/v1/readings/{theme}'
    const title = books.find(b => b.id === id)!.title
    specExamples.push({ path, key: `${id}-${preview ? 'preview' : 'full'}`, summary: `${title} · ${editionName(preview)}`, input, response, measured })
  }
  return measured
}

await mkdir(new URL('art/', out), { recursive: true })
for (const image of new Set([...books.map(b => b.art), 'hero', 'face'])) {
  await cp(new URL(`yeoul/${image}@2x.webp`, art), new URL(`art/${image}.webp`, out))
}
await cp(new URL('favicon.png', art), new URL('favicon.png', out))
let recorded = 0, total = 0
for (const { id } of books) for (const { id: persona } of characters) {
  for (const preview of [true, false]) {
    total++
    if ((await generate(id, persona, preview)).source === 'gemini') recorded++
  }
}

// 오늘의 운세 점수(캐릭터 없음), 만세력·용어 풀이(모델 없음)는 명세에만 싣는다.
for (const preview of [true, false]) {
  const input = todayScoreInput(preview, subject)
  const { response: mock } = await callLocal('/v1/readings/today-score', input, 'catalog')
  const recording = recordingFor(`today-score/${preview ? 'preview' : 'full'}.json`, input)
  const response = todayScoreResponseSchema.parse(recording?.response ?? mock)
  const measured = measure(response, preview ? 'engine' : recording ? 'gemini' : 'mock', recording)
  specExamples.push({ path: '/v1/readings/today-score', key: `today-score-${preview ? 'preview' : 'full'}`, summary: `오늘의 운세 점수 · ${editionName(preview)}`, input, response, measured })
}
{
  const input = manseInput(subject)
  const response = manseResponseSchema.parse((await callLocal('/v1/manse', input, 'catalog')).response)
  specExamples.push({ path: '/v1/manse', key: 'manse', summary: '만세력', input, response, measured: measure(response, 'engine') })
  const glossary = glossaryResponseSchema.parse((await callLocal('/v1/glossary', undefined, 'catalog', 'GET')).response)
  // 114편 전부는 길다. 예시에는 묶음마다 한 편씩만 싣는다(실제 응답은 entries 114개).
  const sample = { ...glossary, entries: glossary.groups.map(g => glossary.entries.find(e => e.group === g.id)!).filter(Boolean) }
  specExamples.push({ path: '/v1/glossary', key: 'glossary', summary: `용어 풀이(묶음마다 한 편만 발췌, 실제는 ${glossary.entries.length}편)`, input: null, response: sample, measured: { source: 'engine', responseBytes: Buffer.byteLength(JSON.stringify(glossary)) } })
}

const builtAt = new Date().toISOString()
const subjectView: Catalog['subject'] = { ...subject.fixtures, person: { ...subject.person }, partnerPerson: { ...subject.partner }, on: EXAMPLE_ON }
await writeFile(new URL('catalog.json', out), JSON.stringify({ books, characters, subject: subjectView, builtAt, measurements } satisfies Catalog))
await writeFile(new URL('openapi.json', out), JSON.stringify(buildOpenApi({ examples: specExamples, subject: subjectView, builtAt })))
await writeFile(new URL('openapi-lite.json', out), JSON.stringify(buildOpenApi({ examples: specExamples, subject: subjectView, builtAt, lite: true })))
console.log(`도감 생성 완료 · 풀이 ${books.length}종 · 캐릭터 ${characters.length}명 · 예시 ${total}개(실측 ${recorded}개) · 명세 예시 ${specExamples.length}개`)
if (stale.size) console.warn(`실측 뒤 버전이 바뀐 예시가 있습니다. record.ts --force로 다시 실측하세요.\n  ${[...stale].join('\n  ')}`)
