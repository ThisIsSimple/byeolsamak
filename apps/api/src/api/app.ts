import {
  API_PREFIX,
  LEGACY_API_PREFIX,
  compatibilityBodySchema,
  readingBodySchema,
  type ChartView,
  type ErrorResponse,
  type ReadingResponse,
} from '@byeolsamak/contracts'
import { ChartError, calculateChart, type BirthRequest, type CalcOptions, type Chart } from '@byeolsamak/saju-engine'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import type { ReadingCache } from '../cache/memory.js'
import { DEFAULT_CACHE_TTL_SECONDS } from '../llm/index.js'
import { priceRatesFromEnv, type PriceRates } from '../llm/pricing.js'
import type { LlmProvider } from '../llm/types.js'
import { ReadingError, defaultLog, generateReading, type GenerateArgs, type InflightMap, type LogFn, type ReadingOutcome } from '../reading/service.js'
import { readingIsMinor } from '../reading/age.js'
import { THEMES, isThemeId, outlineOf } from '../reading/themes.js'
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
  log?: LogFn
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
  const shared: Pick<GenerateArgs, 'provider' | 'cache' | 'ttlSeconds' | 'rates' | 'deadlineMs' | 'inflight'> = {
    provider: deps.provider,
    cache: deps.cache,
    ttlSeconds,
    rates,
    deadlineMs: deps.deadlineMs,
    inflight,
  }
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
    allowHeaders: ['content-type'],
    exposeHeaders: ['x-request-id'],
    maxAge: 86400,
  })
  app.use('*', async (c, next) => {
    const origin = c.req.header('origin')
    if (!origin || !allowed.has(origin)) return next()
    return allowCors(c, next)
  })

  api.get('/health', (c) =>
    c.json({
      ok: true,
      service: 'byeolsamak',
      provider: deps.provider.id,
      model: deps.provider.model,
      sample,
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

  api.post('/readings/compatibility', async (c) => {
    const json = await readJson(c)
    if (!json.ok) return errorJson(c, 400, 'invalid_json', 'JSON 본문이 아닙니다.')
    const parsed = compatibilityBodySchema.safeParse(json.value)
    if (!parsed.success) return errorJson(c, 400, 'invalid_input', inputError(parsed.error))
    try {
      const options = parsed.data.options
      const charts = [
        chartFrom(parsed.data.personA, options),
        chartFrom(parsed.data.personB, options),
      ]
      const outcome = await generateReading({
        ...shared,
        log: logFor(c),
        keepAlive: keepAliveOf(c),
        theme: 'compatibility',
        preview: parsed.data.preview === true,
        charts,
      })
      return c.json(toResponse(outcome, c.get('requestId')))
    } catch (error) {
      return fail(c, error)
    }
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
    try {
      const charts = [chartFrom(parsed.data.person, parsed.data.options)]
      const outcome = await generateReading({
        ...shared,
        log: logFor(c),
        keepAlive: keepAliveOf(c),
        theme,
        preview: parsed.data.preview === true,
        charts,
      })
      return c.json(toResponse(outcome, c.get('requestId')))
    } catch (error) {
      return fail(c, error)
    }
  })

  app.route(API_PREFIX, api)
  // 전환용 별칭. 웹이 api.saju.yeodam.ai/v1 로 옮긴 것을 확인한 뒤 지운다.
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

function toResponse(outcome: ReadingOutcome, requestId: string): ReadingResponse {
  const title = outcome.theme === 'compatibility' ? '궁합' : THEMES[outcome.theme].title
  const outline = outlineOf(outcome.theme, readingIsMinor(outcome.charts))
  return {
    requestId,
    theme: outcome.theme,
    title,
    preview: outcome.preview,
    cache: outcome.cache,
    attempts: outcome.attempts,
    provider: outcome.provider,
    model: outcome.model,
    sample: outcome.provider === 'mock',
    charts: outcome.charts.map(chartView),
    ...(outline ? { outline } : {}),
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
