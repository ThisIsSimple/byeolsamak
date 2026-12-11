import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { MemoryCache } from '../cache/memory.js'
import { calculateChart, type Chart } from '@byeolsamak/saju-engine'
import { loadPersonas, toRequest, type Persona } from '../../../../fixtures/load.js'
import { loadDotEnv } from '../env.js'
import { createReadingProviders } from '../llm/index.js'
import { priceRatesFromEnv, type PriceRates } from '../llm/pricing.js'
import type { LlmProvider } from '../llm/types.js'
import { PERSONA_IDS, type PersonaId } from '../reading/personas.js'
import { deadlineFromEnv, generateReading } from '../reading/service.js'
import { readingLength } from '../reading/text.js'
import { caseLatencies, percentile } from './stats.js'
import { THEME_IDS, ratesForTheme, type ThemeId } from '../reading/themes.js'

interface CaseResult {
  provider: LlmProvider['id']
  model: string
  rates: PriceRates
  id: string
  title: string
  theme: string
  preview: boolean
  ok: boolean
  latencyMs: number
  inputTokens: number
  outputTokens: number
  /** 생각 토큰. 출력 단가로 과금되지만 outputTokens에는 들어 있지 않다. */
  thoughtsTokens: number
  estimatedKrw: number
  attempts: number
  /** 손님이 읽는 풀이의 글자 수(intro, 본문, outro). 실패하면 0. */
  chars: number
  error?: string
  /** 검증 실패나 제공자 오류로 다시 받은 이유. */
  retryReasons: string[]
  /** 긴 본편의 조각별 시간과 토큰(reading_part 로그). */
  parts: Array<{ part: string; attempts: number; ms: number; outputTokens: number; thoughtsTokens: number }>
  /** --repeat-cache: 닉네임만 바꿔 다시 불렀을 때의 결과. */
  repeat?: { cache: 'hit' | 'miss' | 'error'; latencyMs: number }
}

loadDotEnv()

const args = process.argv.slice(2)
const limit = numberFlag(args, '--limit')
const themes = themeFlag(args)
const outPath = resolve(flag(args, '--out') ?? 'reports/eval-latest.md')
const dumpPath = flag(args, '--dump')
const repeatCache = args.includes('--repeat-cache')
// --voice santa: 풀이의 목소리(페르소나). 없으면 기본(여울이). 픽스처 페르소나(--personas)와 다르다.
const voice = flag(args, '--voice') as PersonaId | undefined
if (voice && !(PERSONA_IDS as readonly string[]).includes(voice)) {
  console.error(`없는 목소리: ${voice}`)
  process.exit(1)
}
const providerFlag = flag(args, '--provider')
if (providerFlag) process.env.LLM_PROVIDER = providerFlag

const { providerForTheme } = createProviders()
const rates = priceRatesFromEnv(process.env)
// --personas P01,G01: 그 ID의 페르소나만 돌린다. --limit보다 먼저 거른다.
const only = flag(args, '--personas')?.split(',').map((item) => item.trim()).filter(Boolean)
const known = loadPersonas()
const missing = (only ?? []).filter((id) => !known.some((persona) => persona.id === id))
if (missing.length > 0) {
  console.error(`없는 페르소나: ${missing.join(', ')}`)
  process.exit(1)
}
const personas = (only ? known.filter((persona) => only.includes(persona.id)) : known).slice(0, limit ?? undefined)
if (personas.length === 0) {
  console.error('픽스처 페르소나가 없습니다.')
  process.exit(1)
}

const cases = buildCases(personas, themes)
const results: CaseResult[] = []
const cache = new MemoryCache()
const started = Date.now()

const dump: Array<{ id: string; theme: string; preview: boolean; outcome?: unknown; error?: string }> = []
const deadlineMs = deadlineFromEnv(process.env.READING_DEADLINE_MS)

for (const item of cases) {
  const caseStarted = Date.now()
  const retryReasons: string[] = []
  const parts: CaseResult['parts'] = []
  const log = (entry: Record<string, unknown>) => {
    if (entry.event === 'reading_part') {
      parts.push({
        part: String(entry.part),
        attempts: Number(entry.attempts),
        ms: Number(entry.ms),
        outputTokens: Number(entry.outputTokens),
        thoughtsTokens: Number(entry.thoughtsTokens),
      })
    }
    if (entry.event === 'reading_invalid') retryReasons.push(`${entry.part ? `[${entry.part}] ` : ''}${entry.reason}`)
    if (entry.event === 'llm_error') retryReasons.push(`${entry.kind}${entry.status ? ` ${entry.status}` : ''}`)
    if (entry.event === 'reading_retry_skipped') retryReasons.push('남은 시간이 모자라 재시도하지 않음')
  }
  const provider = providerForTheme(item.theme)
  const caseRates = ratesForTheme(item.theme, rates)
  const call = (charts: Chart[]) =>
    generateReading({
      theme: item.theme,
      preview: item.preview,
      ...(voice ? { persona: voice } : {}),
      charts,
      provider,
      cache,
      ttlSeconds: 3600,
      rates: caseRates,
      deadlineMs,
      log,
    })
  let result: CaseResult
  try {
    const outcome = await call(item.charts)
    result = {
      provider: provider.id, model: provider.model, rates: caseRates,
      id: item.id,
      title: item.title,
      theme: item.theme,
      preview: item.preview,
      ok: true,
      latencyMs: Date.now() - caseStarted,
      inputTokens: outcome.usage.inputTokens,
      outputTokens: outcome.usage.outputTokens,
      thoughtsTokens: outcome.usage.thoughtsTokens,
      estimatedKrw: outcome.usage.estimatedKrw,
      attempts: outcome.attempts,
      chars: readingLength(outcome.reading),
      retryReasons,
      parts,
    }
    dump.push({ id: item.id, theme: item.theme, preview: item.preview, outcome })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    result = {
      provider: provider.id, model: provider.model, rates: caseRates,
      id: item.id,
      title: item.title,
      theme: item.theme,
      preview: item.preview,
      ok: false,
      latencyMs: Date.now() - caseStarted,
      inputTokens: 0,
      outputTokens: 0,
      thoughtsTokens: 0,
      estimatedKrw: 0,
      attempts: 2,
      chars: 0,
      error: message,
      retryReasons,
      parts,
    }
    dump.push({ id: item.id, theme: item.theme, preview: item.preview, error: message })
  }
  if (repeatCache && result.ok) {
    // 같은 명식을 닉네임만 바꿔 다시 부른다. 캐시 키에 닉네임이 없으면 hit이다.
    const again = Date.now()
    try {
      const outcome = await call(item.charts.map((chart) => ({ ...chart, nickname: `${chart.nickname}-다시` })))
      result.repeat = { cache: outcome.cache, latencyMs: Date.now() - again }
    } catch {
      result.repeat = { cache: 'error', latencyMs: Date.now() - again }
    }
  }
  results.push(result)
  process.stdout.write(result.ok ? '.' : 'x')
}
process.stdout.write('\n')

const providerNames = [...new Set(results.map(item => item.provider))].join(', ')
const modelNames = [...new Set(results.map(item => item.model))].join(', ')
const report = renderReport({
  providerNames, modelNames,
  rates,
  results,
  elapsedMs: Date.now() - started,
  personaCount: personas.length,
  themes,
})
mkdirSync(dirname(outPath), { recursive: true })
writeFileSync(outPath, report, 'utf8')
writeFileSync(outPath.replace(/\.md$/, '.json'), JSON.stringify({ provider: providerNames, model: modelNames, results }, null, 2), 'utf8')
if (dumpPath) {
  // 실제 출력 전문. 닉네임은 픽스처 id(G01 등)이고 개인 정보가 아니다.
  const target = resolve(dumpPath)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, JSON.stringify(dump, null, 2), 'utf8')
}
const failed = results.filter((item) => !item.ok).length
const repeatMisses = results.filter((item) => item.repeat && item.repeat.cache !== 'hit').length
console.log(
  `${outPath} (${results.length - failed}/${results.length} passed, provider=${providerNames}${repeatCache ? `, 캐시 재호출 hit ${results.filter((item) => item.repeat?.cache === 'hit').length}/${results.filter((item) => item.repeat).length}` : ''})`,
)
process.exit(failed === 0 && repeatMisses === 0 ? 0 : 1)

function createProviders() {
  const forced = process.env.LLM_PROVIDER?.trim()
  const key = process.env.GEMINI_API_KEY?.trim()
  if (forced === 'gemini' && !key) {
    console.error('LLM_PROVIDER=gemini 인데 GEMINI_API_KEY가 없습니다. 키 없이 숫자를 만들지 않습니다.')
    process.exit(1)
  }
  return createReadingProviders(process.env)
}

function buildCases(list: Persona[], selected: ThemeId[]) {
  const charts = new Map<string, Chart>()
  const chartFor = (persona: Persona) => {
    const cached = charts.get(persona.id)
    if (cached) return cached
    const chart = calculateChart(toRequest(persona))
    charts.set(persona.id, chart)
    return chart
  }
  const cases: Array<{ id: string; title: string; theme: ThemeId | 'compatibility'; preview: boolean; charts: Chart[] }> = []
  for (const persona of list) {
    // 화면이 먼저 부르는 것은 미리보기다. 주제마다 본편과 미리보기를 둘 다 본다.
    for (const theme of selected) {
      for (const preview of [false, true]) {
        cases.push({ id: persona.id, title: persona.title, theme, preview, charts: [chartFor(persona)] })
      }
    }
  }
  if (list.length >= 2) {
    for (const preview of [false, true]) {
      cases.push({
        id: `${list[0].id}+${list[1].id}`,
        title: '궁합',
        theme: 'compatibility',
        preview,
        charts: [chartFor(list[0]), chartFor(list[1])],
      })
    }
  }
  return cases
}

function renderReport(input: {
  providerNames: string
  modelNames: string
  rates: PriceRates
  results: CaseResult[]
  elapsedMs: number
  personaCount: number
  themes: ThemeId[]
}): string {
  const passed = input.results.filter((item) => item.ok)
  const failed = input.results.filter((item) => !item.ok)
  const latencies = caseLatencies(input.results)
  const inputTokens = sum(input.results.map((item) => item.inputTokens))
  const outputTokens = sum(input.results.map((item) => item.outputTokens))
  const thoughtsTokens = sum(input.results.map((item) => item.thoughtsTokens))
  const main = caseLatencies(input.results.filter((item) => !item.preview))
  const previews = caseLatencies(input.results.filter((item) => item.preview))
  const retried = input.results.filter((item) => item.retryReasons.length > 0)
  const repeats = input.results.flatMap((item) => (item.repeat ? [item.repeat] : []))
  const krw = Math.round(sum(input.results.map((item) => item.estimatedKrw)) * 100) / 100
  const mixed = input.results.some(r => r.provider === 'mock') && input.results.some(r => r.provider === 'gemini')
  const live = input.results.every(r => r.provider === 'gemini')
  const banner = mixed
    ? '> Gemini 실측과 mock 추정이 함께 있습니다. 케이스 표에 사용한 모델을 표시합니다.'
    : live
    ? '> Gemini 호출 실측입니다. 원화는 응답의 토큰 수에 아래 단가와 USD_KRW를 곱한 추정치이며, 청구서가 아닙니다.'
    : '> 제공자는 mock 입니다. Gemini를 호출하지 않았습니다. 토큰은 글자 수 ÷ 2로 추정한 값이고, 원화는 그 추정에 단가를 곱한 값입니다. 실측이 아닙니다.'
  const lines = [
    '# 별사막 eval',
    '',
    banner,
    '',
    `- 실행: ${new Date().toISOString()}`,
    `- provider: ${input.providerNames}`,
    `- model: ${input.modelNames}`,
    `- 페르소나: ${input.personaCount}`,
    `- 주제: ${input.themes.join(', ')}`,
    `- 케이스: ${input.results.length} (주제마다 본편과 미리보기, 궁합 1쌍의 본편과 미리보기)`,
    `- 통과: ${passed.length} / ${input.results.length}`,
    `- 총 시간: ${input.elapsedMs} ms`,
    `- 지연 p50 / p95 / max: ${percentile(latencies, 0.5)} / ${percentile(latencies, 0.95)} / ${latencies.at(-1) ?? 0} ms (통과와 실패를 모두 포함)`,
    `- 본편 지연 p50 / p95: ${percentile(main, 0.5)} / ${percentile(main, 0.95)} ms (${main.length}건)`,
    `- 미리보기 지연 p50 / p95: ${percentile(previews, 0.5)} / ${percentile(previews, 0.95)} ms (${previews.length}건)`,
    ...lengthLines(input.results),
    ...partLines(input.results),
    `- 토큰 입력 / 출력 / 생각: ${inputTokens} / ${outputTokens} / ${thoughtsTokens} (생각 토큰은 출력 단가로 과금, 출력 토큰에는 들어 있지 않음)`,
    `- 재시도한 케이스: ${retried.length} / ${input.results.length}`,
    ...(repeats.length > 0
      ? [
          `- 캐시 재호출(닉네임만 바꿈): hit ${repeats.filter((item) => item.cache === 'hit').length} / ${repeats.length}, 지연 p50 ${percentile(repeats.map((item) => item.latencyMs).sort((a, b) => a - b), 0.5)} ms`,
        ]
      : []),
    `- 추정 원화: ${krw} KRW`,
    `- 기본 단가(테마 지정 단가는 JSON의 케이스별 rates): 입력 $${input.rates.inputUsdPerMtok}/1M, 출력 $${input.rates.outputUsdPerMtok}/1M, 1 USD = ${input.rates.usdKrw} KRW`,
    '',
    '검사: 출력 JSON 스키마, factLine이 계산값과 일치, 본문의 한자 간지가 차트 허용 목록 안, `오행 목 N 화 N 토 N 금 N 수 N` 개수 일치, 미성년 표현, 절입 경계 안내, 겁주는 예언·단정과 해요체, 기본 풀이의 쉬운 말(본문의 한자와 사주 용어, 근거 줄의 간지). 기둥은 모델이 계산하지 않고 만세력 결과만 전달합니다.',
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
  lines.push('## 재시도', '')
  if (retried.length === 0) lines.push('없음.', '')
  else {
    lines.push('| 케이스 | 주제 | preview | 이유 |', '| --- | --- | --- | --- |')
    for (const item of retried) {
      lines.push(`| ${item.id} | ${item.theme} | ${item.preview} | ${item.retryReasons.join(' / ').replaceAll('|', '¦')} |`)
    }
    lines.push('')
  }
  lines.push(
    '## 케이스',
    '',
    '| 케이스 | 주제 | 모델 | preview | 결과 | 시도 | ms | 글자 수 | 입력 토큰 | 출력 토큰 | 생각 토큰 | KRW | 캐시 재호출 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  )
  for (const item of input.results) {
    lines.push(
      `| ${item.id} ${item.title} | ${item.theme} | ${item.model} | ${item.preview} | ${item.ok ? '통과' : '실패'} | ${item.attempts} | ${item.latencyMs} | ${item.chars} | ${item.inputTokens} | ${item.outputTokens} | ${item.thoughtsTokens} | ${item.estimatedKrw} | ${item.repeat ? `${item.repeat.cache} ${item.repeat.latencyMs}ms` : '-'} |`,
    )
  }
  lines.push('')
  return lines.join('\n')
}

/** 주제별 본편의 글자 수. 길게 읽어 준다는 약속을 숫자로 본다. */
function lengthLines(results: CaseResult[]): string[] {
  const themes = [...new Set(results.map((item) => item.theme))]
  return themes.flatMap((theme) => {
    const chars = results
      .filter((item) => item.theme === theme && !item.preview && item.ok)
      .map((item) => item.chars)
      .sort((a, b) => a - b)
    if (chars.length === 0) return []
    return [`- 본편 글자 수 ${theme}: 최소 ${chars[0]} / 중앙값 ${percentile(chars, 0.5)} / 최대 ${chars.at(-1)} (${chars.length}건)`]
  })
}

/** 긴 본편의 조각별 시간과 출력+생각 토큰. 조각은 동시에 돌므로 가장 느린 조각이 본편의 지연이다. */
function partLines(results: CaseResult[]): string[] {
  const all = results.flatMap((item) => item.parts)
  return [...new Set(all.map((item) => item.part))].map((part) => {
    const mine = all.filter((item) => item.part === part)
    const ms = mine.map((item) => item.ms).sort((a, b) => a - b)
    const tokens = mine.map((item) => item.outputTokens + item.thoughtsTokens).sort((a, b) => a - b)
    return `- 조각 ${part}: 지연 p50 / max ${percentile(ms, 0.5)} / ${ms.at(-1)} ms, 출력+생각 토큰 p50 / max ${percentile(tokens, 0.5)} / ${tokens.at(-1)}, 재시도 ${mine.filter((item) => item.attempts > 1).length} / ${mine.length}`
  })
}

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0)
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
