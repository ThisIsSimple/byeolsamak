import { finishToday, todayFortuneFacts, todayContext, sampleToday, validateToday } from '../reading/today-fortune.js'
import { sha256Hex, stableStringify } from '../cache/key.js'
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
  type GlossaryResponse,
  type ManseResponse,
  type TodayScoreResponse,
  type DailyReadingResponse,
  type ErrorResponse,
  type PersonInput,
  type ReadingOptions,
  type ReadingResponse,
} from '@byeolsamak/contracts'
import { ChartError, calculateChart, calculateDailyChart, calculateManse, calculatePair, calculateToday, type Chart, type DailyChart } from '@byeolsamak/saju-engine'
import { Hono, type Context as HonoContext } from 'hono'
import { cors } from 'hono/cors'
import { fortuneView, koreanToday, manseView } from '../api/views.js'
import { inputError } from '../api/input.js'
import { GLOSSARY, GLOSSARY_GROUPS, GLOSSARY_GROUP_TITLES, GLOSSARY_VERSION } from '../content/glossary.js'
import { TODAY_SCORE_THEME, TODAY_SCORE_TITLE, draftTodayScore, finishTodayScore, todayScoreFactsOf, validateTodayScore, type TodayScoreFacts } from '../today-score/today-score.js'
import { DAILY_THEME, DAILY_TITLE, dailyBirthRequest, type DailyFacts } from '../reading/daily.js'
import { DEFAULT_PERSONA_ID, UNKNOWN_PERSONA, listPersonas, resolvePersona, type PersonaChoice } from '../reading/personas.js'
import { THEMES, publicThemes, isThemeId } from '../reading/themes.js'
import {
  TOKEN_ENDPOINT,
  TOKEN_TTL_SECONDS,
  bearerToken,
  issueAccessToken,
  normalizeSecret,
  verifyAccessToken,
  verifyApiKey,
  type AuthFailure,
} from './auth.js'
import { renderSandboxDaily, renderSandboxReading, type SandboxTheme } from './render.js'
import { SANDBOX_TEMPLATE_VERSION, dailySandboxSeed, sandboxSeed, seedNumber } from './seed.js'

export {
  SANDBOX_DEMO_KEY,
  TOKEN_ISSUER,
  TOKEN_TTL_SECONDS,
  checkLiveKeyPrefix,
  issueAccessToken,
  signApiKey,
  verifyAccessToken,
  verifyApiKey,
} from './auth.js'

export const SANDBOX_PROVIDER = 'sandbox-template'
export const SANDBOX_MODEL = 'none'
export const MAX_BODY_BYTES = 16 * 1024
export const MAX_SLOW_MS = 5000
export const RETRY_AFTER_SECONDS = 30

export interface SandboxDeps {
  /** 브라우저 출처. 샌드박스는 쿠키가 없고 키가 공개라 기본이 '*'다. 프로덕션 앱은 '*'를 받지 않는다. */
  corsOrigins?: '*' | readonly string[]
  /**
   * `API_KEY_SIGNING_SECRET`. 서비스별 API 키와 액세스 토큰을 서명·검증한다.
   * 비어 있으면 공개 데모 키(bsk_test_demo)만 통하고, 데모 토큰은 공개 고정 키로 서명한다(auth.ts).
   */
  signingSecret?: string
  /** 지금 시각(밀리초). 토큰의 iat·exp와 만료 검사에만 쓴다. 풀이 본문에는 들어가지 않는다. 테스트가 바꿔 끼운다. */
  now?: () => number
  /** `X-Saju-Simulate: slow:<ms>`가 기다리는 방법. 테스트가 바꿔 끼운다. */
  sleep?: (ms: number) => Promise<void>
  log?: (entry: Record<string, unknown>) => void
}

/**
 * 프로덕션이 실제로 내는 오류와 같은 코드·상태·문장(reading/service.ts의 ReadingError).
 * service.ts는 모델 호출 코드를 끌고 오므로 여기서 import하지 않는다. test/sandbox.test.ts가 두 곳이 같은지 본다.
 */
export const SIMULATED_ERRORS = {
  rate_limited: { status: 429, code: 'rate_limited', message: '요청이 너무 많습니다. 잠시 뒤 다시 시도해 주세요.' },
  upstream_error: {
    status: 502,
    code: 'upstream_error',
    message: '풀이를 만드는 모델이 응답하지 않았습니다. 잠시 뒤 다시 시도해 주세요.',
  },
  timeout: { status: 504, code: 'upstream_timeout', message: '풀이가 제시간에 오지 않았습니다. 잠시 뒤 다시 시도해 주세요.' },
  invalid_model_output: {
    status: 502,
    code: 'invalid_model_output',
    message: '풀이를 끝까지 다듬지 못했습니다. 다시 시도해 주세요.',
  },
} as const

type SimulatedError = keyof typeof SIMULATED_ERRORS

export type Simulation =
  | { kind: 'none' }
  | { kind: 'error'; error: SimulatedError }
  | { kind: 'slow'; ms: number }
  | { kind: 'invalid' }

/** `X-Saju-Simulate` 값을 읽는다. slow는 5000ms로 자른다. */
export function parseSimulate(header: string | null | undefined): Simulation {
  const value = header?.trim()
  if (!value) return { kind: 'none' }
  if (Object.hasOwn(SIMULATED_ERRORS, value)) return { kind: 'error', error: value as SimulatedError }
  const slow = /^slow:(\d{1,9})$/.exec(value)
  if (slow) return { kind: 'slow', ms: Math.min(Number(slow[1]), MAX_SLOW_MS) }
  return { kind: 'invalid' }
}

/** 요청 ID. 프로덕션과 같이 응답 본문과 x-request-id 헤더에 같은 값이 들어간다. */
type SandboxEnv = { Variables: { requestId: string } }
type Context = HonoContext<SandboxEnv>

/**
 * 풀이 응답의 요청 ID는 시드에서 만든다. 같은 요청이면 같은 바이트를 돌려주기 위해서다(프로덕션은 요청마다 새 UUID다).
 * 오류 응답의 ID는 요청마다 새로 만든다.
 */
export function sandboxRequestId(seed: string): string {
  return `sbx-${seed.slice(0, 32)}`
}

/** 응답에 싣는 차트. 프로덕션의 chartView와 같은 네 칸이다. 받은 값과 거기서 나온 날짜·시각은 싣지 않는다. */
function chartView<T extends Chart | DailyChart>(chart: T): Omit<ChartView, 'uncertain'> & { uncertain: T['uncertain'] } {
  return { pillars: chart.pillars, elements: chart.elements, caveats: chart.caveats, uncertain: chart.uncertain }
}

const ZERO_USAGE: ReadingResponse['usage'] = {
  inputTokens: 0,
  outputTokens: 0,
  thoughtsTokens: 0,
  estimatedTokens: false,
  estimatedKrw: 0,
  latencyMs: 0,
}

/**
 * 스테이징(샌드박스) 앱. 경로와 입력 검증은 프로덕션(api/app.ts)과 같다.
 * 사주는 같은 calculateChart()로 계산하고, 풀이는 모델 없이 문장 틀에서 고른다.
 * 저장소, 캐시, 바깥 호출이 없다. 같은 요청은 같은 바이트를 돌려준다.
 */
export function createSandboxApp(deps: SandboxDeps = {}) {
  const app = new Hono<SandboxEnv>()
  const api = new Hono<SandboxEnv>()
  const signingSecret = normalizeSecret(deps.signingSecret)
  const now = deps.now ?? (() => Date.now())
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  const log = deps.log ?? ((entry: Record<string, unknown>) => console.error(JSON.stringify(entry)))
  const corsOrigins = deps.corsOrigins ?? '*'
  const allowed = corsOrigins === '*' ? null : new Set(corsOrigins)

  // 오류와 프리플라이트를 포함한 모든 응답에 환경 표시와 요청 ID를 붙인다. 부른 쪽이 준 ID는 쓰지 않는다.
  app.use('*', async (c, next) => {
    c.set('requestId', crypto.randomUUID())
    await next()
    c.res.headers.set('X-Saju-Environment', 'sandbox')
    c.res.headers.set('x-request-id', c.get('requestId'))
  })

  /** 오류 본문. 무엇이 틀렸는지와 요청 ID만 싣는다. 받은 값은 되풀이하지 않는다. */
  const errorJson = (c: Context, status: number, code: string, message: string): Response => {
    const body: ErrorResponse = { error: { code, message }, requestId: c.get('requestId') }
    return c.json(body, status as 400)
  }

  app.use(
    '*',
    cors({
      origin: (origin) => (allowed === null ? '*' : allowed.has(origin) ? origin : null),
      allowMethods: ['GET', 'POST', 'OPTIONS'],
      allowHeaders: ['content-type', 'authorization', 'x-saju-simulate', 'if-none-match'],
      exposeHeaders: ['X-Saju-Environment', 'X-Saju-Sandbox-Seed', 'ETag', 'Retry-After', 'x-request-id'],
      maxAge: 86400,
    }),
  )

  const deny = (c: Context, failure: AuthFailure): Response => {
    if (failure.status === 401) c.header('WWW-Authenticate', 'Bearer')
    return errorJson(c, failure.status, failure.code, failure.message)
  }

  // themes와 풀이 경로는 액세스 토큰이 필요하다. health와 토큰 발급 경로는 열려 있다.
  // 프리플라이트(OPTIONS)는 위의 cors()가 먼저 답해서 여기까지 오지 않는다.
  // 누구의 토큰인지는 응답 본문에 들어가지 않는다(같은 입력이면 같은 바이트).
  // 토큰의 clientId는 쓸 수 있는 페르소나를 정할 때만 본다(/personas 목록, 풀이 요청의 persona).
  const clients = new WeakMap<Request, string>()
  const clientIdOf = (c: Context): string | null => clients.get(c.req.raw) ?? null
  const requireToken = async (c: Context, next: () => Promise<void>) => {
    const checked = await verifyAccessToken(bearerToken(c.req.header('authorization')), signingSecret, now())
    if (!checked.ok) return deny(c, checked)
    clients.set(c.req.raw, checked.clientId)
    await next()
  }
  api.use('/themes', requireToken)
  api.use('/personas', requireToken)
  api.use('/readings/*', requireToken)
  api.use('/manse', requireToken)
  api.use('/glossary', requireToken)

  /**
   * API 키 → 액세스 토큰. 키는 본문 `{ "api_key": "..." }` 또는 `Authorization: Bearer <API 키>`.
   * 본문에 api_key가 있으면 그것을 쓴다. 키는 응답과 로그에 되돌려 적지 않는다.
   */
  api.post(TOKEN_ENDPOINT, async (c) => {
    c.header('Cache-Control', 'no-store')
    const body = await readBody(c)
    if (!body.ok) return errorJson(c, body.status, body.code, body.message)
    let apiKey = bearerToken(c.req.header('authorization'))
    if (body.text.trim() !== '') {
      let value: unknown
      try {
        value = JSON.parse(body.text)
      } catch {
        return errorJson(c, 400, INVALID_JSON.code, INVALID_JSON.message)
      }
      const fromBody = (value as { api_key?: unknown } | null)?.api_key
      if (typeof fromBody === 'string') apiKey = fromBody.trim()
    }
    const checked = await verifyApiKey(apiKey, signingSecret)
    if (!checked.ok) return deny(c, checked)
    const { token } = await issueAccessToken(signingSecret, checked.clientId, now())
    return c.json({ access_token: token, token_type: 'Bearer', expires_in: TOKEN_TTL_SECONDS })
  })

  api.get('/health', (c) =>
    c.json({
      ok: true,
      service: 'byeolsamak',
      environment: 'sandbox',
      provider: SANDBOX_PROVIDER,
      model: SANDBOX_MODEL,
      sample: true,
      sandboxTemplateVersion: SANDBOX_TEMPLATE_VERSION,
      auth: { tokenEndpoint: `${API_PREFIX}${TOKEN_ENDPOINT}` },
    }),
  )

  // 프로덕션 /themes와 같은 본문이다.
  api.get('/themes', (c) =>
    c.json({
      themes: publicThemes,
      compatibility: { path: `${API_PREFIX}/readings/compatibility`, title: '궁합', priceWon: 990 },
      preview: { priceWon: 0 },
    }),
  )

  // 프로덕션 /personas와 같은 본문이다. 부른 클라이언트가 쓸 수 있는 페르소나만 돌려준다.
  api.get('/personas', (c) => c.json({ personas: listPersonas(clientIdOf(c)) }))

  interface Job {
    theme: SandboxTheme
    preview: boolean
    persons: PersonInput[]
    options: ReadingOptions
    persona: Extract<PersonaChoice, { ok: true }>
  }

  /**
   * 풀이 경로의 공통 흐름. 순서:
   * 흉내 값 확인(모르는 값 400, rate_limited는 여기서 429) → 입력 검증(parse가 한다) → 차트 계산(실패 400)
   * → 모델 쪽 오류 흉내(502/504) → slow 지연 → If-None-Match(304) → 풀이.
   */
  const respond = async (c: Context, simulation: Simulation, job: Job): Promise<Response> => {
    let charts: Chart[]
    try {
      charts = job.persons.map((person) => calculateChart(person, job.options ?? {}))
    } catch (error) {
      // 엔진의 message에는 걸린 날짜가 들어갈 수 있다. 밖으로는 publicMessage만 낸다.
      if (error instanceof ChartError) return errorJson(c, 400, error.code, error.publicMessage)
      throw error
    }
    if (simulation.kind === 'error') return simulated(c, simulation.error)
    if (simulation.kind === 'slow') await sleep(simulation.ms)

    // 기본 페르소나는 시드에 넣지 않는다: persona 없는 요청과 yeoul 요청은 예전과 같은 시드, 같은 풀이다.
    const persona = job.persona.id
    const seed = await sandboxSeed({
      theme: job.theme,
      preview: job.preview,
      persons: job.persons,
      options: job.options,
      ...(persona === DEFAULT_PERSONA_ID ? {} : { persona }),
    })
    // 기본 페르소나를 적어 보낸 요청은 풀이는 같지만 본문에 persona 칸이 더 있다. 바이트가 다르니 ETag도 가른다.
    const cached = sandboxHeaders(c, seed, job.persona)
    if (cached) return cached

    const body: ReadingResponse = {
      requestId: c.get('requestId'),
      theme: job.theme,
      title: job.theme === 'compatibility' ? '궁합' : THEMES[job.theme].title,
      preview: job.preview,
      ...(job.persona.requested ? { persona } : {}),
      cache: 'none',
      attempts: 1,
      provider: SANDBOX_PROVIDER,
      model: SANDBOX_MODEL,
      sample: true,
      environment: 'sandbox',
      sandboxTemplateVersion: SANDBOX_TEMPLATE_VERSION,
      seed,
      charts: charts.map(chartView),
      // 두 사람 사이는 모델 없이 계산만 하므로 프로덕션과 같은 값을 싣는다.
      ...(job.theme === 'compatibility' ? { pair: calculatePair(charts[0], charts[1]) } : {}),
      reading: renderSandboxReading(charts, job.theme, job.preview, seed, persona),
      usage: ZERO_USAGE,
    }
    return c.json(body)
  }

  const simulated = (c: Context, name: SimulatedError): Response => {
    const error = SIMULATED_ERRORS[name]
    if (error.status === 429) c.header('Retry-After', String(RETRY_AFTER_SECONDS))
    return errorJson(c, error.status, error.code, error.message)
  }

  /** 본문을 읽기 전에 끝나는 흉내. 응답이 정해지면 돌려주고, 아니면 null. */
  const early = (c: Context, simulation: Simulation): Response | null => {
    if (simulation.kind === 'invalid') {
      return errorJson(
        c,
        400,
        'invalid_simulate',
        'X-Saju-Simulate 값은 rate_limited, upstream_error, timeout, invalid_model_output, slow:<ms> 중 하나입니다.',
      )
    }
    if (simulation.kind === 'error' && simulation.error === 'rate_limited') return simulated(c, 'rate_limited')
    return null
  }

  const fail = (c: Context, error: unknown): Response => {
    // 내부 오류 문장은 응답에 싣지 않는다. 로그에도 숫자는 가려서 남긴다(날짜나 시각이 섞여 있을 수 있다).
    log({
      event: 'sandbox_internal_error',
      requestId: c.get('requestId'),
      message: (error instanceof Error ? error.message : String(error)).replace(/\d/g, '#'),
    })
    return errorJson(c, 500, 'internal', '예시 풀이를 만들지 못했습니다.')
  }

  api.post('/readings/compatibility', async (c) => {
    const simulation = parseSimulate(c.req.header('x-saju-simulate'))
    const done = early(c, simulation)
    if (done) return done
    const json = await readJson(c)
    if (!json.ok) return errorJson(c, json.status, json.code, json.message)
    const parsed = compatibilityBodySchema.safeParse(json.value)
    if (!parsed.success) return errorJson(c, 400, 'invalid_input', inputError(parsed.error))
    const persona = resolvePersona(parsed.data.persona, clientIdOf(c))
    if (!persona.ok) return errorJson(c, 400, UNKNOWN_PERSONA.code, UNKNOWN_PERSONA.message)
    try {
      return await respond(c, simulation, {
        theme: 'compatibility',
        preview: parsed.data.preview === true,
        persons: [parsed.data.personA, parsed.data.personB],
        options: parsed.data.options,
        persona,
      })
    } catch (error) {
      return fail(c, error)
    }
  })

  /**
   * 일일 풀이. 프로덕션과 같은 경로, 같은 입력 검증, 같은 엔진 계산이다. 문장은 문장 틀에서 고른다.
   * 흐름은 위의 respond와 같다: 흉내 값 → 입력 검증 → 페르소나 → 계산(실패 400) → 오류 흉내 → slow → ETag(304) → 풀이.
   * `/readings/:theme`보다 먼저 등록한다. 주제 목록(GET /themes)에는 넣지 않는다.
   */
  api.post(`/readings/${DAILY_THEME}`, async (c) => {
    const simulation = parseSimulate(c.req.header('x-saju-simulate'))
    const done = early(c, simulation)
    if (done) return done
    const json = await readJson(c)
    if (!json.ok) return errorJson(c, json.status, json.code, json.message)
    const parsed = dailyBodySchema.safeParse(json.value)
    if (!parsed.success) return errorJson(c, 400, 'invalid_input', inputError(parsed.error))
    const choice = resolvePersona(parsed.data.persona, clientIdOf(c))
    if (!choice.ok) return errorJson(c, 400, UNKNOWN_PERSONA.code, UNKNOWN_PERSONA.message)
    try {
      const { on, options } = parsed.data
      const preview = parsed.data.preview === true
      const person = dailyBirthRequest(parsed.data.person)
      let facts: DailyFacts
      try {
        facts = { today: calculateToday(on), chart: calculateDailyChart(person, options ?? {}) }
      } catch (error) {
        if (error instanceof ChartError) return errorJson(c, 400, error.code, error.publicMessage)
        throw error
      }
      if (simulation.kind === 'error') return simulated(c, simulation.error)
      if (simulation.kind === 'slow') await sleep(simulation.ms)

      const persona = choice.id
      const seed = await dailySandboxSeed({ on, preview, person, options, ...(persona === DEFAULT_PERSONA_ID ? {} : { persona }) })
      const cached = sandboxHeaders(c, seed, choice)
      if (cached) return cached

      const body: DailyReadingResponse = {
        requestId: c.get('requestId'),
        theme: DAILY_THEME,
        title: DAILY_TITLE,
        on,
        preview,
        ...(choice.requested ? { persona } : {}),
        cache: 'none',
        attempts: 1,
        provider: SANDBOX_PROVIDER,
        model: SANDBOX_MODEL,
        sample: true,
        environment: 'sandbox',
        sandboxTemplateVersion: SANDBOX_TEMPLATE_VERSION,
        seed,
        charts: [chartView(facts.chart)],
        today: facts.today,
        reading: renderSandboxDaily(facts, seed, persona),
        usage: ZERO_USAGE,
      }
      return c.json(body)
    } catch (error) {
      return fail(c, error)
    }
  })

  /**
   * 오늘의 운세 점수. 점수·시간대·흐름·행운 항목은 프로덕션과 같은 엔진 값이고, 문장은 점수 띠로 고른 문장 틀이다.
   * 흐름은 일일 풀이와 같다. 미리보기에는 reading이 없다.
   */
  api.post(`/readings/${TODAY_SCORE_THEME}`, async (c) => {
    const simulation = parseSimulate(c.req.header('x-saju-simulate'))
    const done = early(c, simulation)
    if (done) return done
    const json = await readJson(c)
    if (!json.ok) return errorJson(c, json.status, json.code, json.message)
    const parsed = todayScoreBodySchema.safeParse(json.value)
    if (!parsed.success) return errorJson(c, 400, 'invalid_input', inputError(parsed.error))
    try {
      const { on, options } = parsed.data
      const preview = parsed.data.preview === true
      const person = dailyBirthRequest(parsed.data.person)
      let facts: TodayScoreFacts
      let today
      try {
        today = calculateToday(on)
        facts = todayScoreFactsOf(calculateDailyChart(person, options ?? {}), on)
      } catch (error) {
        if (error instanceof ChartError) return errorJson(c, 400, error.code, error.publicMessage)
        throw error
      }
      if (simulation.kind === 'error') return simulated(c, simulation.error)
      if (simulation.kind === 'slow') await sleep(simulation.ms)

      const seed = await dailySandboxSeed({ on, preview, person, options, theme: TODAY_SCORE_THEME })
      const etag = `"${seed}"`
      c.set('requestId', sandboxRequestId(seed))
      c.header('X-Saju-Sandbox-Seed', seed)
      c.header('ETag', etag)
      c.header('Cache-Control', 'private, max-age=0')
      if (etagMatches(c.req.header('if-none-match'), etag)) return c.body(null, 304)

      let reading: TodayScoreResponse['reading']
      if (!preview) {
        const checked = validateTodayScore(draftTodayScore(facts, (slot) => seedNumber(seed, slot)), facts)
        if (!checked.ok) throw new Error(`sandbox today template: ${checked.reason}`)
        reading = finishTodayScore(checked.draft, facts)
      }
      const body: TodayScoreResponse = {
        requestId: c.get('requestId'),
        theme: TODAY_SCORE_THEME,
        title: TODAY_SCORE_TITLE,
        on,
        preview,
        cache: 'none',
        attempts: preview ? 0 : 1,
        provider: SANDBOX_PROVIDER,
        model: SANDBOX_MODEL,
        sample: true,
        environment: 'sandbox',
        charts: [chartView(facts.chart)],
        today,
        fortune: fortuneView(facts.fortune),
        lucky: facts.lucky,
        ...(reading ? { reading } : {}),
        usage: ZERO_USAGE,
      }
      return c.json(body)
    } catch (error) {
      return fail(c, error)
    }
  })

  api.post(`/readings/${TODAY_FORTUNE.id}`, async (c) => {
    const simulation = parseSimulate(c.req.header('x-saju-simulate'))
    const done = early(c, simulation)
    if (done) return done
    const json = await readJson(c)
    if (!json.ok) return errorJson(c, json.status, json.code, json.message)
    const parsed = todayFortuneBodySchema.safeParse(json.value)
    if (!parsed.success) return errorJson(c, 400, 'invalid_input', inputError(parsed.error))
    const persona = resolvePersona(parsed.data.persona, clientIdOf(c))
    if (!persona.ok) return errorJson(c, 400, UNKNOWN_PERSONA.code, UNKNOWN_PERSONA.message)
    try {
      const facts = todayFortuneFacts(parsed.data, now())
      if (simulation.kind === 'error') return simulated(c, simulation.error)
      if (simulation.kind === 'slow') await sleep(simulation.ms)
      const preview = parsed.data.preview === true
      const context = todayContext(facts, parsed.data.schedule, preview, persona.id)
      const chart = chartView(facts.chart)
      const checked = validateToday(sampleToday(context), facts, persona.id, preview)
      if (!checked.ok) throw new Error('오늘의 운세 예시 검사 실패')
      const reading = finishToday(checked.draft, context.basis, preview)
      const seed = await sha256Hex(stableStringify({ version: SANDBOX_TEMPLATE_VERSION, on: facts.on, context, chart, reading }))
      const cached = sandboxHeaders(c, seed, persona)
      if (cached) return cached
      const body: TodayFortuneResponse = {
        requestId: c.get('requestId'), theme: TODAY_FORTUNE.id, title: TODAY_FORTUNE.title, on: facts.on,
        preview, ...(persona.requested ? { persona: persona.id } : {}), cache: 'none', attempts: 1,
        provider: SANDBOX_PROVIDER, model: SANDBOX_MODEL, sample: true, environment: 'sandbox',
        sandboxTemplateVersion: SANDBOX_TEMPLATE_VERSION, seed, charts: [chart], today: facts.today, reading, usage: ZERO_USAGE,
      }
      return c.json(body)
    } catch (error) {
      if (error instanceof ChartError) return errorJson(c, 400, error.code, error.publicMessage)
      return fail(c, error)
    }
  })

  /** 만세력. 프로덕션과 같은 계산이다(모델이 없으니 샌드박스와 프로덕션의 값이 같다). */
  api.post('/manse', async (c) => {
    const simulation = parseSimulate(c.req.header('x-saju-simulate'))
    const done = early(c, simulation)
    if (done) return done
    const json = await readJson(c)
    if (!json.ok) return errorJson(c, json.status, json.code, json.message)
    const parsed = manseBodySchema.safeParse(json.value)
    if (!parsed.success) return errorJson(c, 400, 'invalid_input', inputError(parsed.error))
    try {
      const on = parsed.data.on ?? koreanToday()
      let body: ManseResponse
      try {
        const chart = calculateChart({ ...parsed.data.person, nickname: parsed.data.person.nickname ?? '' }, parsed.data.options ?? {})
        body = { requestId: c.get('requestId'), on, environment: 'sandbox', charts: [chartView(chart)], manse: manseView(calculateManse(chart, on)) }
      } catch (error) {
        if (error instanceof ChartError) return errorJson(c, 400, error.code, error.publicMessage)
        throw error
      }
      if (simulation.kind === 'error') return simulated(c, simulation.error)
      if (simulation.kind === 'slow') await sleep(simulation.ms)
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
    const simulation = parseSimulate(c.req.header('x-saju-simulate'))
    const done = early(c, simulation)
    if (done) return done
    const json = await readJson(c)
    if (!json.ok) return errorJson(c, json.status, json.code, json.message)
    const parsed = readingBodySchema.safeParse(json.value)
    if (!parsed.success) return errorJson(c, 400, 'invalid_input', inputError(parsed.error))
    const persona = resolvePersona(parsed.data.persona, clientIdOf(c))
    if (!persona.ok) return errorJson(c, 400, UNKNOWN_PERSONA.code, UNKNOWN_PERSONA.message)
    try {
      return await respond(c, simulation, {
        theme,
        preview: parsed.data.preview === true,
        persons: [parsed.data.person],
        options: parsed.data.options,
        persona,
      })
    } catch (error) {
      return fail(c, error)
    }
  })

  app.route(API_PREFIX, api)
  // 프로덕션과 같은 전환용 별칭.
  app.route(LEGACY_API_PREFIX, api)
  return app
}

function etagMatches(header: string | undefined, etag: string): boolean {
  if (!header) return false
  return header
    .split(',')
    .map((item) => item.trim().replace(/^W\//, ''))
    .some((item) => item === '*' || item === etag)
}

type TextBody = { ok: true; text: string } | { ok: false; status: 413; code: string; message: string }
type JsonBody = { ok: true; value: unknown } | { ok: false; status: 400 | 413; code: string; message: string }

const INVALID_JSON = { code: 'invalid_json', message: 'JSON 본문이 아닙니다.' } as const

async function readJson(c: Context): Promise<JsonBody> {
  const body = await readBody(c)
  if (!body.ok) return body
  try {
    return { ok: true, value: JSON.parse(body.text) }
  } catch {
    return { ok: false, status: 400, ...INVALID_JSON }
  }
}

/** 본문을 16KB까지만 읽는다. 넘으면 나머지를 읽지 않고 413. */
async function readBody(c: Context): Promise<TextBody> {
  const tooLarge: TextBody = {
    ok: false,
    status: 413,
    code: 'payload_too_large',
    message: `본문은 ${MAX_BODY_BYTES}바이트까지 받습니다.`,
  }
  const declared = Number(c.req.header('content-length'))
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return tooLarge
  const stream = c.req.raw.body
  const chunks: Uint8Array[] = []
  let size = 0
  if (stream) {
    const reader = stream.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > MAX_BODY_BYTES) {
        await reader.cancel()
        return tooLarge
      }
      chunks.push(value)
    }
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return { ok: true, text: new TextDecoder().decode(bytes) }
}

function sandboxHeaders(c: Context, seed: string, choice: Extract<PersonaChoice, { ok: true }>): Response | null {
  const etag = choice.requested && choice.id === DEFAULT_PERSONA_ID ? `"${seed}.${choice.id}"` : `"${seed}"`
  c.set('requestId', sandboxRequestId(seed))
  c.header('X-Saju-Sandbox-Seed', seed)
  c.header('ETag', etag)
  c.header('Cache-Control', 'private, max-age=0')
  return etagMatches(c.req.header('if-none-match'), etag) ? c.body(null, 304) : null
}
