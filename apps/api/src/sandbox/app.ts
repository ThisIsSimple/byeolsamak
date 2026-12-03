import {
  API_PREFIX,
  LEGACY_API_PREFIX,
  compatibilityBodySchema,
  dailyBodySchema,
  readingBodySchema,
  type DailyReadingResponse,
  type PersonInput,
  type ReadingOptions,
  type ReadingResponse,
} from '@byeolsamak/contracts'
import { ChartError, calculateChart, calculateDailyChart, calculateToday, type Chart } from '@byeolsamak/saju-engine'
import { Hono, type Context } from 'hono'
import { cors } from 'hono/cors'
import { inputError } from '../api/input.js'
import { DAILY_THEME, DAILY_TITLE, dailyBirthRequest, type DailyFacts } from '../reading/daily.js'
import { DEFAULT_PERSONA_ID, UNKNOWN_PERSONA, listPersonas, resolvePersona, type PersonaChoice } from '../reading/personas.js'
import { THEMES, isThemeId } from '../reading/themes.js'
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
import { SANDBOX_TEMPLATE_VERSION, dailySandboxSeed, sandboxSeed } from './seed.js'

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
    message: '풀이 출력이 검증에 실패했습니다. (샌드박스가 흉내 낸 오류)',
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
  const app = new Hono()
  const api = new Hono()
  const signingSecret = normalizeSecret(deps.signingSecret)
  const now = deps.now ?? (() => Date.now())
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  const log = deps.log ?? ((entry: Record<string, unknown>) => console.error(JSON.stringify(entry)))
  const corsOrigins = deps.corsOrigins ?? '*'
  const allowed = corsOrigins === '*' ? null : new Set(corsOrigins)

  // 오류와 프리플라이트를 포함한 모든 응답에 환경 표시를 붙인다.
  app.use('*', async (c, next) => {
    await next()
    c.res.headers.set('X-Saju-Environment', 'sandbox')
  })

  app.use(
    '*',
    cors({
      origin: (origin) => (allowed === null ? '*' : allowed.has(origin) ? origin : null),
      allowMethods: ['GET', 'POST', 'OPTIONS'],
      allowHeaders: ['content-type', 'authorization', 'x-saju-simulate', 'if-none-match'],
      exposeHeaders: ['X-Saju-Environment', 'X-Saju-Sandbox-Seed', 'ETag', 'Retry-After'],
      maxAge: 86400,
    }),
  )

  const deny = (c: Context, failure: AuthFailure): Response => {
    if (failure.status === 401) c.header('WWW-Authenticate', 'Bearer')
    return c.json({ error: { code: failure.code, message: failure.message } }, failure.status)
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

  /**
   * API 키 → 액세스 토큰. 키는 본문 `{ "api_key": "..." }` 또는 `Authorization: Bearer <API 키>`.
   * 본문에 api_key가 있으면 그것을 쓴다. 키는 응답과 로그에 되돌려 적지 않는다.
   */
  api.post(TOKEN_ENDPOINT, async (c) => {
    c.header('Cache-Control', 'no-store')
    const body = await readBody(c)
    if (!body.ok) return c.json(body.body, body.status)
    let apiKey = bearerToken(c.req.header('authorization'))
    if (body.text.trim() !== '') {
      let value: unknown
      try {
        value = JSON.parse(body.text)
      } catch {
        return c.json(INVALID_JSON, 400)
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
      if (error instanceof ChartError) return c.json({ error: { code: error.code, message: error.message } }, 400)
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
    const etag = job.persona.requested && persona === DEFAULT_PERSONA_ID ? `"${seed}.${persona}"` : `"${seed}"`
    c.header('X-Saju-Sandbox-Seed', seed)
    c.header('ETag', etag)
    // 토큰이 있어야 받는 응답이라 공유 캐시에 두지 않는다. 클라이언트는 ETag로 다시 확인한다.
    c.header('Cache-Control', 'private, max-age=0')
    if (etagMatches(c.req.header('if-none-match'), etag)) return c.body(null, 304)

    const body: ReadingResponse = {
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
      charts,
      reading: renderSandboxReading(charts, job.theme, job.preview, seed, persona),
      usage: ZERO_USAGE,
    }
    return c.json(body)
  }

  const simulated = (c: Context, name: SimulatedError): Response => {
    const error = SIMULATED_ERRORS[name]
    if (error.status === 429) c.header('Retry-After', String(RETRY_AFTER_SECONDS))
    return c.json({ error: { code: error.code, message: error.message } }, error.status)
  }

  /** 본문을 읽기 전에 끝나는 흉내. 응답이 정해지면 돌려주고, 아니면 null. */
  const early = (c: Context, simulation: Simulation): Response | null => {
    if (simulation.kind === 'invalid') {
      return c.json(
        {
          error: {
            code: 'invalid_simulate',
            message: 'X-Saju-Simulate 값은 rate_limited, upstream_error, timeout, invalid_model_output, slow:<ms> 중 하나입니다.',
          },
        },
        400,
      )
    }
    if (simulation.kind === 'error' && simulation.error === 'rate_limited') return simulated(c, 'rate_limited')
    return null
  }

  const fail = (c: Context, error: unknown): Response => {
    // 내부 오류 문장은 응답에 싣지 않는다.
    log({ event: 'sandbox_internal_error', message: error instanceof Error ? error.message : String(error) })
    return c.json({ error: { code: 'internal', message: '예시 풀이를 만들지 못했습니다.' } }, 500)
  }

  api.post('/readings/compatibility', async (c) => {
    const simulation = parseSimulate(c.req.header('x-saju-simulate'))
    const done = early(c, simulation)
    if (done) return done
    const json = await readJson(c)
    if (!json.ok) return c.json(json.body, json.status)
    const parsed = compatibilityBodySchema.safeParse(json.value)
    if (!parsed.success) return c.json(inputError(parsed.error), 400)
    const persona = resolvePersona(parsed.data.persona, clientIdOf(c))
    if (!persona.ok) return c.json(UNKNOWN_PERSONA, 400)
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
    if (!json.ok) return c.json(json.body, json.status)
    const parsed = dailyBodySchema.safeParse(json.value)
    if (!parsed.success) return c.json(inputError(parsed.error), 400)
    const choice = resolvePersona(parsed.data.persona, clientIdOf(c))
    if (!choice.ok) return c.json(UNKNOWN_PERSONA, 400)
    try {
      const { on, options } = parsed.data
      const preview = parsed.data.preview === true
      const person = dailyBirthRequest(parsed.data.person)
      let facts: DailyFacts
      try {
        facts = { today: calculateToday(on), chart: calculateDailyChart(person, options ?? {}) }
      } catch (error) {
        if (error instanceof ChartError) return c.json({ error: { code: error.code, message: error.message } }, 400)
        throw error
      }
      if (simulation.kind === 'error') return simulated(c, simulation.error)
      if (simulation.kind === 'slow') await sleep(simulation.ms)

      const persona = choice.id
      const seed = await dailySandboxSeed({ on, preview, person, options, ...(persona === DEFAULT_PERSONA_ID ? {} : { persona }) })
      const etag = choice.requested && persona === DEFAULT_PERSONA_ID ? `"${seed}.${persona}"` : `"${seed}"`
      c.header('X-Saju-Sandbox-Seed', seed)
      c.header('ETag', etag)
      c.header('Cache-Control', 'private, max-age=0')
      if (etagMatches(c.req.header('if-none-match'), etag)) return c.body(null, 304)

      const body: DailyReadingResponse = {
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
        charts: [facts.chart],
        today: facts.today,
        reading: renderSandboxDaily(facts, seed, persona),
        usage: ZERO_USAGE,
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
    const simulation = parseSimulate(c.req.header('x-saju-simulate'))
    const done = early(c, simulation)
    if (done) return done
    const json = await readJson(c)
    if (!json.ok) return c.json(json.body, json.status)
    const parsed = readingBodySchema.safeParse(json.value)
    if (!parsed.success) return c.json(inputError(parsed.error), 400)
    const persona = resolvePersona(parsed.data.persona, clientIdOf(c))
    if (!persona.ok) return c.json(UNKNOWN_PERSONA, 400)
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

type ErrorBody = { error: { code: string; message: string } }
type TextBody = { ok: true; text: string } | { ok: false; status: 413; body: ErrorBody }
type JsonBody = { ok: true; value: unknown } | { ok: false; status: 400 | 413; body: ErrorBody }

const INVALID_JSON: ErrorBody = { error: { code: 'invalid_json', message: 'JSON 본문이 아닙니다.' } }

async function readJson(c: Context): Promise<JsonBody> {
  const body = await readBody(c)
  if (!body.ok) return body
  try {
    return { ok: true, value: JSON.parse(body.text) }
  } catch {
    return { ok: false, status: 400, body: INVALID_JSON }
  }
}

/** 본문을 16KB까지만 읽는다. 넘으면 나머지를 읽지 않고 413. */
async function readBody(c: Context): Promise<TextBody> {
  const tooLarge: TextBody = {
    ok: false,
    status: 413,
    body: { error: { code: 'payload_too_large', message: `본문은 ${MAX_BODY_BYTES}바이트까지 받습니다.` } },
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
