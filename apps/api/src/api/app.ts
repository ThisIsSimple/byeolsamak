import {
  API_PREFIX,
  LEGACY_API_PREFIX,
  compatibilityBodySchema,
  dailyBodySchema,
  readingBodySchema,
  type DailyReadingResponse,
  type ReadingResponse,
} from '@byeolsamak/contracts'
import {
  ChartError,
  calculateChart,
  calculateDailyChart,
  calculateToday,
  type BirthRequest,
  type CalcOptions,
  type Chart,
} from '@byeolsamak/saju-engine'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import type { ReadingCache } from '../cache/memory.js'
import { priceRatesFromEnv, type PriceRates } from '../llm/pricing.js'
import type { LlmProvider } from '../llm/types.js'
import { DAILY_THEME, DAILY_TITLE, dailyBirthRequest } from '../reading/daily.js'
import { generateDailyReading, type DailyInflightMap } from '../reading/daily-service.js'
import { UNKNOWN_PERSONA, listPersonas, resolvePersona } from '../reading/personas.js'
import { ReadingError, generateReading, type GenerateArgs, type InflightMap, type ReadingOutcome } from '../reading/service.js'
import { THEMES, isThemeId } from '../reading/themes.js'
import { installLiveAuth, type LiveAuthOptions } from './auth.js'
import { DEFAULT_CORS_ORIGINS } from './cors.js'
import { inputError } from './input.js'

export interface AppDeps {
  provider: LlmProvider
  cache: ReadingCache
  ttlSeconds?: number
  rates?: PriceRates
  /** 브라우저에서 이 API를 부를 수 있는 출처. 기본값은 DEFAULT_CORS_ORIGINS. `*`는 받지 않는다. */
  corsOrigins?: readonly string[]
  /** 풀이 한 건의 전체 시한(ms). 기본 45000. 넘으면 504 upstream_timeout. */
  deadlineMs?: number
  /** 응답에 싣지 않는 진단 로그. 기본은 console.error. */
  log?: (entry: Record<string, unknown>) => void
  /**
   * 키 → 토큰 → Bearer 인증(api/auth.ts). 프로덕션 Worker(index.ts)는 늘 넣는다. 시크릿이 비어 있으면 닫힌다(503).
   * 빼면 인증 없이 열린다. 로컬 Node 개발 서버(node.ts)에서 시크릿을 두지 않았을 때만 그렇게 쓴다.
   */
  auth?: Omit<LiveAuthOptions, 'log'>
}

export function createApp(deps: AppDeps) {
  const app = new Hono()
  const api = new Hono()
  const ttlSeconds = deps.ttlSeconds ?? 7 * 24 * 60 * 60
  const rates = deps.rates ?? priceRatesFromEnv({})
  const sample = deps.provider.id === 'mock'
  const log = deps.log ?? ((entry: Record<string, unknown>) => console.error(JSON.stringify(entry)))
  // 같은 키로 동시에 들어온 요청은 이 isolate 안에서 한 번만 생성한다.
  const inflight: InflightMap = new Map()
  const dailyInflight: DailyInflightMap = new Map()
  const shared: Pick<GenerateArgs, 'provider' | 'cache' | 'ttlSeconds' | 'rates' | 'deadlineMs' | 'inflight' | 'log'> = {
    provider: deps.provider,
    cache: deps.cache,
    ttlSeconds,
    rates,
    deadlineMs: deps.deadlineMs,
    inflight,
    log,
  }
  const fail = (c: { json: (body: unknown, status: number) => Response }, error: unknown): Response => {
    if (error instanceof ChartError) {
      return c.json({ error: { code: error.code, message: error.message } }, 400)
    }
    if (error instanceof ReadingError) {
      return c.json({ error: { code: error.code, message: error.message } }, error.status)
    }
    // 내부 오류 문장은 응답에 싣지 않는다.
    log({ event: 'internal_error', message: error instanceof Error ? error.message : String(error) })
    return c.json({ error: { code: 'internal', message: '풀이를 만들지 못했습니다. 잠시 뒤 다시 시도해 주세요.' } }, 500)
  }

  // 허용 목록에 있는 출처에만 CORS 헤더를 붙인다. 그 밖의 출처와 Origin 없는 호출(서버 간, curl)은
  // 미들웨어를 건너뛰므로 헤더가 하나도 붙지 않는다. 쿠키를 쓰지 않으므로 credentials는 켜지 않는다.
  const allowed = new Set((deps.corsOrigins ?? DEFAULT_CORS_ORIGINS).filter((origin) => origin !== '*'))
  const allowCors = cors({
    origin: (origin) => (allowed.has(origin) ? origin : null),
    allowMethods: ['GET', 'POST', 'OPTIONS'],
    allowHeaders: ['content-type', 'authorization'],
    maxAge: 86400,
  })
  app.use('*', async (c, next) => {
    const origin = c.req.header('origin')
    if (!origin || !allowed.has(origin)) return next()
    return allowCors(c, next)
  })

  // 인증 미들웨어는 라우트보다 먼저 걸어야 앞에 선다. health는 열어 둔다.
  // 인증이 없는 로컬 개발 서버에서는 clientId가 없다. 공개 페르소나만 쓸 수 있다.
  const clientIdOf = deps.auth ? installLiveAuth(api, { ...deps.auth, log }).clientIdOf : () => null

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
      themes: Object.values(THEMES).map((theme) => ({
        id: theme.id,
        title: theme.title,
        priceWon: theme.priceWon,
        months: theme.months,
      })),
      compatibility: { path: `${API_PREFIX}/readings/compatibility`, title: '궁합', priceWon: 990 },
      preview: { priceWon: 0 },
    }),
  )

  // 부른 클라이언트가 쓸 수 있는 페르소나만 돌려준다. 인증은 /themes와 같다.
  api.get('/personas', (c) => c.json({ personas: listPersonas(clientIdOf(c)) }))

  api.post('/readings/compatibility', async (c) => {
    const json = await readJson(c)
    if (!json.ok) return c.json(json.body, 400)
    const parsed = compatibilityBodySchema.safeParse(json.value)
    if (!parsed.success) return c.json(inputError(parsed.error), 400)
    const persona = resolvePersona(parsed.data.persona, clientIdOf(c))
    if (!persona.ok) return c.json(UNKNOWN_PERSONA, 400)
    try {
      const options = parsed.data.options
      const charts = [
        chartFrom(parsed.data.personA, options),
        chartFrom(parsed.data.personB, options),
      ]
      const outcome = await generateReading({
        ...shared,
        theme: 'compatibility',
        preview: parsed.data.preview === true,
        charts,
        persona: persona.id,
      })
      return c.json(toResponse(outcome, persona.requested))
    } catch (error) {
      return fail(c, error)
    }
  })

  // 일일 풀이. 주제가 아니라 따로 둔 경로다(THEME_IDS와 GET /themes에 없다). `/readings/:theme`보다 먼저 등록한다.
  api.post(`/readings/${DAILY_THEME}`, async (c) => {
    const json = await readJson(c)
    if (!json.ok) return c.json(json.body, 400)
    const parsed = dailyBodySchema.safeParse(json.value)
    if (!parsed.success) return c.json(inputError(parsed.error), 400)
    const persona = resolvePersona(parsed.data.persona, clientIdOf(c))
    if (!persona.ok) return c.json(UNKNOWN_PERSONA, 400)
    try {
      // 그날의 일진과 원국은 여기서 계산한다. 없는 날짜, 범위 밖, 없는 음력 날짜는 모델을 부르기 전에 400 invalid_chart다.
      const today = calculateToday(parsed.data.on)
      const chart = calculateDailyChart(dailyBirthRequest(parsed.data.person), parsed.data.options ?? {})
      const outcome = await generateDailyReading({
        ...shared,
        inflight: dailyInflight,
        on: parsed.data.on,
        preview: parsed.data.preview === true,
        chart,
        today,
        persona: persona.id,
      })
      const body: DailyReadingResponse = {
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
        charts: [outcome.chart],
        today: outcome.today,
        reading: outcome.reading,
        usage: outcome.usage,
      }
      return c.json(body)
    } catch (error) {
      return fail(c, error)
    }
  })

  api.post('/readings/:theme', async (c) => {
    const theme = c.req.param('theme')
    if (!isThemeId(theme)) {
      return c.json({ error: { code: 'unknown_theme', message: `없는 주제입니다: ${theme}` } }, 404)
    }
    const json = await readJson(c)
    if (!json.ok) return c.json(json.body, 400)
    const parsed = readingBodySchema.safeParse(json.value)
    if (!parsed.success) return c.json(inputError(parsed.error), 400)
    const persona = resolvePersona(parsed.data.persona, clientIdOf(c))
    if (!persona.ok) return c.json(UNKNOWN_PERSONA, 400)
    try {
      const charts = [chartFrom(parsed.data.person, parsed.data.options)]
      const outcome = await generateReading({
        ...shared,
        theme,
        preview: parsed.data.preview === true,
        charts,
        persona: persona.id,
      })
      return c.json(toResponse(outcome, persona.requested))
    } catch (error) {
      return fail(c, error)
    }
  })

  app.route(API_PREFIX, api)
  // 전환용 별칭. 웹이 api.saju.yeodam.ai/v1 로 옮긴 것을 확인한 뒤 지운다.
  app.route(LEGACY_API_PREFIX, api)
  return app
}

function chartFrom(person: BirthRequest, options: CalcOptions | undefined): Chart {
  return calculateChart(person, options ?? {})
}

/** echoPersona: 요청에 persona가 있었을 때만 응답에 적는다. 없던 요청의 응답은 persona를 받기 전과 같은 바이트다. */
function toResponse(outcome: ReadingOutcome, echoPersona: boolean): ReadingResponse {
  const title = outcome.theme === 'compatibility' ? '궁합' : THEMES[outcome.theme].title
  return {
    theme: outcome.theme,
    title,
    preview: outcome.preview,
    ...(echoPersona ? { persona: outcome.persona } : {}),
    cache: outcome.cache,
    attempts: outcome.attempts,
    provider: outcome.provider,
    model: outcome.model,
    sample: outcome.provider === 'mock',
    charts: outcome.charts,
    reading: outcome.reading,
    usage: outcome.usage,
  }
}

async function readJson(c: { req: { json: () => Promise<unknown> } }): Promise<
  { ok: true; value: unknown } | { ok: false; body: { error: { code: string; message: string } } }
> {
  try {
    return { ok: true, value: await c.req.json() }
  } catch {
    return { ok: false, body: { error: { code: 'invalid_json', message: 'JSON 본문이 아닙니다.' } } }
  }
}
