import { calculateChart, type Chart } from '@byeolsamak/saju-engine'
import { readingResponseSchema } from '@byeolsamak/contracts'
import { describe, expect, it, vi } from 'vitest'
import { createApp } from '../src/api/app.js'
import { signLiveApiKey } from '../src/auth/live.js'
import { readingCacheKey, sha256Hex, stableStringify } from '../src/cache/key.js'
import { MemoryCache } from '../src/cache/memory.js'
import worker from '../src/index.js'
import { DEFAULT_CACHE_TTL_SECONDS, cacheTtlSeconds } from '../src/llm/index.js'
import { MockProvider, renderMockReading } from '../src/llm/mock.js'
import { LlmError, type LlmProvider, type LlmRequest, type LlmResponse } from '../src/llm/types.js'
import { buildMessages, promptContext } from '../src/reading/prompts.js'
import { ReadingError, defaultLog, generateReading, type InflightMap } from '../src/reading/service.js'
import type { Reading } from '../src/reading/schema.js'
import type { ThemeId } from '../src/reading/themes.js'
import { CALC_VERSION, ENGINE, PROMPT_VERSION } from '../src/version.js'

// 지어낸 입력이다. 실제 사람의 생일이 아니다.
const person = {
  nickname: '모래',
  gender: 'female',
  calendar: 'solar',
  date: '1995-03-15',
  time: '14:30',
  birthplace: { name: '서울', longitude: 126.978 },
} as const
const other = { ...person, nickname: '별', gender: 'male', date: '1990-05-15' } as const

/** 일주 乙巳(을사), 목 3 화 1 토 2 금 0 수 2. */
const chart = calculateChart(person)
const rates = { inputUsdPerMtok: 0.75, outputUsdPerMtok: 3.75, usdKrw: 1400 }
const INVALID_MESSAGE = '풀이를 끝까지 다듬지 못했습니다. 다시 시도해 주세요.'

function mockReading(theme: ThemeId | 'compatibility', preview: boolean, charts: Chart[]): Reading {
  return renderMockReading(promptContext({ theme, preview, charts }))
}

// 한 번에 받는 풀이(미리보기)로 서비스의 재시도와 검사를 본다. 본편은 조각으로 받고, parts.test.ts가 본다.
const goodReading = mockReading('natal', true, [chart])
const good = JSON.stringify(goodReading)
const withSummary = (extra: string) => JSON.stringify({ ...goodReading, summary: `${goodReading.summary} ${extra}` })

function run(overrides: Partial<Parameters<typeof generateReading>[0]> & { provider: LlmProvider }) {
  return generateReading({
    theme: 'natal',
    preview: true,
    charts: [chart],
    cache: new MemoryCache(),
    ttlSeconds: 60,
    rates,
    log: () => {},
    ...overrides,
  })
}

type Step = string | Error | { text: string; delayMs: number }

/** 정해 둔 응답을 차례로 낸다. Error는 그대로 던진다. */
class Scripted implements LlmProvider {
  readonly id = 'mock' as const
  readonly model = 'scripted'
  readonly requests: LlmRequest[] = []
  constructor(private readonly steps: Step[]) {}
  get calls(): number {
    return this.requests.length
  }
  async complete(request: LlmRequest): Promise<LlmResponse> {
    this.requests.push(request)
    const step = this.steps.shift() ?? ''
    if (step instanceof Error) throw step
    const reply = typeof step === 'string' ? { text: step, delayMs: 0 } : step
    if (reply.delayMs) await new Promise((resolve) => setTimeout(resolve, reply.delayMs))
    return { text: reply.text, estimatedTokens: true, usage: { inputTokens: 10, outputTokens: 10, thoughtsTokens: 0 } }
  }
}

class TtlCache extends MemoryCache {
  readonly ttls: number[] = []
  override async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    this.ttls.push(ttlSeconds)
    await super.set(key, value, ttlSeconds)
  }
}

const post = (path: string, payload: unknown) =>
  new Request(`https://api.byeolsamak.com${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  })

function workerContext() {
  const kept: Array<Promise<unknown>> = []
  return { kept, ctx: { waitUntil: (work: Promise<unknown>) => void kept.push(work), passThroughOnException: () => {}, props: {} } }
}

describe('which provider errors are tried again', () => {
  it('stops at the first 400, 401 or 404, and tries once more after 429, 5xx, a network failure or an empty answer', async () => {
    for (const status of [400, 401, 404]) {
      const logs: Array<Record<string, unknown>> = []
      const provider = new Scripted([new LlmError('http', `Gemini 오류 (${status})`, status, 'provider body: bad request detail'), good])
      const error = await run({ provider, log: (entry) => logs.push(entry) }).catch((caught) => caught)
      expect(error, String(status)).toBeInstanceOf(ReadingError)
      expect(error, String(status)).toMatchObject({ status: 502, code: 'upstream_error' })
      expect(error.message).not.toContain('provider body')
      expect(provider.calls, String(status)).toBe(1)
      // 제공자 오류 본문은 로그에만 남는다.
      expect(logs).toEqual([expect.objectContaining({ event: 'llm_error', attempt: 1, kind: 'http', status, detail: 'provider body: bad request detail' })])
    }

    // 상태 코드가 없는 http 오류도 잠깐의 문제로 본다.
    const transient = [
      new LlmError('http', 'Gemini 오류 (408)', 408, 'request timeout'),
      new LlmError('http', 'Gemini 오류 (429)', 429, 'rate limited'),
      new LlmError('http', 'Gemini 오류 (500)', 500, 'internal'),
      new LlmError('http', 'Gemini 오류 (503)', 503, 'overloaded'),
      new LlmError('http', 'Gemini 오류'),
      new LlmError('network', 'Gemini에 닿지 못했습니다.'),
      new LlmError('empty', 'Gemini가 빈 답을 보냈습니다.'),
    ]
    for (const failure of transient) {
      const provider = new Scripted([failure, good])
      const outcome = await run({ provider })
      expect(outcome.attempts, failure.message).toBe(2)
      expect(provider.calls, failure.message).toBe(2)
      // 실패한 호출은 토큰을 세지 않는다. 다시 보낼 때는 '이전 출력' 없이 처음 프롬프트다.
      expect(outcome.usage.inputTokens).toBe(10)
      expect(provider.requests[1].messages).toHaveLength(2)
    }
    // 두 번 다 실패하면 502. 두 번째가 영구 오류여도 세 번째는 없다.
    const down = new Scripted([new LlmError('network', '끊김'), new LlmError('http', 'Gemini 오류 (403)', 403), good])
    expect(await run({ provider: down }).catch((caught) => caught)).toMatchObject({ status: 502, code: 'upstream_error' })
    expect(down.calls).toBe(2)
  })
})

describe('a reading that fails the fact checks', () => {
  it('is sent back once with the reason when a Hangul pillar or a spelled-out count is wrong', async () => {
    const cases: Array<[string, string]> = [
      ['손님의 일주는 갑자예요.', '일주 갑자가 계산 결과와 다릅니다.'],
      ['목 3개, 화 1개, 토 2개, 금 1개, 수 2개예요.', '오행 개수가 계산 결과와 다릅니다.'],
      ['금이 4개나 돼요.', '오행 금 4개가 계산 결과와 다릅니다.'],
    ]
    for (const [sentence, reason] of cases) {
      const provider = new Scripted([withSummary(sentence), good])
      const cache = new TtlCache()
      const outcome = await run({ provider, cache })
      expect(outcome.attempts, sentence).toBe(2)
      expect(provider.requests[1].messages.at(-1)?.content, sentence).toContain(`실패 이유: ${reason}`)
      expect(outcome.reading.summary).not.toContain(sentence)
      // 틀린 출력은 캐시에 남지 않는다.
      expect(cache.ttls).toEqual([60])
      expect(outcome.usage.inputTokens).toBe(20)
    }
    // 맞게 적은 한글 간지와 개수는 사실 검사를 지난다. 다만 본문에 용어를 적었으므로 쉬운 말 검사가 돌려보낸다.
    const right = new Scripted([withSummary('손님의 일주는 을사예요. 목이 3개, 금은 0개예요.'), good])
    expect((await run({ provider: right })).attempts).toBe(2)
    expect(right.requests[1].messages.at(-1)?.content).toContain("실패 이유: 본문에 사주 용어('일주')가 있다.")
    // 용어 없이 쓴 문장은 한 번에 통과한다.
    const plain = new Scripted([withSummary('손님은 나무가 많고 쇠가 없는 사람이에요.')])
    expect((await run({ provider: plain })).attempts).toBe(1)
  })

  it('answers 502 with one fixed sentence over HTTP and keeps the reason in the log', async () => {
    const logs: Array<Record<string, unknown>> = []
    const bad = withSummary('손님의 일주는 갑자예요.')
    for (const prefix of ['/v1', '/api/v1']) {
      logs.length = 0
      const app = createApp({ provider: new Scripted([bad, bad]), cache: new MemoryCache(), log: (entry) => logs.push(entry) })
      const response = await app.fetch(post(`${prefix}/readings/natal`, { person, preview: true }))
      expect(response.status).toBe(502)
      const text = await response.text()
      expect(JSON.parse(text)).toEqual({ error: { code: 'invalid_model_output', message: INVALID_MESSAGE }, requestId: response.headers.get('x-request-id') })
      // 검증 사유(모델에게 주는 지시문)와 틀린 간지는 손님에게 가지 않는다.
      expect(text).not.toContain('갑자')
      expect(text).not.toContain('계산 결과')
      expect(logs.filter((entry) => entry.event === 'reading_invalid')).toEqual([
        expect.objectContaining({ theme: 'natal', preview: true, attempt: 1, reason: '일주 간지가 계산 결과와 다릅니다.' }),
        expect.objectContaining({ attempt: 2, reason: '일주 간지가 계산 결과와 다릅니다.' }),
      ])
    }
    // 스키마가 틀려도, 빈 답이어도 같은 문장이다.
    for (const output of ['{"intro":"짧다"}', '']) {
      const response = await createApp({ provider: new Scripted([output, output]), cache: new MemoryCache(), log: () => {} }).fetch(
        post('/v1/readings/compatibility', { personA: person, personB: other }),
      )
      expect(response.status).toBe(502)
      expect(await response.json()).toMatchObject({ error: { code: 'invalid_model_output', message: INVALID_MESSAGE } })
    }
  })

  it('writes diagnostics to stderr as one JSON line when no log is given', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      defaultLog({ event: 'probe', n: 1 })
      expect(spy).toHaveBeenLastCalledWith('{"event":"probe","n":1}')
      spy.mockClear()

      // createApp과 generateReading 둘 다 log가 없으면 같은 기본 로그를 쓴다.
      const response = await createApp({ provider: new Scripted(['nope', 'nope']), cache: new MemoryCache() }).fetch(post('/v1/readings/natal', { person, preview: true }))
      expect(response.status).toBe(502)
      await generateReading({ theme: 'natal', preview: true, charts: [chart], provider: new Scripted(['nope', good]), cache: new MemoryCache(), ttlSeconds: 60, rates })
      const lines = spy.mock.calls.map((call) => JSON.parse(String(call[0])) as Record<string, unknown>)
      expect(lines).toHaveLength(3)
      for (const line of lines) expect(line).toMatchObject({ event: 'reading_invalid', theme: 'natal', reason: 'JSON으로 읽히지 않습니다.' })
    } finally {
      spy.mockRestore()
    }
  })
})

describe('keeping a generation alive', () => {
  it('hands over one promise per generation, not per request', async () => {
    const kept: Array<Promise<unknown>> = []
    const keepAlive = (work: Promise<unknown>) => void kept.push(work)
    const inflight: InflightMap = new Map()
    const cache = new MemoryCache()
    const provider = new Scripted([{ text: good, delayMs: 30 }])
    const [first, second] = await Promise.all([
      run({ provider, cache, inflight, keepAlive }),
      run({ provider, cache, inflight, keepAlive, charts: [calculateChart({ ...person, nickname: '바람' })] }),
    ])
    // 같은 키로 기다리던 둘째 요청은 첫 요청이 맡긴 작업을 같이 받는다.
    expect(provider.calls).toBe(1)
    expect([first.cache, second.cache]).toEqual(['miss', 'hit'])
    expect(kept).toHaveLength(1)
    expect(inflight.size).toBe(0)

    // 제공자가 영구 오류를 내도 맡긴 프라미스는 거절되지 않는다.
    const denied = new Scripted([new LlmError('http', 'Gemini 오류 (403)', 403)])
    await expect(run({ provider: denied, inflight, keepAlive })).rejects.toMatchObject({ code: 'upstream_error' })
    expect(kept).toHaveLength(2)
    await expect(Promise.all(kept)).resolves.toHaveLength(2)
    expect(inflight.size).toBe(0)
  })

  it('reaches ctx.waitUntil from the compatibility route, and a second call reads the stored reading', async () => {
    const app = createApp({ provider: new MockProvider(), cache: new MemoryCache() })
    const { kept, ctx } = workerContext()
    const body = { personA: person, personB: other }
    const first = await app.fetch(post('/v1/readings/compatibility', body), {}, ctx)
    expect(first.status).toBe(200)
    expect(readingResponseSchema.parse(await first.json())).toMatchObject({ theme: 'compatibility', cache: 'miss' })
    expect(kept).toHaveLength(1)

    // 저장된 궁합 풀이는 궁합 스키마로 다시 읽힌다(달 표 없음). 닉네임만 바뀐다.
    const again = await app.fetch(post('/v1/readings/compatibility', { personA: { ...person, nickname: '바람' }, personB: other }), {}, ctx)
    const hit = readingResponseSchema.parse(await again.json())
    expect(hit).toMatchObject({ cache: 'hit', attempts: 0 })
    expect(hit.reading.months).toBeUndefined()
    expect(hit.reading.factLine.startsWith('바람 사주')).toBe(true)
    expect(kept).toHaveLength(1)
    await expect(Promise.all(kept)).resolves.toHaveLength(1)

    // 입력이 틀리면 생성 전에 400이다. 맡길 것이 없다.
    const bad = await app.fetch(post('/v1/readings/compatibility', { personA: person, personB: { ...other, date: '1800-01-01' } }), {}, ctx)
    expect(bad.status).toBe(400)
    expect(kept).toHaveLength(1)
  })

  it('passes the Workers execution context through the Worker entry', async () => {
    // Worker 엔트리는 늘 토큰 인증을 건다(시크릿이 없을 때 닫히는 것은 live-auth.test.ts가 본다). 앱은 isolate에서 한 번만 만든다.
    const secret = 'test-worker-secret-not-real'
    const env = { LLM_PROVIDER: 'mock', API_KEY_SIGNING_SECRET: secret }
    const { kept, ctx } = workerContext()
    const issued = await worker.fetch(post('/v1/auth/token', { api_key: await signLiveApiKey(secret, 'saju-web') }), env, ctx)
    const { access_token: token } = (await issued.json()) as { access_token: string }
    const authed = (path: string, body: unknown) => {
      const request = post(path, body)
      request.headers.set('authorization', `Bearer ${token}`)
      return request
    }
    // 토큰 발급은 맡기는 것이 없다.
    expect(kept).toHaveLength(0)
    const first = await worker.fetch(authed('/v1/readings/natal', { person, preview: true }), env, ctx)
    expect(first.status).toBe(200)
    expect(readingResponseSchema.parse(await first.json())).toMatchObject({ cache: 'miss', provider: 'mock', sample: true })
    // ctx를 넘기지 않으면 생성이 waitUntil에 걸리지 않는다.
    expect(kept).toHaveLength(1)
    await expect(Promise.all(kept)).resolves.toHaveLength(1)

    const again = await worker.fetch(authed('/v1/readings/natal', { person, preview: true }), env, ctx)
    expect(((await again.json()) as { cache: string }).cache).toBe('hit')
    expect(kept).toHaveLength(1)
    // 풀이가 아닌 경로는 맡기는 것이 없다.
    expect((await worker.fetch(new Request('https://api.byeolsamak.com/v1/health'), env, ctx)).status).toBe(200)
    expect(kept).toHaveLength(1)
  })
})

describe('cache lifetime and prompt version', () => {
  it('keeps a reading for seven days unless CACHE_TTL_SECONDS says otherwise', async () => {
    expect(DEFAULT_CACHE_TTL_SECONDS).toBe(604_800)
    for (const value of [undefined, '', 'abc', '0', '-5', 'NaN', 'Infinity']) {
      expect(cacheTtlSeconds({ CACHE_TTL_SECONDS: value }), String(value)).toBe(604_800)
    }
    expect(cacheTtlSeconds({ CACHE_TTL_SECONDS: '120' })).toBe(120)
    expect(cacheTtlSeconds({ CACHE_TTL_SECONDS: '90.9' })).toBe(90)

    // createApp도 ttlSeconds가 없으면 같은 기본값으로 쓴다.
    const byDefault = new TtlCache()
    await createApp({ provider: new MockProvider(), cache: byDefault }).fetch(post('/v1/readings/natal', { person, preview: true }))
    expect(byDefault.ttls).toEqual([604_800])
    const given = new TtlCache()
    await createApp({ provider: new MockProvider(), cache: given, ttlSeconds: 120 }).fetch(post('/v1/readings/natal', { person, preview: true }))
    expect(given.ttls).toEqual([120])
  })

  it('tells the model what 손님 may mean, and does not reuse readings stored under the earlier prompt', async () => {
    const system = buildMessages({ theme: 'natal', preview: false, charts: [chart] })[0].content
    expect(system).toContain("'손님'이라는 낱말은 이 사람을 부를 때만 쓴다.")
    expect(system).toContain("'고객', '사람들'이라고 쓴다.")

    // 캐시 키는 프롬프트 버전을 품는다. 버전이 하나 앞이면 다른 키다.
    const material = { theme: 'natal', preview: false }
    const keyFor = async (prompt: string) => `reading:${await sha256Hex(stableStringify({ calc: CALC_VERSION, prompt, engine: ENGINE, material }))}`
    expect(await readingCacheKey(material)).toBe(await keyFor(PROMPT_VERSION))
    expect(await readingCacheKey(material)).not.toBe(await keyFor(String(Number(PROMPT_VERSION) - 1)))
  })
})
