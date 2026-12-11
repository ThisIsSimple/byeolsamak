/**
 * 도감 예시를 Gemini로 실측한다. 프로덕션 API와 같은 앱(createApp)을 이 프로세스에서 돌리고, 모델 설정은
 * apps/api/wrangler.jsonc의 vars를 그대로 쓴다. 결과는 recorded/에 남아 커밋되고, generate.ts가 도감에 싣는다.
 *
 *   GEMINI_API_KEY=… npx tsx apps/catalog/record.ts            # 없는 것만 실측
 *   GEMINI_API_KEY=… npx tsx apps/catalog/record.ts --repick   # 페르소나를 다시 뽑고 전부 실측
 *   GEMINI_API_KEY=… npx tsx apps/catalog/record.ts --force    # 같은 페르소나로 전부 다시
 *   GEMINI_API_KEY=… npx tsx apps/catalog/record.ts --only santa-gift   # 그 주제(쉼표로 여럿)만. 오늘의 운세 점수는 --only today-score
 *
 * 키는 환경 변수로만 받는다. 파일·로그에 적지 않는다. 한 번 전부 돌리면 약 2,000~3,000원이 든다.
 */
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { CALC_VERSION, ENGINE } from '@byeolsamak/saju-engine'
import { createApp } from '../api/src/api/app.js'
import { issueLiveAccessToken } from '../api/src/auth/live.js'
import { MemoryCache } from '../api/src/cache/memory.js'
import { createReadingProviders } from '../api/src/llm/index.js'
import { priceRatesFromEnv } from '../api/src/llm/pricing.js'
import { PERSONAS, type PersonaId } from '../api/src/reading/personas.js'
import { DAILY_PROMPT_VERSION, PROMPT_VERSION, TODAY_FORTUNE_PROMPT_VERSION, TODAY_SCORE_PROMPT_VERSION } from '../api/src/version.js'
import { loadPersonas, type Persona } from '../../fixtures/load.js'
import {
  CHARACTER_IDS, READING_IDS, RECORDED, inputFor, loadSubject, todayScoreInput,
  type Recording, type Subject, type SubjectPerson,
} from './examples.js'

const args = new Set(process.argv.slice(2))
const force = args.has('--force') || args.has('--repick')
const argv = process.argv.slice(2)
const onlyIndex = argv.indexOf('--only')
const only = onlyIndex >= 0 ? new Set((argv[onlyIndex + 1] ?? '').split(',').map((item) => item.trim()).filter(Boolean)) : null

function wranglerVars(): Record<string, string> {
  const text = readFileSync(new URL('../api/wrangler.jsonc', import.meta.url), 'utf8')
  const json = JSON.parse(text.replace(/^\s*\/\/.*$/gm, '')) as { vars: Record<string, string> }
  return json.vars
}
const env: Record<string, string | undefined> = { ...wranglerVars(), GEMINI_API_KEY: process.env.GEMINI_API_KEY, LLM_PROVIDER: 'gemini' }
if (!env.GEMINI_API_KEY?.trim()) {
  console.error('GEMINI_API_KEY가 없습니다. 실측하지 않습니다.')
  process.exit(1)
}

export const VERSIONS = { CALC_VERSION, ENGINE, PROMPT_VERSION, DAILY_PROMPT_VERSION, TODAY_FORTUNE_PROMPT_VERSION, TODAY_SCORE_PROMPT_VERSION }

/** 2027년 세는나이 15세 이상이고 태어난 시각을 아는 페르소나. 어린 손님은 연애·투자 칸이 바뀌어 예시로 적당하지 않다. */
const adult = (p: Persona) => 2027 - Number(p.input.date.slice(0, 4)) + 1 >= 15
const toPerson = (p: Persona, nickname: string): SubjectPerson => ({
  nickname,
  gender: p.input.gender === 'M' ? 'male' : 'female',
  calendar: p.input.calendar,
  isLeapMonth: p.input.isLeapMonth,
  date: p.input.date,
  time: p.input.time,
  birthplace: { name: p.input.place.name, longitude: p.input.place.lon },
})
const pickOne = <T>(items: T[]): T => items[Math.floor(Math.random() * items.length)]

function pickSubject(): Subject {
  const all = loadPersonas()
  const main = pickOne(all.filter((p) => adult(p) && p.input.time !== null))
  const partner = pickOne(all.filter((p) => adult(p) && p.id !== main.id && p.input.gender !== main.input.gender))
  return {
    pickedAt: new Date().toISOString(),
    fixtures: { main: { id: main.id, title: main.title }, partner: { id: partner.id, title: partner.title } },
    person: toPerson(main, main.input.gender === 'M' ? '해솔' : '별이'),
    partner: toPerson(partner, partner.input.gender === 'M' ? '해솔' : '달이'),
  }
}

await mkdir(RECORDED, { recursive: true })
const subjectFile = new URL('subject.json', RECORDED)
if (args.has('--repick') || !existsSync(subjectFile)) await writeFile(subjectFile, JSON.stringify(pickSubject(), null, 2) + '\n')
const subject = loadSubject()
console.log(`손님: ${subject.fixtures.main.id} ${subject.fixtures.main.title} / 궁합 상대: ${subject.fixtures.partner.id} ${subject.fixtures.partner.title}`)

const { provider, providerForTheme } = createReadingProviders(env)
const signingSecret = crypto.randomUUID() // 이 실행에서만 쓰는 로컬 인증
const app = createApp({
  provider,
  providerForTheme,
  cache: new MemoryCache(),
  rates: priceRatesFromEnv(env),
  deadlineMs: Number(env.READING_DEADLINE_MS) || 45000,
  auth: { signingSecret },
  log: (entry) => {
    if (String(entry.event).includes('invalid') || entry.event === 'internal_error') console.error('  log', entry.event, entry.reason ?? '')
  },
})

interface Task { file: URL; path: string; input: object; clientId: string }
const tasks: Task[] = []
for (const id of READING_IDS) for (const persona of CHARACTER_IDS) for (const preview of [true, false]) {
  if (only && !only.has(id)) continue
  tasks.push({
    file: new URL(`${id}/${persona}/${preview ? 'preview' : 'full'}.json`, RECORDED),
    path: '/v1/readings/' + id,
    input: inputFor(id, persona, preview, subject),
    clientId: PERSONAS[persona as PersonaId].clientIds?.[0] ?? 'catalog',
  })
}
for (const preview of [true, false]) {
  if (only && !only.has('today-score')) continue
  tasks.push({ file: new URL(`today-score/${preview ? 'preview' : 'full'}.json`, RECORDED), path: '/v1/readings/today-score', input: todayScoreInput(preview, subject), clientId: 'catalog' })
}
if (only && tasks.length === 0) {
  console.error(`--only에 맞는 주제가 없습니다: ${[...only].join(', ')}`)
  process.exit(1)
}
const todo = tasks.filter((task) => force || !existsSync(task.file))
console.log(`실측 ${todo.length}건 (전체 ${tasks.length}건)`)

let failed = 0
async function run(task: Task) {
  const { token } = await issueLiveAccessToken(signingSecret, task.clientId, Date.now())
  const started = Date.now()
  const result = await app.request(task.path, {
    method: 'POST',
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify(task.input),
  })
  const wallMs = Date.now() - started
  const response = (await result.json()) as Record<string, unknown>
  const name = task.file.pathname.split('/recorded/')[1]
  if (!result.ok) {
    failed++
    console.error(`✗ ${name} ${result.status} ${JSON.stringify(response.error)}`)
    return
  }
  const recording: Recording = { recordedAt: new Date().toISOString(), versions: VERSIONS, path: task.path, input: task.input, status: result.status, wallMs, response }
  await mkdir(new URL('./', task.file), { recursive: true })
  await writeFile(task.file, JSON.stringify(recording, null, 2) + '\n')
  const usage = response.usage as { estimatedKrw: number } | undefined
  console.log(`✓ ${name} ${wallMs}ms 시도 ${String(response.attempts)} ${usage?.estimatedKrw ?? 0}원`)
}

const queue = [...todo]
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let task = queue.shift(); task; task = queue.shift()) await run(task)
}))
console.log(failed ? `실패 ${failed}건. 다시 실행하면 빠진 것만 실측합니다.` : '실측 완료')
process.exit(failed ? 1 : 0)
