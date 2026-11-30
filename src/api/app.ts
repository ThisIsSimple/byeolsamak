import { Hono } from 'hono'
import { ChartError, calculateChart, type BirthRequest, type CalcOptions, type Chart } from '../calc/chart.js'
import type { ReadingCache } from '../cache/memory.js'
import { priceRatesFromEnv, type PriceRates } from '../llm/pricing.js'
import type { LlmProvider } from '../llm/types.js'
import { ReadingError, generateReading, type ReadingOutcome } from '../reading/service.js'
import { THEMES, isThemeId } from '../reading/themes.js'
import { compatibilityBodySchema, inputError, readingBodySchema } from './input.js'

export interface AppDeps {
  provider: LlmProvider
  cache: ReadingCache
  ttlSeconds?: number
  rates?: PriceRates
}

export function createApp(deps: AppDeps) {
  const app = new Hono()
  const api = new Hono()
  const ttlSeconds = deps.ttlSeconds ?? 7 * 24 * 60 * 60
  const rates = deps.rates ?? priceRatesFromEnv({})
  const sample = deps.provider.id === 'mock'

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
      compatibility: { path: '/api/v1/readings/compatibility', title: '궁합', priceWon: 990 },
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
        theme: 'compatibility',
        preview: parsed.data.preview === true,
        charts,
        provider: deps.provider,
        cache: deps.cache,
        ttlSeconds,
        rates,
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
        theme,
        preview: parsed.data.preview === true,
        charts,
        provider: deps.provider,
        cache: deps.cache,
        ttlSeconds,
        rates,
      })
      return c.json(toResponse(outcome))
    } catch (error) {
      return fail(c, error)
    }
  })

  app.route('/api/v1', api)
  return app
}

function chartFrom(person: BirthRequest, options: CalcOptions | undefined): Chart {
  return calculateChart(person, options ?? {})
}

function toResponse(outcome: ReadingOutcome) {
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

function fail(c: { json: (body: unknown, status: number) => Response }, error: unknown): Response {
  if (error instanceof ChartError) {
    return c.json({ error: { code: error.code, message: error.message } }, 400)
  }
  if (error instanceof ReadingError) {
    return c.json({ error: { code: error.code, message: error.message } }, 502)
  }
  const message = error instanceof Error ? error.message : '알 수 없는 오류'
  return c.json({ error: { code: 'internal', message } }, 500)
}
