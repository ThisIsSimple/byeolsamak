import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { MemoryCache } from '../cache/memory.js'
import { calculateChart, type BirthRequest, type Chart } from '../calc/chart.js'
import { loadDotEnv } from '../env.js'
import { createProviderFromEnv } from '../llm/index.js'
import { priceRatesFromEnv, type PriceRates } from '../llm/pricing.js'
import type { LlmProvider } from '../llm/types.js'
import { generateReading } from '../reading/service.js'
import { THEME_IDS, type ThemeId } from '../reading/themes.js'

interface PersonaFile {
  personas: Array<{
    id: string
    title: string
    input: {
      calendar: 'solar' | 'lunar'
      isLeapMonth: boolean
      gender: 'M' | 'F'
      date: string
      time: string | null
      place: { name: string; lon: number }
    }
  }>
}

interface CaseResult {
  id: string
  title: string
  theme: string
  preview: boolean
  ok: boolean
  latencyMs: number
  inputTokens: number
  outputTokens: number
  estimatedKrw: number
  attempts: number
  error?: string
}

loadDotEnv()

const args = process.argv.slice(2)
const limit = numberFlag(args, '--limit')
const themes = themeFlag(args)
const outPath = resolve(flag(args, '--out') ?? 'reports/eval-latest.md')
const providerFlag = flag(args, '--provider')
if (providerFlag) process.env.LLM_PROVIDER = providerFlag

const provider = createProvider()
const rates = priceRatesFromEnv(process.env)
const personas = loadPersonas().slice(0, limit ?? undefined)
if (personas.length === 0) {
  console.error('픽스처 페르소나가 없습니다.')
  process.exit(1)
}

const cases = buildCases(personas, themes)
const results: CaseResult[] = []
const cache = new MemoryCache()
const started = Date.now()

for (const item of cases) {
  const caseStarted = Date.now()
  try {
    const outcome = await generateReading({
      theme: item.theme,
      preview: item.preview,
      charts: item.charts,
      provider,
      cache,
      ttlSeconds: 60,
      rates,
    })
    results.push({
      id: item.id,
      title: item.title,
      theme: item.theme,
      preview: item.preview,
      ok: true,
      latencyMs: Date.now() - caseStarted,
      inputTokens: outcome.usage.inputTokens,
      outputTokens: outcome.usage.outputTokens,
      estimatedKrw: outcome.usage.estimatedKrw,
      attempts: outcome.attempts,
    })
  } catch (error) {
    results.push({
      id: item.id,
      title: item.title,
      theme: item.theme,
      preview: item.preview,
      ok: false,
      latencyMs: Date.now() - caseStarted,
      inputTokens: 0,
      outputTokens: 0,
      estimatedKrw: 0,
      attempts: 2,
      error: error instanceof Error ? error.message : String(error),
    })
  }
  process.stdout.write(results[results.length - 1].ok ? '.' : 'x')
}
process.stdout.write('\n')

const report = renderReport({
  provider,
  rates,
  results,
  elapsedMs: Date.now() - started,
  personaCount: personas.length,
  themes,
})
mkdirSync(dirname(outPath), { recursive: true })
writeFileSync(outPath, report, 'utf8')
writeFileSync(outPath.replace(/\.md$/, '.json'), JSON.stringify({ provider: provider.id, model: provider.model, results }, null, 2), 'utf8')
const failed = results.filter((item) => !item.ok).length
console.log(`${outPath} (${results.length - failed}/${results.length} passed, provider=${provider.id})`)
process.exit(failed === 0 ? 0 : 1)

function createProvider(): LlmProvider {
  const forced = process.env.LLM_PROVIDER?.trim()
  const key = process.env.GEMINI_API_KEY?.trim()
  if (forced === 'gemini' && !key) {
    console.error('LLM_PROVIDER=gemini 인데 GEMINI_API_KEY가 없습니다. 키 없이 숫자를 만들지 않습니다.')
    process.exit(1)
  }
  return createProviderFromEnv(process.env)
}

function loadPersonas(): PersonaFile['personas'] {
  const file = JSON.parse(readFileSync(resolve('fixtures/personas.json'), 'utf8')) as PersonaFile
  return file.personas
}

function toRequest(persona: PersonaFile['personas'][number]): BirthRequest {
  return {
    nickname: persona.id,
    gender: persona.input.gender === 'M' ? 'male' : 'female',
    calendar: persona.input.calendar,
    isLeapMonth: persona.input.isLeapMonth,
    date: persona.input.date,
    time: persona.input.time,
    birthplace: { name: persona.input.place.name, longitude: persona.input.place.lon },
  }
}

function buildCases(list: PersonaFile['personas'], selected: ThemeId[]) {
  const charts = new Map<string, Chart>()
  const chartFor = (persona: PersonaFile['personas'][number]) => {
    const cached = charts.get(persona.id)
    if (cached) return cached
    const chart = calculateChart(toRequest(persona))
    charts.set(persona.id, chart)
    return chart
  }
  const cases: Array<{ id: string; title: string; theme: ThemeId | 'compatibility'; preview: boolean; charts: Chart[] }> = []
  for (const persona of list) {
    for (const theme of selected) {
      cases.push({
        id: persona.id,
        title: persona.title,
        theme,
        preview: false,
        charts: [chartFor(persona)],
      })
    }
    if (selected.includes('new-year-2027')) {
      cases.push({
        id: persona.id,
        title: persona.title,
        theme: 'new-year-2027',
        preview: true,
        charts: [chartFor(persona)],
      })
    }
  }
  if (list.length >= 2) {
    cases.push({
      id: `${list[0].id}+${list[1].id}`,
      title: '궁합',
      theme: 'compatibility',
      preview: false,
      charts: [chartFor(list[0]), chartFor(list[1])],
    })
  }
  return cases
}

function renderReport(input: {
  provider: LlmProvider
  rates: PriceRates
  results: CaseResult[]
  elapsedMs: number
  personaCount: number
  themes: ThemeId[]
}): string {
  const passed = input.results.filter((item) => item.ok)
  const failed = input.results.filter((item) => !item.ok)
  const latencies = passed.map((item) => item.latencyMs).sort((a, b) => a - b)
  const inputTokens = sum(input.results.map((item) => item.inputTokens))
  const outputTokens = sum(input.results.map((item) => item.outputTokens))
  const krw = Math.round(sum(input.results.map((item) => item.estimatedKrw)) * 100) / 100
  const live = input.provider.id === 'gemini'
  const banner = live
    ? '> Gemini 호출 실측입니다. 원화는 응답의 토큰 수에 아래 단가와 USD_KRW를 곱한 추정치이며, 청구서가 아닙니다.'
    : '> 제공자는 mock 입니다. Gemini를 호출하지 않았습니다. 토큰은 글자 수 ÷ 2로 추정한 값이고, 원화는 그 추정에 단가를 곱한 값입니다. 실측이 아닙니다.'
  const lines = [
    '# 별사막 eval',
    '',
    banner,
    '',
    `- 실행: ${new Date().toISOString()}`,
    `- provider: ${input.provider.id}`,
    `- model: ${input.provider.model}`,
    `- 페르소나: ${input.personaCount}`,
    `- 주제: ${input.themes.join(', ')}`,
    `- 케이스: ${input.results.length} (본편 + 2027 신년 preview + 궁합 1쌍)`,
    `- 통과: ${passed.length} / ${input.results.length}`,
    `- 총 시간: ${input.elapsedMs} ms`,
    `- 지연 p50 / p95 / max: ${pct(latencies, 0.5)} / ${pct(latencies, 0.95)} / ${latencies.at(-1) ?? 0} ms`,
    `- 토큰 입력 / 출력: ${inputTokens} / ${outputTokens}`,
    `- 추정 원화: ${krw} KRW`,
    `- 단가: 입력 $${input.rates.inputUsdPerMtok}/1M, 출력 $${input.rates.outputUsdPerMtok}/1M, 1 USD = ${input.rates.usdKrw} KRW`,
    '',
    '검사: 출력 JSON 스키마, factLine이 계산값과 일치, 본문의 한자 간지가 차트 허용 목록 안, `오행 목 N 화 N 토 N 금 N 수 N` 개수 일치. 기둥은 모델이 계산하지 않고 만세력 결과만 전달합니다.',
    '',
    '## 실패',
    '',
  ]
  if (failed.length === 0) lines.push('없음.', '')
  else {
    lines.push('| 케이스 | 주제 | preview | 오류 |', '| --- | --- | --- | --- |')
    for (const item of failed) {
      lines.push(`| ${item.id} | ${item.theme} | ${item.preview} | ${item.error ?? ''} |`)
    }
    lines.push('')
  }
  lines.push('## 케이스', '', '| 케이스 | 주제 | preview | 결과 | 시도 | ms | 입력 토큰 | 출력 토큰 | KRW |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- |')
  for (const item of input.results) {
    lines.push(
      `| ${item.id} ${item.title} | ${item.theme} | ${item.preview} | ${item.ok ? '통과' : '실패'} | ${item.attempts} | ${item.latencyMs} | ${item.inputTokens} | ${item.outputTokens} | ${item.estimatedKrw} |`,
    )
  }
  lines.push('')
  return lines.join('\n')
}

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0)
}

function pct(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))
  return sorted[index]
}

function flag(args: string[], name: string): string | undefined {
  const index = args.indexOf(name)
  if (index < 0 || index + 1 >= args.length) return undefined
  return args[index + 1]
}

function numberFlag(args: string[], name: string): number | undefined {
  const value = flag(args, name)
  if (value === undefined) return undefined
  const parsed = Number(value)
  if (!Number.isInteger(parsed) || parsed <= 0) {
    console.error(`${name} 는 양의 정수여야 합니다.`)
    process.exit(1)
  }
  return parsed
}

function themeFlag(args: string[]): ThemeId[] {
  const value = flag(args, '--themes')
  if (!value) return [...THEME_IDS]
  const selected = value.split(',').map((item) => item.trim())
  const unknown = selected.filter((item) => !(THEME_IDS as readonly string[]).includes(item))
  if (unknown.length > 0) {
    console.error(`없는 주제: ${unknown.join(', ')}`)
    process.exit(1)
  }
  return selected as ThemeId[]
}
