import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dailyReadingResponseSchema, readingResponseSchema, themesResponseSchema } from '@byeolsamak/contracts'
import { calculateChart, calculateDailyChart, calculateToday, type DailyBirthRequest } from '@byeolsamak/saju-engine'
import { describe, expect, it } from 'vitest'
import { createApp } from '../src/api/app.js'
import { signLiveApiKey } from '../src/auth/live.js'
import { MemoryCache } from '../src/cache/memory.js'
import { MockProvider } from '../src/llm/mock.js'
import type { LlmProvider } from '../src/llm/types.js'
import { DAILY_LIMITS, dailyBirthRequest, validateDaily } from '../src/reading/daily.js'
import { buildDailyMessages, dailyPromptContext } from '../src/reading/daily-prompts.js'
import { draftDaily } from '../src/reading/daily-sample.js'
import { dailyCacheKey, generateDailyReading } from '../src/reading/daily-service.js'
import { SARAK_DAILY_SHAPE } from '../src/reading/persona-voice.js'
import { ReadingError } from '../src/reading/service.js'
import { THEME_IDS, isThemeId } from '../src/reading/themes.js'
import { SANDBOX_DEMO_KEY, createSandboxApp, signApiKey } from '../src/sandbox/app.js'
import { renderSandboxDaily } from '../src/sandbox/render.js'
import { SANDBOX_TEMPLATE_VERSION } from '../src/sandbox/seed.js'
import { CALC_VERSION, DAILY_PROMPT_VERSION, PROMPT_VERSION } from '../src/version.js'

const SECRET = 'test-daily-secret-not-real'
const NOW = Date.UTC(2026, 11, 1, 12, 0, 0)
const here = (path: string) => fileURLToPath(new URL(path, import.meta.url))
const sha256 = (text: string | Buffer) => createHash('sha256').update(text).digest('hex')

type Json = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
const json = async (response: Response | Promise<Response>): Promise<Json> => (await response).json() as Promise<Json>

const DAILY = '/v1/readings/daily'
const ON = '2026-12-01'
/** 츠구미가 보내는 모양. */
const tsugumiBody = {
  on: ON,
  persona: 'sarak',
  preview: true,
  person: { calendar: 'lunar', isLeapMonth: false, date: '1994-07-11', hourBranch: '未' },
} as const
/** 주제 풀이가 요구하는 칸을 모두 채운 사람. 음력 1994-07-11 14:00 서울 여성. */
const fullPerson = {
  nickname: '모래',
  gender: 'female',
  calendar: 'lunar',
  date: '1994-07-11',
  time: '14:00',
  birthplace: { name: '서울', longitude: 126.978 },
} as const
const pillarsOf = (chart: Json) => ['year', 'month', 'day', 'hour'].map((key) => chart.pillars[key]?.hanja ?? null)
const FORBIDDEN_KEYS = /"(?:daeun|fortune2027|tenGods2027|scores|lucky|months|summary|sections|intro|outro|priceWon)"/
const HAN = /\p{Script=Han}/u
const INVALID_OUTPUT_MESSAGE = '풀이를 끝까지 다듬지 못했습니다. 다시 시도해 주세요.'

async function expectError(response: Response | Promise<Response>, status: number, code: string): Promise<Json> {
  const resolved = await response
  expect(resolved.status).toBe(status)
  const body = await json(resolved)
  // 오류 본문은 무엇이 틀렸는지와 요청 ID다. 헤더 x-request-id와 같은 값이다.
  expect(Object.keys(body)).toEqual(['error', 'requestId'])
  expect(resolved.headers.get('x-request-id')).toBe(body.requestId)
  expect(body.error.code).toBe(code)
  expect(body.error.message).toBeTruthy()
  expect(body.error.message).not.toMatch(/모래가 가라앉지/)
  return body
}

describe('sandbox: POST /v1/readings/daily', () => {
  const app = createSandboxApp({ signingSecret: SECRET, now: () => NOW, log: () => {}, sleep: async () => {} })

  async function bearer(apiKey: string): Promise<Record<string, string>> {
    const response = await app.request('/v1/auth/token', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ api_key: apiKey }),
    })
    expect(response.status).toBe(200)
    return { authorization: `Bearer ${(await json(response)).access_token}` }
  }
  const tsugumi = async () => bearer(await signApiKey(SECRET, 'tsugumi'))
  const demo = () => bearer(SANDBOX_DEMO_KEY)
  const post = (path: string, body: unknown, headers: Record<string, string>) =>
    app.request(path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })

  it('answers the tsugumi-shaped request: sarak, lunar date, hourBranch, no gender, birthplace or nickname', async () => {
    const response = await post(DAILY, tsugumiBody, await tsugumi())
    expect(response.status).toBe(200)
    expect(response.headers.get('x-saju-environment')).toBe('sandbox')
    const text = await response.text()
    const body = JSON.parse(text) as Json
    dailyReadingResponseSchema.parse(body)
    expect(body).toMatchObject({
      theme: 'daily',
      on: ON,
      preview: true,
      persona: 'sarak',
      cache: 'none',
      provider: 'sandbox-template',
      model: 'none',
      sample: true,
      environment: 'sandbox',
      sandboxTemplateVersion: SANDBOX_TEMPLATE_VERSION,
    })
    expect(body.charts).toHaveLength(1)
    expect(pillarsOf(body.charts[0])).toEqual(['甲戌', '壬申', '乙亥', '癸未'])
    // 그날의 일진과 오행은 엔진 값이다. 2026-12-01은 己酉, 천간 己의 오행은 토.
    expect(body.today).toEqual({
      pillar: { hanja: '己酉', ko: '기유', stem: { hanja: '己', ko: '기', element: '토' }, branch: { hanja: '酉', ko: '유', element: '금' } },
      element: '토',
    })
    expect(Object.keys(body.reading)).toEqual(['line', 'body', 'factLine'])
    expect([...body.reading.line].length).toBeLessThanOrEqual(60)
    expect([...body.reading.body].length).toBeLessThanOrEqual(200)
    // 사락의 문장: 표시, 한자, 이름, 손님이 없다. 예시라는 표시는 sample·environment가 맡는다.
    const prose = `${body.reading.line}\n${body.reading.body}`
    expect(prose).not.toMatch(/샌드박스|예시|손님|님[은이을,]/)
    expect(prose).not.toMatch(HAN)
    expect(prose).toContain('흙')
    // 닉네임이 없으면 사실 줄은 '사주'로 시작한다.
    expect(body.reading.factLine).toBe('사주 연주 甲戌(갑술) 월주 壬申(임신) 일주 乙亥(을해) 시주 癸未(계미) | 오행 목 2 화 0 토 2 금 1 수 3')
    // 대운, 2027 세운·월운, 점수, 행운, 값이 없다.
    expect(text).not.toMatch(FORBIDDEN_KEYS)
    expect(text).not.toMatch(/대운|세운|nickname|gender|대추야자|결제|\d원/)
    expect(body.charts[0].caveats.join(' ')).toMatch(/시진\(未시\).*오서둔.*진태양시 보정을 하지 않고/)
    // 차트는 계산 결과 네 칸뿐이다. 받은 생일은 어디에도 되돌려 적지 않는다.
    expect(Object.keys(body.charts[0]).sort()).toEqual(['caveats', 'elements', 'pillars', 'uncertain'])
    expect(text).not.toMatch(/1994|07-11/)
    expect(body.requestId).toBe(`sbx-${body.seed.slice(0, 32)}`)
    expect(response.headers.get('x-request-id')).toBe(body.requestId)
  })

  it('answers the default voice without gender, nickname and birthplace, and without a persona field', async () => {
    const { persona: _persona, ...rest } = tsugumiBody
    const response = await post(DAILY, rest, await demo())
    expect(response.status).toBe(200)
    const text = await response.text()
    const body = JSON.parse(text) as Json
    dailyReadingResponseSchema.parse(body)
    expect('persona' in body).toBe(false)
    expect(text).not.toMatch(FORBIDDEN_KEYS)
    expect(text).not.toMatch(/대운|세운|nickname|gender/)
    expect(body.reading.factLine.startsWith('사주 연주 甲戌(갑술)')).toBe(true)
    expect([...body.reading.line].length).toBeLessThanOrEqual(60)
    expect([...body.reading.body].length).toBeLessThanOrEqual(200)
    // 여울이 문장에도 표시를 넣지 않는다.
    expect(`${body.reading.line}${body.reading.body}`).not.toMatch(/샌드박스|예시/)
    expect(body.reading.line).toContain('己酉')
    // persona를 적으면 같은 풀이에 칸만 더 있다.
    const explicit = await json(post(DAILY, { ...rest, persona: 'yeoul' }, await demo()))
    expect(explicit.persona).toBe('yeoul')
    expect(explicit.reading).toEqual(body.reading)
    expect(explicit.seed).toBe(body.seed)
  })

  it('carries the nickname only in the factLine, and gives back no gender, birthday, time or birthplace', async () => {
    const response = await post(DAILY, { on: ON, person: fullPerson }, await demo())
    const text = await response.text()
    const body = JSON.parse(text) as Json
    dailyReadingResponseSchema.parse(body)
    expect(Object.keys(body.charts[0]).sort()).toEqual(['caveats', 'elements', 'pillars', 'uncertain'])
    expect(JSON.stringify({ ...body, reading: null })).not.toContain('모래')
    for (const value of ['female', '1994', '07-11', '14:00', '서울', '126.978']) expect(text, value).not.toContain(value)
    expect(pillarsOf(body.charts[0])).toEqual(['甲戌', '壬申', '乙亥', '癸未'])
    expect(body.reading.factLine.startsWith('모래 사주 연주 甲戌(갑술)')).toBe(true)
    expect(`${body.reading.line}${body.reading.body}`).not.toContain('모래')
    expect(JSON.stringify(body)).not.toMatch(FORBIDDEN_KEYS)
    expect(body.preview).toBe(false)
  })

  it('reads hourBranch 未, 子, null and a missing time', async () => {
    const headers = await demo()
    const solar = { calendar: 'solar', date: '1994-08-17' }
    const lunar = { calendar: 'lunar', date: '1994-07-11' }
    const hour = async (person: unknown) => {
      const response = await post(DAILY, { on: ON, person }, headers)
      expect(response.status).toBe(200)
      return (await json(response)).charts[0]
    }
    expect(pillarsOf(await hour({ ...lunar, hourBranch: '未' }))).toEqual(['甲戌', '壬申', '乙亥', '癸未'])
    // 子: 일주는 입력한 날 乙亥, 시주는 丙子. 양력으로 넣어도 음력으로 넣어도 같다.
    expect(pillarsOf(await hour({ ...solar, hourBranch: '子' }))).toEqual(['甲戌', '壬申', '乙亥', '丙子'])
    expect(pillarsOf(await hour({ ...lunar, hourBranch: '子' }))).toEqual(['甲戌', '壬申', '乙亥', '丙子'])
    // hourBranch가 time보다 먼저다. null도 그렇다.
    expect(pillarsOf(await hour({ ...solar, hourBranch: '子', time: '14:00' }))).toEqual(['甲戌', '壬申', '乙亥', '丙子'])
    for (const person of [{ ...solar, hourBranch: null }, { ...solar, hourBranch: null, time: '14:00' }, { ...solar, time: null }, solar]) {
      const chart = await hour(person)
      expect(pillarsOf(chart)).toEqual(['甲戌', '壬申', '乙亥', null])
      expect(chart.caveats[0]).toBe('태어난 시간을 몰라 12:00으로 연·월·일주를 잡고 시주는 비웠다.')
    }
    // 대비: 기존 time 경로의 서울 00:00은 진태양시로 전날 甲戌 일주가 된다. 일일 경로에서도 time과 출생지를 주면 같다.
    const natal = await json(post('/v1/readings/natal', { person: { ...fullPerson, ...solar, time: '00:00' } }, headers))
    expect(pillarsOf(natal.charts[0])[2]).toBe('甲戌')
    expect(pillarsOf(await hour({ ...solar, time: '00:00', birthplace: fullPerson.birthplace }))[2]).toBe('甲戌')
    // 없는 시진은 입력 오류다.
    for (const hourBranch of ['자', 'zi', '', 13]) {
      await expectError(post(DAILY, { on: ON, person: { ...solar, hourBranch } }, headers), 400, 'invalid_input')
    }
  })

  it('refuses sarak for a demo token, and unknown ids, with the same body', async () => {
    const [denied, bogus] = [
      await post(DAILY, tsugumiBody, await demo()),
      await post(DAILY, { ...tsugumiBody, persona: 'nope' }, await tsugumi()),
    ]
    const body = await expectError(denied, 400, 'unknown_persona')
    // 요청 ID를 뺀 본문이 같다.
    expect((await expectError(bogus, 400, 'unknown_persona')).error).toEqual(body.error)
    await expectError(post(DAILY, { ...tsugumiBody, persona: 7 }, await tsugumi()), 400, 'invalid_input')
  })

  it('answers 400 for a bad `on`: invalid_input for the shape, invalid_chart for a missing or out-of-range day', async () => {
    const headers = await tsugumi()
    for (const on of ['2026-2-3', '20261201', '2026/12/01', 'today', '', 20261201, null]) {
      await expectError(post(DAILY, { ...tsugumiBody, on }, headers), 400, 'invalid_input')
    }
    const { on: _on, ...missing } = tsugumiBody
    await expectError(post(DAILY, missing, headers), 400, 'invalid_input')
    for (const on of ['2026-02-30', '2026-13-01', '2026-00-00', '2027-02-29', '1908-03-31', '2101-01-01', '9999-12-31']) {
      await expectError(post(DAILY, { ...tsugumiBody, on }, headers), 400, 'invalid_chart')
    }
    expect((await post(DAILY, { ...tsugumiBody, on: '2028-02-29' }, headers)).status).toBe(200)
  })

  it('answers 400 invalid_chart for lunar dates that do not exist, on natal, compatibility and daily', async () => {
    const headers = await demo()
    // 1994년 음력 4월은 29일까지다. 1994년에는 윤7월이 없다.
    for (const lunar of [
      { calendar: 'lunar', date: '1994-04-30' },
      { calendar: 'lunar', date: '1994-07-11', isLeapMonth: true },
      { calendar: 'lunar', date: '1994-13-01' },
    ]) {
      const bad = { ...fullPerson, ...lunar }
      await expectError(post('/v1/readings/natal', { person: bad }, headers), 400, 'invalid_chart')
      await expectError(post('/v1/readings/compatibility', { personA: bad, personB: fullPerson }, headers), 400, 'invalid_chart')
      await expectError(post('/v1/readings/compatibility', { personA: fullPerson, personB: bad }, headers), 400, 'invalid_chart')
      await expectError(post(DAILY, { on: ON, person: { ...lunar, hourBranch: '未' } }, headers), 400, 'invalid_chart')
    }
    // 음력 1994-02-30은 있는 날이다(그 달은 30일까지, 양력 1994-04-10). 200 그대로다.
    for (const [date, solarDate, day] of [['1994-02-29', '1994-04-09', '乙丑'], ['1994-02-30', '1994-04-10', '丙寅']]) {
      const natal = await post('/v1/readings/natal', { person: { ...fullPerson, date } }, headers)
      expect(natal.status).toBe(200)
      // 응답은 양력 날짜를 싣지 않는다. 날짜는 엔진에서, 일주는 응답에서 본다.
      expect(calculateChart({ ...fullPerson, date }).solarDate).toBe(solarDate)
      expect((await json(natal)).charts[0].pillars.day.hanja).toBe(day)
      expect((await post(DAILY, { on: ON, person: { calendar: 'lunar', date, hourBranch: '未' } }, headers)).status).toBe(200)
    }
    // 기준 명식은 그대로다.
    expect(pillarsOf((await json(post('/v1/readings/natal', { person: fullPerson }, headers))).charts[0])).toEqual(['甲戌', '壬申', '乙亥', '癸未'])
  })

  it('keeps gender, nickname and time required everywhere else', async () => {
    const headers = await demo()
    for (const key of ['gender', 'nickname', 'time'] as const) {
      const { [key]: _dropped, ...person } = fullPerson
      await expectError(post('/v1/readings/natal', { person }, headers), 400, 'invalid_input')
      await expectError(post('/v1/readings/new-year-2027', { person, preview: true }, headers), 400, 'invalid_input')
      await expectError(post('/v1/readings/compatibility', { personA: person, personB: fullPerson }, headers), 400, 'invalid_input')
      await expectError(post('/v1/readings/compatibility', { personA: fullPerson, personB: person }, headers), 400, 'invalid_input')
    }
    // 출생지는 어느 경로에서나 선택이다. 없으면 진태양시 보정이 없다.
    const { birthplace: _place, ...noPlace } = fullPerson
    expect((await post('/v1/readings/natal', { person: noPlace }, headers)).status).toBe(200)
    expect((await post('/v1/readings/compatibility', { personA: noPlace, personB: fullPerson }, headers)).status).toBe(200)
    // hourBranch는 일일 경로에서만 time을 대신한다.
    const { time: _time, ...noTime } = fullPerson
    await expectError(post('/v1/readings/natal', { person: { ...noTime, hourBranch: '未' } }, headers), 400, 'invalid_input')
  })

  it('is not a theme: GET /v1/themes does not list it', async () => {
    const response = await app.request('/v1/themes', { headers: await demo() })
    const themes = themesResponseSchema.parse(await response.json())
    expect(themes.themes.map((theme) => theme.id)).toEqual([...THEME_IDS, 'today-fortune'])
    expect(JSON.stringify(themes)).not.toMatch(/daily|일일/)
    expect(isThemeId('daily')).toBe(false)
    expect((THEME_IDS as readonly string[]).includes('daily')).toBe(false)
    // 전환용 별칭에서도 같은 경로다.
    expect((await post('/api/v1/readings/daily', tsugumiBody, await tsugumi())).status).toBe(200)
  })

  it('needs a token like the other reading paths', async () => {
    const response = await post(DAILY, tsugumiBody, {})
    expect(response.status).toBe(401)
    expect((await json(response)).error.code).toBe('missing_token')
  })

  it('is deterministic: same request, same bytes; ETag 304; the seed follows on, preview, persona and the birth input', async () => {
    const headers = await tsugumi()
    const first = await post(DAILY, tsugumiBody, headers)
    const second = await post(DAILY, tsugumiBody, await tsugumi())
    const [a, b] = [await first.text(), await second.text()]
    expect(a).toBe(b)
    const seed = first.headers.get('x-saju-sandbox-seed') as string
    expect(seed).toMatch(/^[0-9a-f]{64}$/)
    expect(JSON.parse(a).seed).toBe(seed)
    expect(first.headers.get('etag')).toBe(`"${seed}"`)
    expect(first.headers.get('cache-control')).toBe('private, max-age=0')
    const cached = await post(DAILY, tsugumiBody, { ...headers, 'if-none-match': `"${seed}"` })
    expect(cached.status).toBe(304)
    expect(await cached.text()).toBe('')

    const seedOf = async (body: unknown, as = headers) => (await json(post(DAILY, body, as))).seed as string
    const { persona: _persona, ...plain } = tsugumiBody
    const seeds = [
      seed,
      await seedOf({ ...tsugumiBody, on: '2026-12-02' }),
      await seedOf({ ...tsugumiBody, preview: false }),
      await seedOf(plain),
      await seedOf({ ...tsugumiBody, person: { ...tsugumiBody.person, hourBranch: '申' } }),
      await seedOf({ ...tsugumiBody, person: { ...tsugumiBody.person, date: '1994-07-12' } }),
      await seedOf({ ...tsugumiBody, person: { ...tsugumiBody.person, hourBranch: null } }),
    ]
    expect(new Set(seeds).size).toBe(seeds.length)
    // 닉네임은 시드에 없다(주제 풀이와 같다). yeoul을 적은 요청은 생략과 같은 시드이고 ETag만 다르다.
    expect(await seedOf({ ...tsugumiBody, person: { ...tsugumiBody.person, nickname: '모래' } })).toBe(seed)
    const yeoul = await post(DAILY, { ...plain, persona: 'yeoul' }, headers)
    expect(yeoul.headers.get('etag')).toBe(`"${seeds[3]}.yeoul"`)
    // 다음 날은 다음 일진이다.
    const next = await json(post(DAILY, { ...tsugumiBody, on: '2026-12-02' }, headers))
    expect(next.today.pillar.hanja).toBe('庚戌')
    expect(next.today.element).toBe('금')
    expect(next.reading.line).toContain('쇠')
  })

  it('follows X-Saju-Simulate like the other sandbox readings', async () => {
    const headers = await tsugumi()
    const simulate = (value: string, body: unknown = tsugumiBody) => post(DAILY, body, { ...headers, 'x-saju-simulate': value })
    const limited = await simulate('rate_limited')
    expect(limited.headers.get('retry-after')).toBe('30')
    await expectError(limited, 429, 'rate_limited')
    await expectError(simulate('upstream_error'), 502, 'upstream_error')
    await expectError(simulate('timeout'), 504, 'upstream_timeout')
    await expectError(simulate('invalid_model_output'), 502, 'invalid_model_output')
    await expectError(simulate('nope'), 400, 'invalid_simulate')
    // 입력 검증과 계산이 모델 쪽 오류 흉내보다 먼저다. rate_limited만 본문을 읽기 전에 끝난다.
    await expectError(simulate('upstream_error', { ...tsugumiBody, on: 'x' }), 400, 'invalid_input')
    await expectError(simulate('upstream_error', { ...tsugumiBody, on: '2026-02-30' }), 400, 'invalid_chart')
    await expectError(simulate('upstream_error', { ...tsugumiBody, persona: 'nope' }), 400, 'unknown_persona')
    await expectError(simulate('rate_limited', { ...tsugumiBody, on: 'x' }), 429, 'rate_limited')
    // slow는 기다린 뒤 같은 바이트를 돌려준다.
    const waits: number[] = []
    const slowApp = createSandboxApp({ signingSecret: SECRET, now: () => NOW, log: () => {}, sleep: async (ms) => void waits.push(ms) })
    const slow = await slowApp.request(DAILY, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers, 'x-saju-simulate': 'slow:99999' },
      body: JSON.stringify(tsugumiBody),
    })
    expect(slow.status).toBe(200)
    expect(waits).toEqual([5000])
    expect(await slow.text()).toBe(await (await post(DAILY, tsugumiBody, headers)).text())
  })
})

describe('daily sentences without a model', () => {
  it('uses the limits of the character doc', () => {
    expect(DAILY_LIMITS).toEqual({ line: SARAK_DAILY_SHAPE.line.maxChars.ko, body: SARAK_DAILY_SHAPE.body.maxChars.ko })
    expect(DAILY_LIMITS).toEqual({ line: 60, body: 200 })
    expect(SARAK_DAILY_SHAPE.onViolation).toBe('retry-then-502')
  })

  it('keeps every template inside 60 and 200 characters and inside the production checks, for both voices', () => {
    // 열흘의 생일과 열흘의 날: 타고난 기운 다섯 × 그날의 기운 다섯이 모두 나온다.
    const pairs = new Set<string>()
    const lines = new Set<string>()
    for (let birth = 1; birth <= 10; birth++) {
      const chart = calculateDailyChart({ calendar: 'solar', date: `1994-08-${String(birth + 10).padStart(2, '0')}`, time: null, hourBranch: '未' })
      for (let day = 1; day <= 10; day++) {
        const facts = { chart, today: calculateToday(`2026-12-${String(day).padStart(2, '0')}`) }
        pairs.add(`${chart.pillars.day.stem.element}${facts.today.element}`)
        for (const persona of ['yeoul', 'sarak'] as const) {
          for (const pick of [0, 1]) {
            const draft = draftDaily(facts, persona, () => pick)
            const label = `${persona} ${chart.pillars.day.hanja} ${facts.today.pillar.hanja} ${pick}: ${draft.line} / ${draft.body}`
            expect(validateDaily(draft, facts, persona), label).toMatchObject({ ok: true })
            expect([...draft.line].length, label).toBeLessThanOrEqual(60)
            expect([...(draft.body ?? '')].length, label).toBeLessThanOrEqual(200)
            expect(`${draft.line}${draft.body}`, label).not.toMatch(/샌드박스|예시|undefined|손님/)
            if (persona === 'sarak') expect(`${draft.line}${draft.body}`, label).not.toMatch(HAN)
            lines.add(draft.line)
          }
          for (const seed of ['a', 'b', 'c']) {
            const reading = renderSandboxDaily(facts, seed, persona)
            expect(reading.factLine.startsWith('사주 연주 ')).toBe(true)
          }
        }
      }
    }
    expect(pairs.size).toBe(25)
    // 기운 다섯 × 고르는 수 둘 × 목소리 둘. 여울이 줄에는 그날의 일진(열 개)이 들어 있어 더 많다.
    expect(lines.size).toBeGreaterThanOrEqual(20)
  })

  it('rejects, and never trims, a draft that breaks a rule', () => {
    const chart = calculateDailyChart(dailyBirthRequest(tsugumiBody.person))
    const facts = { chart, today: calculateToday(ON) }
    const ok = { line: '쇠의 기운이 들어오는 날이에요. 반짝이는 것 하나가 잘 어울려요.' }
    expect(validateDaily(ok, facts, 'sarak')).toEqual({ ok: true, draft: ok })
    expect(validateDaily({ line: `${'좋'.repeat(58)}아요` }, facts, 'yeoul').ok).toBe(true)
    const reason = (value: unknown, persona: 'yeoul' | 'sarak' = 'yeoul') => {
      const checked = validateDaily(value, facts, persona)
      return checked.ok ? null : checked.reason
    }
    expect(reason({ line: `${'좋'.repeat(59)}아요` })).toMatch(/line.*60자 이내/)
    expect(reason({ line: ok.line, body: `${'좋'.repeat(199)}아요` })).toMatch(/body.*200자 이내/)
    expect(reason({ body: '본문만 있어요.' })).toMatch(/line/)
    expect(reason({ line: '' })).toMatch(/line/)
    expect(reason({ line: '첫 줄이에요.\n둘째 줄이에요.' })).toMatch(/줄바꿈/)
    // 원국과 그날의 일진에 없는 간지.
    expect(reason({ line: '일진 甲子의 기운이 드는 날이에요.' })).toMatch(/없는 간지: 甲子/)
    expect(reason({ line: '일진 己酉, 일주 乙亥가 만나는 날이에요.' })).toBeNull()
    // 그날 밖의 이야기, 값, 성별, 단정, 합쇼체.
    expect(reason({ line: '대운이 바뀌는 길목의 하루예요.' })).toMatch(/대운/)
    expect(reason({ line: '2027 세운이 미리 닿는 날이에요.' })).toMatch(/세운|2027/)
    expect(reason({ line: '대추야자 한 알이면 더 볼 수 있어요.' })).toMatch(/값·결제/)
    expect(reason({ line: '990원으로 이어서 볼 수 있어요.' })).toMatch(/값·결제/)
    expect(reason({ line: '여성에게 특히 좋은 날이에요.' })).toMatch(/성별/)
    expect(reason({ line: '반드시 좋은 일이 생겨요.' })).toMatch(/단정/)
    expect(reason({ line: '차분히 다지기 좋은 날입니다.' })).toMatch(/합쇼체/)
    // 사락 규칙은 사락에게만.
    for (const line of ['손님에게 흙의 기운이 드는 날이에요.', '己의 기운이 드는 날이에요.', '흙의 기운이 드는 날이에요!', '오늘은 흙의 기운이 드는 날이에요.']) {
      expect(reason({ line }, 'sarak'), line).toMatch(/사락의 문장에 쓰지 않는 표현/)
    }
    expect(reason({ line: '손님, 흙의 기운이 드는 날이에요.' })).toBeNull()
  })
})

describe('production: POST /v1/readings/daily with the mock provider', () => {
  function build(provider: LlmProvider = new MockProvider(), cache = new MemoryCache()) {
    const app = createApp({ provider, cache, auth: { signingSecret: SECRET, now: () => NOW }, log: () => {} })
    const bearer = async (clientId: string): Promise<Record<string, string>> => {
      const response = await app.request('/v1/auth/token', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ api_key: await signLiveApiKey(SECRET, clientId) }),
      })
      return { authorization: `Bearer ${(await json(response)).access_token}` }
    }
    const post = async (path: string, body: unknown, clientId = 'tsugumi') =>
      app.request(path, { method: 'POST', headers: { 'content-type': 'application/json', ...(await bearer(clientId)) }, body: JSON.stringify(body) })
    return { app, post, bearer }
  }

  /** 정해 둔 출력을 차례로 내는 제공자. 마지막 것을 되풀이한다. */
  function scripted(outputs: unknown[]) {
    const seen: string[][] = []
    const provider: LlmProvider = {
      id: 'mock',
      model: 'mock',
      async complete(request) {
        seen.push(request.messages.map((message) => message.content))
        const output = outputs[Math.min(seen.length - 1, outputs.length - 1)]
        const text = typeof output === 'string' ? output : JSON.stringify(output)
        return { text, estimatedTokens: true, usage: { inputTokens: 1, outputTokens: 1, thoughtsTokens: 0 } }
      },
    }
    return { provider, seen }
  }
  const good = { line: '쇠의 기운이 들어오는 날이에요. 반짝이는 것 하나가 잘 어울려요.', body: '가지를 다듬듯, 덜어 낼수록 모양이 또렷해져요.' }
  const tooLong = { ...good, line: `${'좋'.repeat(59)}아요` }

  it('answers the tsugumi-shaped request, then a cache hit, in the contract shape', async () => {
    const { post } = build()
    const response = await post(DAILY, tsugumiBody)
    expect(response.status).toBe(200)
    const text = await response.text()
    const body = JSON.parse(text) as Json
    dailyReadingResponseSchema.parse(body)
    expect(body).toMatchObject({ theme: 'daily', on: ON, preview: true, persona: 'sarak', cache: 'miss', attempts: 1, provider: 'mock', sample: true })
    expect('environment' in body).toBe(false)
    expect('seed' in body).toBe(false)
    expect(pillarsOf(body.charts[0])).toEqual(['甲戌', '壬申', '乙亥', '癸未'])
    expect(body.today).toMatchObject({ pillar: { hanja: '己酉' }, element: '토' })
    expect(body.reading.factLine.startsWith('사주 연주 甲戌(갑술)')).toBe(true)
    expect(`${body.reading.line}${body.reading.body}`).not.toMatch(HAN)
    expect(text).not.toMatch(FORBIDDEN_KEYS)
    expect(text).not.toMatch(/대운|세운|nickname|gender|대추야자/)
    // 프로덕션의 요청 ID는 요청마다 새로 만든다. 차트는 계산 결과 네 칸뿐이고 받은 생일은 없다.
    expect(body.requestId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-/)
    expect(response.headers.get('x-request-id')).toBe(body.requestId)
    expect(Object.keys(body.charts[0]).sort()).toEqual(['caveats', 'elements', 'pillars', 'uncertain'])
    expect(text).not.toMatch(/1994|07-11/)

    const again = await json(post(DAILY, tsugumiBody))
    expect(again).toMatchObject({ cache: 'hit', attempts: 0 })
    expect(again.reading).toEqual(body.reading)
    expect(again.usage).toMatchObject({ inputTokens: 0, outputTokens: 0, estimatedKrw: 0 })
    // 닉네임과 성별이 달라도 같은 명식·같은 날이면 같은 풀이를 쓴다. 사실 줄만 이름으로 시작한다.
    const named = await json(post(DAILY, { ...tsugumiBody, person: { ...tsugumiBody.person, nickname: '모래', gender: 'female' } }))
    expect(named.cache).toBe('hit')
    expect(named.reading.line).toBe(body.reading.line)
    expect(named.reading.factLine.startsWith('모래 사주 연주 ')).toBe(true)
    expect(JSON.stringify({ ...named, reading: null })).not.toMatch(/모래|female/)
    expect(named.requestId).not.toBe(body.requestId)
  })

  it('omitted persona: no persona field, the default voice; sarak only for tsugumi', async () => {
    const { post } = build()
    const { persona: _persona, ...plain } = tsugumiBody
    const body = await json(post(DAILY, plain, 'web'))
    dailyReadingResponseSchema.parse(body)
    expect('persona' in body).toBe(false)
    expect(body.cache).toBe('miss')
    const yeoul = await json(post(DAILY, { ...plain, persona: 'yeoul' }, 'web'))
    expect(yeoul).toMatchObject({ persona: 'yeoul', cache: 'hit' })
    expect(yeoul.reading).toEqual(body.reading)
    const denied = await expectError(post(DAILY, tsugumiBody, 'web'), 400, 'unknown_persona')
    expect((await expectError(post(DAILY, { ...tsugumiBody, persona: 'nope' }), 400, 'unknown_persona')).error).toEqual(denied.error)
  })

  it('is not a theme, needs a token, and serves the /api/v1 alias', async () => {
    const { app, post, bearer } = build()
    const themes = themesResponseSchema.parse(await (await app.request('/v1/themes', { headers: await bearer('web') })).json())
    expect(themes.themes.map((theme) => theme.id)).toEqual([...THEME_IDS, 'today-fortune'])
    expect(JSON.stringify(themes)).not.toMatch(/daily|일일/)
    expect((await post('/api/v1/readings/daily', tsugumiBody)).status).toBe(200)
    const open = await app.request(DAILY, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(tsugumiBody) })
    expect(open.status).toBe(401)
    // 주제 풀이는 그대로다.
    const natal = await post('/v1/readings/natal', { person: fullPerson }, 'web')
    expect(natal.status).toBe(200)
    const reading = readingResponseSchema.parse(await natal.json())
    expect(reading.reading.factLine).toBe('모래 사주 연주 甲戌(갑술) 월주 壬申(임신) 일주 乙亥(을해) 시주 癸未(계미) | 오행 목 2 화 0 토 2 금 1 수 3 | 2027세운 丁未(정미)')
    const { gender: _gender, ...noGender } = fullPerson
    await expectError(post('/v1/readings/natal', { person: noGender }, 'web'), 400, 'invalid_input')
  })

  it('answers 400 before calling the model for a bad `on` and for lunar dates that do not exist', async () => {
    const { provider, seen } = scripted([good])
    const { post } = build(provider)
    await expectError(post(DAILY, { ...tsugumiBody, on: '2026-2-30' }), 400, 'invalid_input')
    await expectError(post(DAILY, { ...tsugumiBody, on: '2026-02-30' }), 400, 'invalid_chart')
    await expectError(post(DAILY, { ...tsugumiBody, on: '2101-01-01' }), 400, 'invalid_chart')
    const missing = { calendar: 'lunar', date: '1994-04-30' }
    await expectError(post(DAILY, { ...tsugumiBody, person: { ...missing, hourBranch: '未' } }), 400, 'invalid_chart')
    await expectError(post('/v1/readings/natal', { person: { ...fullPerson, ...missing } }), 400, 'invalid_chart')
    await expectError(post('/v1/readings/compatibility', { personA: fullPerson, personB: { ...fullPerson, ...missing } }), 400, 'invalid_chart')
    await expectError(post('/v1/readings/compatibility', { personA: { ...fullPerson, date: '1994-07-11', isLeapMonth: true }, personB: fullPerson }), 400, 'invalid_chart')
    expect(seen.length).toBe(0)
  })

  it('has the model rewrite a 61-character line once, with the reason', async () => {
    const { provider, seen } = scripted([tooLong, good])
    const { post } = build(provider)
    const body = await json(post(DAILY, tsugumiBody))
    expect(body).toMatchObject({ attempts: 2, cache: 'miss' })
    expect(body.reading.line).toBe(good.line)
    expect(seen.length).toBe(2)
    expect(seen[0].length).toBe(2)
    expect(seen[1].at(-1)).toMatch(/실패 이유: line: line은 공백과 부호를 포함해 60자 이내여야 한다/)
  })

  it('answers 502 invalid_model_output after the second long line, sends no trimmed sentence and stores nothing', async () => {
    const { provider, seen } = scripted([tooLong])
    const cache = new MemoryCache()
    const { post } = build(provider, cache)
    const response = await post(DAILY, tsugumiBody)
    const body = await expectError(response, 502, 'invalid_model_output')
    expect(seen.length).toBe(2)
    expect(JSON.stringify(body)).not.toMatch(/좋좋|"line"|"reading"/)
    // 502의 문장은 고정이다. 검증 사유는 모델에게 주는 지시문이라 응답에 싣지 않는다.
    expect(body.error.message).toBe(INVALID_OUTPUT_MESSAGE)
    // 같은 요청은 다시 모델을 부른다. 저장된 것이 없다.
    expect(cache.size).toBe(0)
    await expectError(post(DAILY, tsugumiBody), 502, 'invalid_model_output')
    expect(seen.length).toBe(4)
  })

  it('applies the same retry-then-502 to a long body, to rule violations and to the default voice', async () => {
    const cases: Array<[unknown, 'sarak' | undefined, RegExp]> = [
      [{ ...good, body: `${'좋'.repeat(199)}아요` }, 'sarak', /200자 이내/],
      [{ ...good, line: '손님에게 쇠의 기운이 들어오는 날이에요.' }, 'sarak', /사락의 문장에 쓰지 않는 표현/],
      [{ ...good, line: '庚의 기운이 들어오는 날이에요.' }, 'sarak', /한자/],
      [{ line: '대운이 바뀌는 길목의 하루예요.' }, undefined, /대운/],
      [{ line: `${'좋'.repeat(59)}아요` }, undefined, /60자 이내/],
      ['JSON이 아닌 글', undefined, /JSON/],
    ]
    for (const [output, persona, reason] of cases) {
      const { provider, seen } = scripted([output])
      const { post } = build(provider)
      const { persona: _persona, ...plain } = tsugumiBody
      const body = await expectError(post(DAILY, persona ? tsugumiBody : plain), 502, 'invalid_model_output')
      expect(seen.length, String(reason)).toBe(2)
      // 사유는 다시 쓰라는 프롬프트에만 들어간다. 응답의 문장은 고정이다.
      expect(seen[1].at(-1), String(reason)).toMatch(reason)
      expect(body.error.message).toBe(INVALID_OUTPUT_MESSAGE)
    }
    // 사락 규칙만 어긴 문장은 기본 목소리에서는 통과한다. body는 없어도 된다.
    const { provider } = scripted([{ line: '손님, 쇠의 기운이 들어오는 날이에요.' }])
    const { persona: _persona, ...plain } = tsugumiBody
    const body = await json(build(provider).post(DAILY, plain))
    expect(Object.keys(body.reading)).toEqual(['line', 'factLine'])
    dailyReadingResponseSchema.parse(body)
  })

  it('throws ReadingError from the service, like theme readings', async () => {
    const { provider } = scripted([tooLong])
    const chart = calculateDailyChart(dailyBirthRequest(tsugumiBody.person))
    const error = await generateDailyReading({
      on: ON,
      preview: true,
      chart,
      today: calculateToday(ON),
      persona: 'sarak',
      provider,
      cache: new MemoryCache(),
      ttlSeconds: 60,
      rates: {} as never,
      log: () => {},
    }).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(ReadingError)
    expect(error).toMatchObject({ status: 502, code: 'invalid_model_output' })
  })
})

describe('daily prompt and cache key', () => {
  const request = (person: Record<string, unknown> = tsugumiBody.person): DailyBirthRequest => dailyBirthRequest(person as never)
  const chart = calculateDailyChart(request())
  const today = calculateToday(ON)
  const provider = new MockProvider()
  const base = { on: ON, preview: true, chart, today, provider }

  it('gives the model the engine values and nothing personal', () => {
    for (const persona of [undefined, 'yeoul', 'sarak'] as const) {
      const named = calculateDailyChart(request({ ...fullPerson, hourBranch: '未' }))
      const messages = buildDailyMessages({ preview: true, chart: named, today, persona })
      const text = messages.map((message) => message.content).join('\n')
      expect(messages).toHaveLength(2)
      expect(text).toContain('그날의 일진: 己酉(기유). 천간 己 토(흙), 지지 酉 금(쇠).')
      expect(text).toContain('그날 힘이 실리는 기운: 토(흙)')
      expect(text).toContain('타고난 사주: 연주 甲戌(갑술) 월주 壬申(임신) 일주 乙亥(을해) 시주 癸未(계미)')
      expect(text).toContain('60자 이내')
      expect(text).toContain('200자 이내')
      // 닉네임, 생년월일, 출생지, 성별, 풀이할 날짜가 없다. 대운과 세운의 값도 없다.
      expect(text).not.toMatch(/모래 사주|1994|07-11|서울|126\.978|여성|남성|2026|12-01|丁未|순행|역행|대운수/)
      expect(text).not.toMatch(/대추야자|990|priceWon/)
      // 이름이 있든 없든 같은 프롬프트다.
      expect(messages).toEqual(buildDailyMessages({ preview: true, chart, today, persona }))
      expect(JSON.stringify(dailyPromptContext({ preview: true, chart: named, today, persona }))).not.toMatch(/모래|female|nickname|gender/)
    }
    expect(buildDailyMessages({ preview: true, chart, today })).toEqual(buildDailyMessages({ preview: true, chart, today, persona: 'yeoul' }))
    const sarak = buildDailyMessages({ preview: true, chart, today, persona: 'sarak' })[0].content
    expect(sarak).toContain('사락 규칙')
    expect(sarak).toContain('나무, 불, 흙, 쇠, 물')
    expect(buildDailyMessages({ preview: true, chart, today })[0].content).not.toContain('사락')
    // 시간을 모르면 시주를 말하지 않게 한다.
    const unknown = calculateDailyChart(request({ calendar: 'solar', date: '1994-08-17' }))
    expect(buildDailyMessages({ preview: true, chart: unknown, today })[1].content).toContain('시주 없음(태어난 시간 모름)')
  })

  it('puts on, preview, the persona and the chart facts in the key, and no name', async () => {
    const key = await dailyCacheKey(base)
    expect(key).toMatch(/^reading:[0-9a-f]{64}$/)
    // 생략과 yeoul은 같은 키, sarak은 다른 키.
    expect(await dailyCacheKey({ ...base, persona: 'yeoul' })).toBe(key)
    const sarak = await dailyCacheKey({ ...base, persona: 'sarak' })
    const others = [
      sarak,
      await dailyCacheKey({ ...base, on: '2026-12-02', today: calculateToday('2026-12-02') }),
      // 60일 뒤는 같은 일진이지만 on이 달라 다른 키다.
      await dailyCacheKey({ ...base, on: '2027-01-30', today: calculateToday('2027-01-30') }),
      await dailyCacheKey({ ...base, preview: false }),
      await dailyCacheKey({ ...base, chart: calculateDailyChart(request({ ...tsugumiBody.person, hourBranch: '申' })) }),
      await dailyCacheKey({ ...base, chart: calculateDailyChart(request({ ...tsugumiBody.person, date: '1994-07-12' })) }),
      await dailyCacheKey({ ...base, provider: { ...provider, model: 'other', complete: provider.complete } }),
      await dailyCacheKey({ ...base, persona: 'sarak', on: '2026-12-02', today: calculateToday('2026-12-02') }),
    ]
    expect(new Set([key, ...others]).size).toBe(others.length + 1)
    expect(calculateToday('2027-01-30').pillar.hanja).toBe(today.pillar.hanja)
    // 닉네임, 성별은 키를 바꾸지 않는다. 같은 명식이면 양력으로 넣어도 같은 키다.
    expect(await dailyCacheKey({ ...base, chart: calculateDailyChart(request({ ...tsugumiBody.person, nickname: '모래', gender: 'male' })) })).toBe(key)
    expect(await dailyCacheKey({ ...base, chart: calculateDailyChart(request({ calendar: 'solar', date: '1994-08-17', hourBranch: '未' })) })).toBe(key)
  })

  it('stores under that key, hits it again, and keeps sarak and the default voice apart', async () => {
    class RecordingCache extends MemoryCache {
      keys: string[] = []
      override async set(key: string, value: string, ttlSeconds: number): Promise<void> {
        this.keys.push(key)
        return super.set(key, value, ttlSeconds)
      }
    }
    const cache = new RecordingCache()
    const args = { ...base, cache, ttlSeconds: 60, rates: {} as never, log: () => {} }
    const first = await generateDailyReading(args)
    expect(first).toMatchObject({ cache: 'miss', persona: 'yeoul', attempts: 1 })
    expect(cache.keys).toEqual([await dailyCacheKey(base)])
    expect((await generateDailyReading({ ...args, persona: 'yeoul' })).cache).toBe('hit')
    const sarak = await generateDailyReading({ ...args, persona: 'sarak' })
    expect(sarak).toMatchObject({ cache: 'miss', persona: 'sarak' })
    expect(sarak.reading.line).not.toBe(first.reading.line)
    expect((await generateDailyReading({ ...args, on: '2026-12-02', today: calculateToday('2026-12-02') })).cache).toBe('miss')
    expect(cache.keys.length).toBe(3)
    expect(new Set(cache.keys).size).toBe(3)
    // 저장된 값에는 문장만 있다. 이름, 날짜, 사실 줄이 없다.
    for (const key of cache.keys) expect(Object.keys(JSON.parse((await cache.get(key)) as string)).sort()).toEqual(['body', 'line'])
    expect((await generateDailyReading(args)).reading).toEqual(first.reading)
  })

  it('leaves the shared version constants alone', () => {
    // 일일 풀이는 자기 버전만 쓴다. 이 값들을 올리면 주제 풀이의 캐시 키와 스테이징 골든이 같이 바뀐다.
    expect({ CALC_VERSION, PROMPT_VERSION, SANDBOX_TEMPLATE_VERSION, DAILY_PROMPT_VERSION }).toEqual({
      CALC_VERSION: '4',
      PROMPT_VERSION: '10',
      SANDBOX_TEMPLATE_VERSION: 'sandbox-1',
      DAILY_PROMPT_VERSION: 'daily-1',
    })
  })
})

interface DailyGoldenCase {
  id: string
  client: 'demo' | 'tsugumi'
  body: Record<string, unknown>
  expect: { status: number; seed: string; bodySha256: string; pillars: Array<string | null>; today: string; element: string; line: string } | null
}

describe('golden fixtures', () => {
  it('leaves the existing golden files byte-identical', () => {
    // 주제 풀이의 골든을 다시 만들었으면(UPDATE_GOLDEN=1) 이 두 값도 같이 적는다. 일일 풀이만 고쳤을 때는 바뀌지 않아야 한다.
    expect(sha256(readFileSync(here('../fixtures/sandbox-golden.json')))).toBe('ae3cfd5f128b9d6f9ec6efbaf621c942182f7b3d2570d438ceb1de2a2a594253')
    expect(sha256(readFileSync(here('../fixtures/sandbox-golden-personas.json')))).toBe('93abcf3a45ab4976fc7a82d1016a895df330d42f4dd86992490ceb20a9d1d1fc')
  })

  const file = here('../fixtures/sandbox-golden-daily.json')
  const golden = JSON.parse(readFileSync(file, 'utf8')) as { note: string; cases: DailyGoldenCase[] }
  const app = createSandboxApp({ signingSecret: SECRET, now: () => NOW, log: () => {} })

  const observe = async (entry: DailyGoldenCase): Promise<NonNullable<DailyGoldenCase['expect']>> => {
    const apiKey = entry.client === 'demo' ? SANDBOX_DEMO_KEY : await signApiKey(SECRET, entry.client)
    const token = (
      await json(app.request('/v1/auth/token', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ api_key: apiKey }) }))
    ).access_token
    const response = await app.request(DAILY, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify(entry.body),
    })
    const text = await response.text()
    const body = JSON.parse(text) as Json
    return {
      status: response.status,
      seed: body.seed,
      bodySha256: sha256(text),
      pillars: pillarsOf(body.charts[0]),
      today: body.today.pillar.hanja,
      element: body.today.element,
      line: body.reading.line,
    }
  }

  // 다시 만들기: UPDATE_GOLDEN_DAILY=1 npx vitest run test/daily.test.ts
  if (process.env.UPDATE_GOLDEN_DAILY === '1') {
    it('rewrites fixtures/sandbox-golden-daily.json', async () => {
      for (const entry of golden.cases) entry.expect = await observe(entry)
      writeFileSync(file, `${JSON.stringify(golden, null, 2)}\n`)
    })
    return
  }

  it('has cases for both voices', () => {
    expect(golden.cases.length).toBeGreaterThanOrEqual(6)
    expect(golden.cases.some((entry) => entry.body.persona === 'sarak')).toBe(true)
    expect(golden.cases.some((entry) => entry.body.persona === undefined)).toBe(true)
  })

  for (const entry of golden.cases) {
    it(entry.id, async () => {
      expect(entry.expect, 'UPDATE_GOLDEN_DAILY=1 로 먼저 만든다').not.toBeNull()
      expect(await observe(entry)).toEqual(entry.expect)
      // 골든의 기둥과 일진은 엔진이 지금 내는 값과도 같다.
      const chart = calculateDailyChart(dailyBirthRequest(entry.body.person as never), (entry.body.options ?? {}) as never)
      expect(entry.expect?.pillars).toEqual(pillarsOf(chart))
      expect(entry.expect?.today).toBe(calculateToday(entry.body.on as string).pillar.hanja)
    })
  }
})
