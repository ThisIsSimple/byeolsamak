import { cp, mkdir, writeFile } from 'node:fs/promises'
import { z } from 'zod'
import {
  compatibilityBodySchema, dailyBodySchema, dailyReadingResponseSchema, readingBodySchema, readingResponseSchema,
  todayFortuneBodySchema, todayFortuneResponseSchema, TODAY_FORTUNE,
} from '@byeolsamak/contracts'
import { createApp } from '../api/src/api/app.js'
import { issueLiveAccessToken } from '../api/src/auth/live.js'
import { MemoryCache } from '../api/src/cache/memory.js'
import { MockProvider, type LlmRequest } from '../api/src/llm/index.js'
import { DEFAULT_MODEL } from '../api/src/llm/gemini.js'
import { DAILY_TITLE } from '../api/src/reading/daily.js'
import { PERSONAS, PERSONA_IDS, type PersonaId } from '../api/src/reading/personas.js'
import { READING_SETTINGS, THEMES, type ReadingId, type PartId } from '../api/src/reading/themes.js'
import type { Book, Catalog, Example } from './src/catalog.js'

const art = new URL('../web/public/', import.meta.url)
const out = new URL('./dist/', import.meta.url)
const covers: Record<ReadingId, [topic: string, subtitle: string, image: string]> = {
  'today-fortune': ['하루', '내 일정에 맞춰 읽는 오늘의 기운', 'expr-guide'],
  'new-year-2027': ['한 해', '다가올 열두 달, 기회와 쉬어갈 때', 'sticker-newyear-star'],
  natal: ['타고난 결', '네 기둥에 담긴 기질과 재능', 'sticker-natal-dune'],
  'love-2027': ['인연', '마음이 움직이는 시기와 인연의 흐름', 'sticker-love-heart'],
  'money-work-2027': ['한 해', '돈을 모으는 방식과 일에서 맡을 자리', 'expr-thanks-dates'],
  'christmas-love': ['인연', '크리스마스 이틀의 마음 날씨', 'sticker-eve-moon'],
  compatibility: ['두 사람', '두 명의 사주를 나란히 놓고 읽는 관계', 'expr-greeting'],
  daily: ['외부 연동', '일진으로 읽는 짧은 한 줄과 본문', 'expr-thinking'],
}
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
const books: Book[] = (Object.keys(covers) as ReadingId[]).map(id => {
  const [topic, subtitle, art] = covers[id]
  const ai = READING_SETTINGS[id].ai
  const title = id === 'daily' ? DAILY_TITLE : id === 'compatibility' ? '궁합' : id === 'today-fortune' ? TODAY_FORTUNE.title : THEMES[id].title
  const schema = id === 'daily' ? dailyBodySchema : id === 'today-fortune' ? todayFortuneBodySchema : id === 'compatibility' ? compatibilityBodySchema : readingBodySchema
  return { id, title, topic, subtitle, art, fields: inputFields(schema), provider: ai?.provider ?? 'gemini', model: ai?.provider === 'mock' ? 'mock' : ai?.model || DEFAULT_MODEL }
})
// 도감에서 공개를 승인한 파트너 캐릭터만 예시에 포함한다. 운영 API의 사용 권한은 등록부가 결정한다.
const characters = PERSONA_IDS.map(id => PERSONAS[id]).filter(p => p.visibility === 'public' || p.id === 'sarak')
  .map(({ id, displayName: name, description, visibility }) => ({ id, name, description, access: visibility === 'private' ? '실제 API는 허용된 클라이언트 전용이에요.' : '기본 캐릭터예요.' }))
const person = { nickname: '별이', gender: 'female', date: '1994-08-17', calendar: 'solar', time: '09:30', birthplace: { name: '서울' } }
function inputFor(theme: ReadingId, persona: PersonaId, preview: boolean) {
  const mode = { persona, preview }
  if (theme === 'today-fortune' || theme === 'daily') {
    return { ...mode, on: '2026-12-04', person: { date: person.date, calendar: person.calendar }, ...(theme === 'today-fortune' ? { schedule: 'rest' } : {}) }
  }
  if (theme === 'compatibility') return { ...mode, personA: person, personB: { ...person, nickname: '달이', gender: 'male', date: '1993-03-12', time: null } }
  return { ...mode, person }
}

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
async function generate(id: ReadingId, persona: PersonaId, preview: boolean) {
  const provider = new PreviewProvider()
  const app = createApp({ provider, cache: new MemoryCache(), auth: { signingSecret }, log: () => {} })
  const { token } = await issueLiveAccessToken(signingSecret, PERSONAS[persona].clientIds?.[0] ?? 'catalog', Date.now())
  const input = inputFor(id, persona, preview)
  const result = await app.request('/v1/readings/' + id, {
    method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: JSON.stringify(input),
  })
  if (!result.ok) throw new Error(`미리보기 실패 ${id} ${persona} ${preview}: ${result.status}`)
  const schema = id === 'today-fortune' ? todayFortuneResponseSchema : id === 'daily' ? dailyReadingResponseSchema : readingResponseSchema
  const response = schema.parse(await result.json())
  if (response.attempts !== 1 || !provider.calls.length) throw new Error('예시 생성 경로를 확인하세요.')
  const example: Example = { input, calls: provider.calls, response }
  const directory = new URL(`examples/${id}/${persona}/`, out)
  await mkdir(directory, { recursive: true })
  await writeFile(new URL(preview ? 'preview.json' : 'full.json', directory), JSON.stringify(example))
}
await mkdir(new URL('art/', out), { recursive: true })
for (const image of new Set([...books.map(b => b.art), 'hero', 'face'])) {
  await cp(new URL(`yeoul/${image}@2x.webp`, art), new URL(`art/${image}.webp`, out))
}
await cp(new URL('favicon.png', art), new URL('favicon.png', out))
for (const { id } of books) for (const { id: persona } of characters) {
  for (const preview of [true, false]) await generate(id, persona, preview)
}
await writeFile(new URL('catalog.json', out), JSON.stringify({ books, characters } satisfies Catalog))
console.log(`도감 생성 완료 · 풀이 ${books.length}종 · 캐릭터 ${characters.length}명 · 예시 ${books.length * characters.length * 2}개`)
