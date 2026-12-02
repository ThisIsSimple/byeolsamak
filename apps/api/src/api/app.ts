import {
  API_PREFIX,
  LEGACY_API_PREFIX,
  compatibilityBodySchema,
  readingBodySchema,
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
import { THEMES, isThemeId } from '../reading/themes.js'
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

export function createApp(deps: AppDeps) {
  const app = new Hono()
  const api = new Hono()
  const ttlSeconds = deps.ttlSeconds ?? DEFAULT_CACHE_TTL_SECONDS
  const rates = deps.rates ?? priceRatesFromEnv({})
  const sample = deps.provider.id === 'mock'
  const log = deps.log ?? defaultLog
  // 같은 키로 동시에 들어온 요청은 이 isolate 안에서 한 번만 생성한다.
  const inflight: InflightMap = new Map()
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
    allowHeaders: ['content-type'],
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
    if (!json.ok) return c.json(json.body, 400)
    const parsed = compatibilityBodySchema.safeParse(json.value)
    if (!parsed.success) return c.json(inputError(parsed.error), 400)
    try {
      const options = parsed.data.options
      const charts = [
        chartFrom(parsed.data.personA, options),
        chartFrom(parsed.data.personB, options),
      ]
      const outcome = await generateReading({
        ...shared,
        keepAlive: keepAliveOf(c),
        theme: 'compatibility',
        preview: parsed.data.preview === true,
        charts,
      })
      return c.json(toResponse(outcome))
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
    try {
      const charts = [chartFrom(parsed.data.person, parsed.data.options)]
      const outcome = await generateReading({
        ...shared,
        keepAlive: keepAliveOf(c),
        theme,
        preview: parsed.data.preview === true,
        charts,
      })
      return c.json(toResponse(outcome))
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

function toResponse(outcome: ReadingOutcome): ReadingResponse {
  const title = outcome.theme === 'compatibility' ? '궁합' : THEMES[outcome.theme].title
  return {
    theme: outcome.theme,
    title,
    preview: outcome.preview,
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
