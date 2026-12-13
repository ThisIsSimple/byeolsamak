import { generateTodayFortune, type TodayInflight } from '../reading/today-service.js'
import {
  API_PREFIX,
  TODAY_FORTUNE,
  todayFortuneBodySchema,
  type TodayFortuneResponse,
  LEGACY_API_PREFIX,
  compatibilityBodySchema,
  dailyBodySchema,
  manseBodySchema,
  readingBodySchema,
  todayScoreBodySchema,
  type ChartView,
  type DailyChartView,
  type DailyReadingResponse,
  type ErrorResponse,
  type GlossaryResponse,
  type ManseResponse,
  type ReadingResponse,
  type TodayScoreResponse,
} from '@byeolsamak/contracts'
import {
  ChartError,
  calculateChart,
  calculateDailyChart,
  calculateManse,
  calculatePair,
  calculateToday,
  type BirthRequest,
  type CalcOptions,
  type Chart,
  type DailyChart,
  type Pair,
} from '@byeolsamak/saju-engine'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import type { ReadingCache } from '../cache/memory.js'
import { DEFAULT_CACHE_TTL_SECONDS } from '../llm/index.js'
import { priceRatesFromEnv, type PriceRates } from '../llm/pricing.js'
import type { LlmProvider } from '../llm/types.js'
import { readingIsMinor } from '../reading/age.js'
import { DAILY_THEME, DAILY_TITLE, dailyBirthRequest } from '../reading/daily.js'
import { generateDailyReading, type DailyInflightMap } from '../reading/daily-service.js'
import { UNKNOWN_PERSONA, listPersonas, personaWritesLong, resolvePersona } from '../reading/personas.js'
import { ReadingError, defaultLog, generateReading, type GenerateArgs, type InflightMap, type LogFn, type ReadingOutcome } from '../reading/service.js'
import { THEMES, publicThemes, isThemeId, outlineOf, ratesForTheme, type ReadingId } from '../reading/themes.js'
import { GLOSSARY, GLOSSARY_GROUPS, GLOSSARY_GROUP_TITLES, GLOSSARY_VERSION } from '../content/glossary.js'
import { TODAY_SCORE_THEME, TODAY_SCORE_TITLE, todayScoreFactsOf } from '../today-score/today-score.js'
import { generateTodayScoreReading, type TodayScoreInflightMap } from '../today-score/today-score-service.js'
import { installLiveAuth, type LiveAuthOptions } from './auth.js'
import { DEFAULT_CORS_ORIGINS } from './cors.js'
import { inputError } from './input.js'
import { fortuneView, koreanToday, manseView } from './views.js'

export interface AppDeps {
  provider: LlmProvider
  providerForTheme?: (id: ReadingId) => LlmProvider
  cache: ReadingCache
  ttlSeconds?: number
  rates?: PriceRates
  /** 브라우저에서 이 API를 부를 수 있는 출처. 기본값은 DEFAULT_CORS_ORIGINS. `*`는 받지 않는다. */
  corsOrigins?: readonly string[]
  /** 풀이 한 건의 전체 시한(ms). 기본 45000. 넘으면 504 upstream_timeout. */
  deadlineMs?: number
  /** 응답에 싣지 않는 진단 로그. 기본은 console.error. */
  log?: LogFn
  /**
   * 키 → 토큰 → Bearer 인증(api/auth.ts). 프로덕션 Worker(index.ts)는 늘 넣는다. 시크릿이 비어 있으면 닫힌다(503).
   * 빼면 인증 없이 열린다. 로컬 Node 개발 서버(node.ts)에서 시크릿을 두지 않았을 때만 그렇게 쓴다.
   */
  auth?: Omit<LiveAuthOptions, 'log'>
}

/** 요청마다 서버가 만드는 ID. 응답 본문과 x-request-id 헤더, 로그에 같은 값이 들어간다. */
type AppEnv = { Variables: { requestId: string } }
type RequestContext = { get: (key: 'requestId') => string; json: (body: unknown, status?: number) => Response }

export function createApp(deps: AppDeps) {
  const app = new Hono<AppEnv>()
  const api = new Hono<AppEnv>()
  const ttlSeconds = deps.ttlSeconds ?? DEFAULT_CACHE_TTL_SECONDS
  const rates = deps.rates ?? priceRatesFromEnv({})
  const sample = deps.provider.id === 'mock'
  const log = deps.log ?? defaultLog
  // 같은 키로 동시에 들어온 요청은 이 isolate 안에서 한 번만 생성한다.
  const inflight: InflightMap = new Map()
  const todayInflight: TodayInflight = new Map()
  const dailyInflight: DailyInflightMap = new Map()
  const todayScoreInflight: TodayScoreInflightMap = new Map()
  const shared = (id: ReadingId) => ({
    provider: deps.providerForTheme?.(id) ?? deps.provider,
    cache: deps.cache,
    ttlSeconds,
    rates: ratesForTheme(id, rates),
    deadlineMs: deps.deadlineMs,
    inflight,
  })
  /** 오류 본문. 무엇이 틀렸는지와 요청 ID만 싣는다. 받은 값은 되풀이하지 않는다. */
  const errorJson = (c: RequestContext, status: number, code: string, message: string): Response => {
    const body: ErrorResponse = { error: { code, message }, requestId: c.get('requestId') }
    return c.json(body, status)
  }
  /** 로그에는 요청 ID를 붙인다. 닉네임, 생년월일, 시간, 출생지는 로그에 쓰지 않는다. */
  const logFor = (c: RequestContext): LogFn => {
    const requestId = c.get('requestId')
    return (entry) => log({ requestId, ...entry })
  }
  const fail = (c: RequestContext, error: unknown): Response => {
    // 엔진의 message에는 걸린 날짜가 들어갈 수 있다. 밖으로는 publicMessage만 낸다.
    if (error instanceof ChartError) return errorJson(c, 400, error.code, error.publicMessage)
    if (error instanceof ReadingError) return errorJson(c, error.status, error.code, error.message)
    // 내부 오류 문장은 응답에 싣지 않는다. 로그에도 숫자는 가려서 남긴다(날짜나 시각이 섞여 있을 수 있다).
    logFor(c)({
      event: 'internal_error',
      name: error instanceof Error ? error.name : typeof error,
      message: (error instanceof Error ? error.message : String(error)).replace(/\d/g, '#'),
    })
    return errorJson(c, 500, 'internal', '풀이를 만들지 못했습니다. 잠시 뒤 다시 시도해 주세요.')
  }

  app.use('*', async (c, next) => {
    // 부른 쪽이 준 값을 쓰지 않는다. 그 값에 회원 번호 같은 개인 정보가 실려 올 수 있다.
    const requestId = crypto.randomUUID()
    c.set('requestId', requestId)
    await next()
    c.res.headers.set('x-request-id', requestId)
  })

  // 허용 목록에 있는 출처에만 CORS 헤더를 붙인다. 그 밖의 출처와 Origin 없는 호출(서버 간, curl)은
  // 미들웨어를 건너뛰므로 헤더가 하나도 붙지 않는다. 쿠키를 쓰지 않으므로 credentials는 켜지 않는다.
  const allowed = new Set((deps.corsOrigins ?? DEFAULT_CORS_ORIGINS).filter((origin) => origin !== '*'))
  const allowCors = cors({
    origin: (origin) => (allowed.has(origin) ? origin : null),
    allowMethods: ['GET', 'POST', 'OPTIONS'],
    allowHeaders: ['content-type', 'authorization'],
    exposeHeaders: ['x-request-id'],
    maxAge: 86400,
  })
  app.use('*', async (c, next) => {
    const origin = c.req.header('origin')
    if (!origin || !allowed.has(origin)) return next()
    return allowCors(c, next)
  })

  // 인증 미들웨어는 라우트보다 먼저 걸어야 앞에 선다. health는 열어 둔다.
  // 인증이 없는 로컬 개발 서버에서는 clientId가 없다. 공개 페르소나만 쓸 수 있다.
  const clientIdOf = deps.auth ? installLiveAuth(api, { ...deps.auth, log: (entry) => log(entry) }).clientIdOf : () => null

  api.get('/health', (c) =>
    c.json({
      ok: true,
      service: 'byeolsamak',
      provider: deps.provider.id,
      model: deps.provider.model,
      sample,
      ...(deps.auth ? { auth: { tokenEndpoint: `${API_PREFIX}/auth/token` } } : {}),
    }),
  )

  api.get('/themes', (c) =>
    c.json({
      themes: publicThemes,
      compatibility: { path: `${API_PREFIX}/readings/compatibility`, title: '궁합', priceWon: 990 },
      preview: { priceWon: 0 },
    }),
  )

  // 부른 클라이언트가 쓸 수 있는 페르소나만 돌려준다. 인증은 /themes와 같다.
  api.get('/personas', (c) => c.json({ personas: listPersonas(clientIdOf(c)) }))

  api.post('/readings/compatibility', async (c) => {
    const json = await readJson(c)
    if (!json.ok) return errorJson(c, 400, 'invalid_json', 'JSON 본문이 아닙니다.')
    const parsed = compatibilityBodySchema.safeParse(json.value)
    if (!parsed.success) return errorJson(c, 400, 'invalid_input', inputError(parsed.error))
    const persona = resolvePersona(parsed.data.persona, clientIdOf(c))
    if (!persona.ok) return errorJson(c, 400, UNKNOWN_PERSONA.code, UNKNOWN_PERSONA.message)
    try {
      const options = parsed.data.options
      const charts = [
        chartFrom(parsed.data.personA, options),
        chartFrom(parsed.data.personB, options),
      ]
      const outcome = await generateReading({
        ...shared('compatibility'),
        log: logFor(c),
        keepAlive: keepAliveOf(c),
        theme: 'compatibility',
        preview: parsed.data.preview === true,
        charts,
        persona: persona.id,
        relationship: parsed.data.relationship,
      })
      return c.json(toResponse(outcome, c.get('requestId'), persona.requested, calculatePair(charts[0], charts[1])))
    } catch (error) {
      return fail(c, error)
    }
  })

  // 일일 풀이. 주제가 아니라 따로 둔 경로다(THEME_IDS와 GET /themes에 없다). `/readings/:theme`보다 먼저 등록한다.
  api.post(`/readings/${DAILY_THEME}`, async (c) => {
    const json = await readJson(c)
    if (!json.ok) return errorJson(c, 400, 'invalid_json', 'JSON 본문이 아닙니다.')
    const parsed = dailyBodySchema.safeParse(json.value)
    if (!parsed.success) return errorJson(c, 400, 'invalid_input', inputError(parsed.error))
    const persona = resolvePersona(parsed.data.persona, clientIdOf(c))
    if (!persona.ok) return errorJson(c, 400, UNKNOWN_PERSONA.code, UNKNOWN_PERSONA.message)
    try {
      // 그날의 일진과 원국은 여기서 계산한다. 없는 날짜, 범위 밖, 없는 음력 날짜는 모델을 부르기 전에 400 invalid_chart다.
      const today = calculateToday(parsed.data.on)
      const chart = calculateDailyChart(dailyBirthRequest(parsed.data.person), parsed.data.options ?? {})
      const outcome = await generateDailyReading({
        ...shared(DAILY_THEME),
        log: logFor(c),
        inflight: dailyInflight,
        on: parsed.data.on,
        preview: parsed.data.preview === true,
        chart,
        today,
        persona: persona.id,
      })
      const body: DailyReadingResponse = {
        requestId: c.get('requestId'),
        theme: outcome.theme,
        title: DAILY_TITLE,
        on: outcome.on,
        preview: outcome.preview,
        ...(persona.requested ? { persona: outcome.persona } : {}),
        cache: outcome.cache,
        attempts: outcome.attempts,
        provider: outcome.provider,
        model: outcome.model,
        sample: outcome.provider === 'mock',
        charts: [dailyChartView(outcome.chart)],
        today: outcome.today,
        reading: outcome.reading,
        usage: outcome.usage,
      }
      return c.json(body)
    } catch (error) {
      return fail(c, error)
    }
  })

  // 오늘의 운세 점수. 점수·시간대·흐름·행운 항목은 엔진이, 문장은 모델이 쓴다. 미리보기는 모델을 부르지 않는다.
  api.post(`/readings/${TODAY_SCORE_THEME}`, async (c) => {
    const json = await readJson(c)
    if (!json.ok) return errorJson(c, 400, 'invalid_json', 'JSON 본문이 아닙니다.')
    const parsed = todayScoreBodySchema.safeParse(json.value)
    if (!parsed.success) return errorJson(c, 400, 'invalid_input', inputError(parsed.error))
    try {
      const { on } = parsed.data
      const today = calculateToday(on)
      const chart = calculateDailyChart(dailyBirthRequest(parsed.data.person), parsed.data.options ?? {})
      const facts = todayScoreFactsOf(chart, on)
      const outcome = await generateTodayScoreReading({
        // 오늘의 운세 점수는 주제가 아니라 일일 풀이와 같은 모델 설정을 쓴다(READING_SETTINGS.daily).
        ...shared('daily'),
        log: logFor(c),
        inflight: todayScoreInflight,
        on,
        preview: parsed.data.preview === true,
        facts,
      })
      const body: TodayScoreResponse = {
        requestId: c.get('requestId'),
        theme: TODAY_SCORE_THEME,
        title: TODAY_SCORE_TITLE,
        on,
        preview: parsed.data.preview === true,
        cache: outcome.cache,
        attempts: outcome.attempts,
        provider: outcome.provider,
        model: outcome.model,
        sample: outcome.provider === 'mock',
        charts: [dailyChartView(chart)],
        today,
        fortune: fortuneView(facts.fortune),
        lucky: facts.lucky,
        ...(outcome.reading ? { reading: outcome.reading } : {}),
        usage: outcome.usage,
      }
      return c.json(body)
    } catch (error) {
      return fail(c, error)
    }
  })

  api.post(`/readings/${TODAY_FORTUNE.id}`, async (c) => {
    const json = await readJson(c)
    if (!json.ok) return errorJson(c, 400, 'invalid_json', 'JSON 본문이 아닙니다.')
    const parsed = todayFortuneBodySchema.safeParse(json.value)
    if (!parsed.success) return errorJson(c, 400, 'invalid_input', inputError(parsed.error))
    const persona = resolvePersona(parsed.data.persona, clientIdOf(c))
    if (!persona.ok) return errorJson(c, 400, UNKNOWN_PERSONA.code, UNKNOWN_PERSONA.message)
    try {
      const settings = shared(TODAY_FORTUNE.id)
      const { facts, ...result } = await generateTodayFortune(parsed.data, persona.id, { ...settings, log: logFor(c) }, todayInflight)
      const body: TodayFortuneResponse = {
        ...result, requestId: c.get('requestId'), theme: TODAY_FORTUNE.id, title: TODAY_FORTUNE.title,
        on: facts.on, preview: parsed.data.preview === true, ...(persona.requested ? { persona: persona.id } : {}),
        provider: settings.provider.id, model: settings.provider.model, sample: settings.provider.id === 'mock', charts: [dailyChartView(facts.chart)], today: facts.today,
      }
      return c.json(body)
    } catch (error) {
      return fail(c, error)
    }
  })

  // 만세력. 계산만 한다(모델 없음). 대운은 나이만 싣는다.
  api.post('/manse', async (c) => {
    const json = await readJson(c)
    if (!json.ok) return errorJson(c, 400, 'invalid_json', 'JSON 본문이 아닙니다.')
    const parsed = manseBodySchema.safeParse(json.value)
    if (!parsed.success) return errorJson(c, 400, 'invalid_input', inputError(parsed.error))
    try {
      const on = parsed.data.on ?? koreanToday()
      const chart = chartFrom({ ...parsed.data.person, nickname: parsed.data.person.nickname ?? '' }, parsed.data.options)
      const body: ManseResponse = { requestId: c.get('requestId'), on, charts: [chartView(chart)], manse: manseView(calculateManse(chart, on)) }
      return c.json(body)
    } catch (error) {
      return fail(c, error)
    }
  })

  api.get('/glossary', (c) => {
    const body: GlossaryResponse = {
      version: GLOSSARY_VERSION,
      groups: GLOSSARY_GROUPS.map((id) => ({ id, title: GLOSSARY_GROUP_TITLES[id] })),
      entries: GLOSSARY,
    }
    return c.json(body)
  })

  api.post('/readings/:theme', async (c) => {
    const theme = c.req.param('theme')
    if (!isThemeId(theme)) {
      return errorJson(c, 404, 'unknown_theme', '없는 주제입니다.')
    }
    const json = await readJson(c)
    if (!json.ok) return errorJson(c, 400, 'invalid_json', 'JSON 본문이 아닙니다.')
    const parsed = readingBodySchema.safeParse(json.value)
    if (!parsed.success) return errorJson(c, 400, 'invalid_input', inputError(parsed.error))
    const persona = resolvePersona(parsed.data.persona, clientIdOf(c))
    if (!persona.ok) return errorJson(c, 400, UNKNOWN_PERSONA.code, UNKNOWN_PERSONA.message)
    try {
      const charts = [chartFrom(parsed.data.person, parsed.data.options)]
      const outcome = await generateReading({
        ...shared(theme),
        log: logFor(c),
        keepAlive: keepAliveOf(c),
        theme,
        preview: parsed.data.preview === true,
        charts,
        persona: persona.id,
      })
      return c.json(toResponse(outcome, c.get('requestId'), persona.requested))
    } catch (error) {
      return fail(c, error)
    }
  })

  app.route(API_PREFIX, api)
  // 전환용 별칭. 웹이 api.byeolsamak.com/v1 로 옮긴 것을 확인한 뒤 지운다.
  app.route(LEGACY_API_PREFIX, api)
  return app
}

/** Workers에서는 ctx.waitUntil. Node에는 실행 문맥이 없고(Hono의 getter가 던진다) 프로세스가 작업을 끝까지 돌린다. */
function keepAliveOf(c: { executionCtx: { waitUntil(promise: Promise<unknown>): void } }): GenerateArgs['keepAlive'] {
  try {
    const ctx = c.executionCtx
    return (work) => ctx.waitUntil(work)
  } catch {
    return undefined
  }
}

function chartFrom(person: BirthRequest, options: CalcOptions | undefined): Chart {
  return calculateChart(person, options ?? {})
}

/**
 * 응답에 싣는 차트. 계산 결과만 고른다.
 * 받은 닉네임, 성별, 생년월일, 시간, 출생지와 거기서 나온 양력·음력 날짜, 시각, 나이(대운)는 싣지 않는다.
 * 필드를 더할 때는 그 값으로 생일을 되짚을 수 없는지 먼저 본다.
 */
function chartView(chart: Chart): ChartView {
  return { pillars: chart.pillars, elements: chart.elements, caveats: chart.caveats, uncertain: chart.uncertain }
}

/** 일일 풀이의 차트도 같은 네 칸만 싣는다. */
function dailyChartView(chart: DailyChart): DailyChartView {
  return { pillars: chart.pillars, elements: chart.elements, caveats: chart.caveats, uncertain: chart.uncertain }
}

/** echoPersona: 요청에 persona가 있었을 때만 응답에 적는다. */
/** pair: 궁합에서만 싣는 두 사람 사이(calculatePair). 계산 결과뿐이라 받은 값이 없다. */
function toResponse(outcome: ReadingOutcome, requestId: string, echoPersona: boolean, pair?: Pair): ReadingResponse {
  const title = outcome.theme === 'compatibility' ? '궁합' : THEMES[outcome.theme].title
  // 차례는 긴 본편의 것이다. 본편을 짧게 받는 페르소나의 응답에는 싣지 않는다.
  const outline = personaWritesLong(outcome.persona) ? outlineOf(outcome.theme, readingIsMinor(outcome.charts)) : null
  return {
    requestId,
    theme: outcome.theme,
    title,
    preview: outcome.preview,
    ...(echoPersona ? { persona: outcome.persona } : {}),
    cache: outcome.cache,
    attempts: outcome.attempts,
    provider: outcome.provider,
    model: outcome.model,
    sample: outcome.provider === 'mock',
    charts: outcome.charts.map(chartView),
    ...(outline ? { outline } : {}),
    ...(pair ? { pair } : {}),
    reading: outcome.reading,
    usage: outcome.usage,
  }
}

async function readJson(c: { req: { json: () => Promise<unknown> } }): Promise<{ ok: true; value: unknown } | { ok: false }> {
  try {
    return { ok: true, value: await c.req.json() }
  } catch {
    return { ok: false }
  }
}
