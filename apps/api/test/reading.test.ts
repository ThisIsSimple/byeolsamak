import { describe, expect, it } from 'vitest'
import { createApp } from '../src/api/app.js'
import { MemoryCache } from '../src/cache/memory.js'
import { readingCacheKey, stableStringify } from '../src/cache/key.js'
import { calculateChart, type Chart } from '@byeolsamak/saju-engine'
import { MockProvider, renderMockReading } from '../src/llm/mock.js'
import { estimateKrw, priceRatesFromEnv } from '../src/llm/pricing.js'
import { LlmError, type LlmProvider, type LlmRequest, type LlmResponse } from '../src/llm/types.js'
import { checkClaims, checkUncertain } from '../src/reading/claims.js'
import { expectedFactLine, guestFactLine, renderForGuests } from '../src/reading/facts.js'
import { buildMessages, promptContext } from '../src/reading/prompts.js'
import { ReadingError, generateReading, type InflightMap } from '../src/reading/service.js'
import { readingSchema } from '../src/reading/schema.js'
import type { ThemeId } from '../src/reading/themes.js'
import { loadPersonas, toRequest } from '../../../fixtures/load.js'

const persona = loadPersonas()[0]
const request = toRequest(persona)
const rates = { inputUsdPerMtok: 0.75, outputUsdPerMtok: 3.75, usdKrw: 1400 }

function mockReading(theme: ThemeId | 'compatibility', preview: boolean, charts: Chart[]) {
  return renderMockReading(promptContext({ theme, preview, charts }))
}

/**
 * 한 번에 받는 풀이(미리보기)로 서비스의 재시도, 시한, 캐시를 본다.
 * 본편은 조각으로 나눠 받는다. 그쪽은 parts.test.ts가 본다.
 */
function run(overrides: Partial<Parameters<typeof generateReading>[0]> & { provider: LlmProvider; charts: Chart[] }) {
  return generateReading({
    theme: 'natal',
    preview: true,
    cache: new MemoryCache(),
    ttlSeconds: 60,
    rates,
    log: () => {},
    ...overrides,
  })
}

describe('reading schema and claims', () => {
  it('accepts the mock reading and rejects a missing month or a foreign pillar', () => {
    const chart = calculateChart(request)
    const reading = mockReading('new-year-2027', false, [chart])
    expect(readingSchema('new-year-2027', false).safeParse(reading).success).toBe(true)
    expect(checkClaims(reading, [chart]).ok).toBe(true)
    expect(reading.factLine).toBe(guestFactLine([chart]))
    expect(reading.factLine.startsWith('손님 사주 연주 乙亥(을해)')).toBe(true)

    const dropped = { ...reading, months: reading.months?.slice(0, 11) }
    expect(readingSchema('new-year-2027', false).safeParse(dropped).success).toBe(false)

    const withBody = (extra: string) => ({
      ...reading,
      sections: reading.sections.map((section, index) => (index === 0 ? { ...section, body: `${section.body} ${extra}` } : section)),
    })
    // 원국에 없는 간지, 다른 기둥의 간지에 붙인 라벨, 틀린 오행 개수, 닉네임이 든 factLine.
    expect(checkClaims(withBody('연주 甲子'), [chart]).ok).toBe(false)
    expect(checkClaims(withBody('월주 乙亥'), [chart]).ok).toBe(false)
    expect(checkClaims(withBody('오행 목 4 화 1 토 2 금 0 수 1'), [chart]).ok).toBe(false)
    expect(checkClaims(withBody('2027 세운 丁未와 대운 壬午'), [chart]).ok).toBe(true)
    expect(checkClaims({ ...reading, factLine: expectedFactLine([chart]) }, [chart]).ok).toBe(false)

    // 한글로 적은 간지도 라벨 뒤에서는 차트와 맞아야 한다.
    const { year, month, day } = chart.pillars
    expect(checkClaims(withBody(`일주 ${day.ko}예요.`), [chart]).ok).toBe(true)
    expect(checkClaims(withBody(`일주는 ${day.ko}, 월주는 ${month.ko}예요.`), [chart]).ok).toBe(true)
    expect(checkClaims(withBody(`일주 ${year.ko === day.ko ? '갑자' : year.ko}예요.`), [chart]).ok).toBe(false)
    expect(checkClaims(withBody('월주는 갑자예요.'), [chart]).ok).toBe(false)
    // 뒤에 다른 라벨이 오면 그 라벨의 간지다. 육십갑자에 없는 짝(정신, 정오)은 보통 낱말이다.
    expect(checkClaims(withBody(`${day.ko} 일주 ${month.ko} 월주예요.`), [chart]).ok).toBe(true)
    expect(checkClaims(withBody('일주 정신이 또렷하고, 일주일 정오마다 쉬어요.'), [chart]).ok).toBe(true)

    // 풀어 쓴 오행 개수.
    const e = chart.elements
    expect(checkClaims(withBody(`목 ${e.목}개, 화 ${e.화}개, 토 ${e.토}개, 금 ${e.금}개, 수 ${e.수}개예요.`), [chart]).ok).toBe(true)
    expect(checkClaims(withBody(`목 ${e.목 + 1}개, 화 ${e.화}개, 토 ${e.토}개, 금 ${e.금}개, 수 ${e.수}개예요.`), [chart]).ok).toBe(false)
    expect(checkClaims(withBody(`목이 ${e.목}개로 가장 많아요.`), [chart]).ok).toBe(true)
    expect(checkClaims(withBody(`수 기운은 ${e.수 + 1}개예요.`), [chart]).ok).toBe(false)
    expect(checkClaims(withBody('변수 9개를 줄이고 점수 9개를 챙겨요.'), [chart]).ok).toBe(true)
  })

  it('prices the gemini-4-hydrogen list price at 1400 KRW per USD', () => {
    const fromEnv = priceRatesFromEnv({})
    expect(fromEnv).toMatchObject({ inputUsdPerMtok: 1.5, outputUsdPerMtok: 7.5, usdKrw: 1400 })
    // $1.50 × 1,400 = 2,100원 per 1,000,000 input tokens. $7.50 × 1,400 = 10,500원 per 1,000,000 output tokens.
    expect(estimateKrw({ inputTokens: 1_000_000, outputTokens: 0 }, fromEnv)).toBe(2100)
    expect(estimateKrw({ inputTokens: 0, outputTokens: 1_000_000 }, fromEnv)).toBe(10500)
    expect(estimateKrw({ inputTokens: 0, outputTokens: 0, thoughtsTokens: 1_000_000 }, fromEnv)).toBe(10500)
  })

  it('retries once when the first model output is not JSON', async () => {
    const chart = calculateChart(request)
    const good = JSON.stringify(mockReading('natal', true, [chart]))
    const provider = new ScriptedProvider(['이것은 JSON이 아니다', good])
    const outcome = await run({ provider, charts: [chart] })
    expect(outcome.attempts).toBe(2)
    expect(outcome.reading.factLine).toBe(expectedFactLine([chart]))
    expect(provider.calls).toBe(2)
    // 재시도 메시지에 실패 이유가 붙는다.
    expect(provider.requests[1].messages.at(-1)?.content).toContain('실패 이유: JSON으로 읽히지 않습니다.')
    expect(outcome.usage.inputTokens).toBe(20)
  })

  it('stops after the second invalid output', async () => {
    const chart = calculateChart(request)
    const provider = new ScriptedProvider(['nope', 'still nope'])
    const error = await run({ provider, charts: [chart] }).catch((caught) => caught)
    expect(error).toBeInstanceOf(ReadingError)
    expect(error).toMatchObject({ status: 502, code: 'invalid_model_output' })
    expect(provider.calls).toBe(2)
  })

  it('says a truncated output was cut, and asks for a shorter one', async () => {
    const chart = calculateChart(request)
    const good = JSON.stringify(mockReading('natal', true, [chart]))
    const provider = new ScriptedProvider([{ text: good.slice(0, 200), truncated: true }, good])
    const outcome = await run({ provider, charts: [chart] })
    expect(outcome.attempts).toBe(2)
    expect(provider.requests[1].messages.at(-1)?.content).toContain('길이 상한에서 잘렸습니다')
  })
})

describe('guest placeholder', () => {
  const chart = calculateChart({ ...request, nickname: '윤슬' })

  it('keeps the nickname, birth date and birthplace out of the prompt', () => {
    for (const theme of ['new-year-2027', 'natal'] as const) {
      for (const preview of [false, true]) {
        const prompt = buildMessages({ theme, preview, charts: [chart] }).map((message) => message.content).join('\n')
        expect(prompt).not.toContain('윤슬')
        expect(prompt).not.toContain('1995')
        expect(prompt).not.toContain('03-15')
        expect(prompt).not.toContain('14:30')
        expect(prompt).not.toContain('126.978')
        expect(prompt).toContain('[손님]')
        expect(prompt).toContain(guestFactLine([chart]))
        // factLine은 프롬프트에 한 번만 나온다.
        expect(prompt.split(guestFactLine([chart]))).toHaveLength(2)
      }
    }
  })

  it('puts the nickname back when rendering, also when the model wrote 손님님', () => {
    const reading = mockReading('natal', false, [chart])
    const rendered = renderForGuests({ ...reading, intro: '손님님, 귀가 먼저 반응해요. 손님의 별을 볼게요.' }, [chart])
    expect(rendered.intro).toBe('윤슬님, 귀가 먼저 반응해요. 윤슬님의 별을 볼게요.')
    expect(rendered.factLine).toBe(expectedFactLine([chart]))
    expect(rendered.factLine.startsWith('윤슬 사주')).toBe(true)
    expect(JSON.stringify(rendered)).not.toContain('손님')
    // 이름이 이미 '님'으로 끝나면 겹치지 않는다. 이름을 비운 손님은 '손님' 그대로다.
    expect(renderForGuests({ ...reading, intro: '손님, 어서 와요.' }, [{ ...chart, nickname: '여울님' }]).intro).toBe('여울님, 어서 와요.')
    expect(renderForGuests({ ...reading, intro: '손님, 어서 와요.' }, [{ ...chart, nickname: '손님' }]).intro).toBe('손님, 어서 와요.')
  })

  it('names the two guests of a compatibility reading separately', () => {
    const other = calculateChart({ ...request, nickname: '별', gender: 'male', date: '1990-05-15' })
    const reading = mockReading('compatibility', false, [chart, other])
    expect(reading.factLine).toBe(guestFactLine([chart, other]))
    expect(reading.factLine).toContain('첫째 손님 사주')
    expect(reading.factLine).toContain('|| 둘째 손님 사주')
    // 라벨이 '님'으로 끝나 조사가 그대로 맞는다. 라벨이 아닌 '두 손님'은 그대로 둔다.
    const rendered = renderForGuests({ ...reading, summary: '첫째 손님은 목이 많고 둘째 손님님은 금이 많아요. 두 손님이 만나면 좋아요.' }, [chart, other])
    expect(rendered.summary).toBe('윤슬님은 목이 많고 별님은 금이 많아요. 두 손님이 만나면 좋아요.')
    expect(rendered.factLine).toBe('윤슬 사주 연주 乙亥(을해) 월주 己卯(기묘) 일주 乙巳(을사) 시주 癸未(계미) | 오행 목 3 화 1 토 2 금 0 수 2 || 별 사주 연주 庚午(경오) 월주 辛巳(신사) 일주 庚辰(경진) 시주 癸未(계미) | 오행 목 0 화 2 토 2 금 3 수 1 | 2027세운 丁未(정미)')
  })

  it('hits the cache for the same chart under another nickname, and stores no personal data', async () => {
    const cache = new SpyCache()
    const provider = new MockProvider()
    const first = await run({ provider, cache, charts: [chart], theme: 'new-year-2027', preview: false })
    expect(first.cache).toBe('miss')
    expect(first.reading.summary).toContain('윤슬님')
    const second = await run({
      provider,
      cache,
      theme: 'new-year-2027',
      preview: false,
      charts: [calculateChart({ ...request, nickname: '바람', birthplace: { name: '우리집', longitude: 126.978 } })],
    })
    expect(second.cache).toBe('hit')
    expect(second.attempts).toBe(0)
    expect(second.usage).toMatchObject({ inputTokens: 0, outputTokens: 0, thoughtsTokens: 0, estimatedKrw: 0 })
    expect(second.reading.summary).toContain('바람님')
    expect(second.reading.summary).not.toContain('윤슬')
    expect(second.reading.factLine.startsWith('바람 사주')).toBe(true)
    // 긴 본편은 조각마다 따로 저장한다. 저장된 값에는 닉네임도 생년월일도 없다.
    expect(cache.values).toHaveLength(4)
    for (const value of cache.values) {
      expect(value).not.toContain('윤슬')
      expect(value).not.toContain('1995')
    }
    expect(cache.values.join('')).toContain('손님')
    for (const key of cache.keys) expect(key).toMatch(/^reading:[0-9a-f]{64}$/)
    // 다른 명식, 다른 주제, preview는 다른 키다.
    expect((await run({ provider, cache, theme: 'new-year-2027', preview: false, charts: [calculateChart({ ...request, date: '1995-03-16' })] })).cache).toBe('miss')
    expect((await run({ provider, cache, theme: 'natal', preview: false, charts: [chart] })).cache).toBe('miss')
    expect((await run({ provider, cache, theme: 'new-year-2027', charts: [chart] })).cache).toBe('miss')
    // 신년운세 본편 4조각 × 명식 2개, 타고난 사주 본편 3조각(달 표가 없다), 미리보기 1.
    expect(new Set(cache.keys).size).toBe(12)
  })

  it('serves a reading when the cache throws', async () => {
    const broken = { get: () => Promise.reject(new Error('kv down')), set: () => Promise.reject(new Error('kv down')) }
    const outcome = await run({ provider: new MockProvider(), cache: broken, charts: [chart], preview: false })
    expect(outcome.cache).toBe('miss')
    expect(outcome.reading.sections.length).toBeGreaterThan(0)
  })
})

describe('prompt size', () => {
  it('sends compact facts instead of the chart JSON', () => {
    const chart = calculateChart(request)
    const size = (theme: ThemeId, preview: boolean) =>
      buildMessages({ theme, preview, charts: [chart] }).reduce((sum, message) => sum + message.content.length, 0)
    // v3 프롬프트는 차트 JSON(약 10,500자)과 예시 JSON, factLine 세 번을 실어 본편이 13,000자를 넘었다.
    expect(JSON.stringify(chart).length).toBeGreaterThan(9000)
    // 쉬운 말 규칙(십신을 사람의 모습으로 옮기는 법)이 시스템 프롬프트에 약 2,000자를 더한다.
    expect(size('new-year-2027', false)).toBeLessThan(5400)
    expect(size('natal', false)).toBeLessThan(size('new-year-2027', false))
    expect(size('new-year-2027', true)).toBeLessThan(size('natal', false))
    const months = buildMessages({ theme: 'new-year-2027', preview: false, charts: [chart] })[1].content
    expect(months).toContain('2/4 임인 정인·겁재')
    expect(months).toContain('2028 1/6 계축')
    expect(months).toContain('2027 세운: 정미 식신/편재')
    expect(months).toContain('2027년 대운 임오(만 27~36세')
    expect(buildMessages({ theme: 'natal', preview: false, charts: [chart] })[1].content).not.toContain('월운')
    const preview = buildMessages({ theme: 'new-year-2027', preview: true, charts: [chart] })[1].content
    expect(preview).not.toContain('대운')
    expect(preview).not.toContain('공망')
  })
})

describe('uncertain charts', () => {
  const uncertain = calculateChart({ ...request, date: '2024-02-04', time: null })

  it('tells the model not to assert the year and month pillars', () => {
    const prompt = buildMessages({ theme: 'natal', preview: false, charts: [uncertain] })[1].content
    expect(prompt).toContain('불확실: 연주·월주·대운. 태어난 날에 입춘 절입이 있는데 시간을 모른다.')
    expect(prompt).toContain('입춘 후라면 연주 갑진·월주 병인')
    expect(prompt).toContain('단정하지 않는다.')
    // 생일 날짜는 프롬프트에 없다.
    expect(prompt).not.toContain('2024-02-04')
    expect(prompt).toContain('시주 없음(태어난 시간 모름)')
    // 날짜 이동과 경도 대체는 날짜 없이 뜻만 전한다.
    const shifted = calculateChart({ ...request, date: '1992-01-01', time: '00:20', birthplace: { name: '어딘가' } })
    const shiftedPrompt = buildMessages({ theme: 'natal', preview: false, charts: [shifted] })[1].content
    expect(shiftedPrompt).toContain('전제: 진태양시 보정으로 자정을 넘어, 일주는 태어난 날의 전날 기준이다.')
    expect(shiftedPrompt).toContain('전제: 출생지 경도를 몰라 서울 경도로 잡았다.')
    expect(shiftedPrompt).not.toContain('1992')
    expect(shiftedPrompt).not.toContain('1991')
    expect(buildMessages({ theme: 'natal', preview: false, charts: [calculateChart(request)] })[1].content).not.toContain('불확실')
  })

  it('requires the reading to mention the 절 and accepts either side under the pillar label', () => {
    const reading = mockReading('natal', false, [uncertain])
    expect(checkUncertain(reading, [uncertain]).ok).toBe(true)
    expect(checkUncertain({ ...reading, summary: '경계 이야기가 없는 요약이에요.' }, [uncertain]).ok).toBe(false)
    const withBody = (extra: string) => ({
      ...reading,
      sections: reading.sections.map((section, index) => (index === 0 ? { ...section, body: `${section.body} ${extra}` } : section)),
    })
    expect(checkClaims(withBody('입춘 뒤라면 연주 甲辰, 월주 丙寅일 수 있어요.'), [uncertain]).ok).toBe(true)
    expect(checkClaims(withBody('연주 乙巳일 수 있어요.'), [uncertain]).ok).toBe(false)
    // 경계가 없는 차트에서는 다른 간지를 연주라고 부를 수 없다.
    const plain = calculateChart(request)
    expect(checkClaims({ ...mockReading('natal', false, [plain]), summary: '연주 甲辰이에요.' }, [plain]).ok).toBe(false)
  })
})

describe('deadline, upstream errors, in-flight sharing', () => {
  const chart = calculateChart(request)
  const good = JSON.stringify(mockReading('natal', true, [chart]))

  it('gives the first attempt the whole deadline and the reading its output cap', async () => {
    const pair = [chart, calculateChart({ ...request, nickname: '별', gender: 'male', date: '1990-05-15' })]
    const provider = new ScriptedProvider([good, JSON.stringify(mockReading('compatibility', true, pair))])
    await run({ provider, charts: [chart], deadlineMs: 10_000 })
    // 본편은 이제 모두 조각으로 받는다. 한 번에 받는 것은 미리보기(와 사락의 본편)다.
    await run({ provider, charts: pair, theme: 'compatibility', preview: true })
    expect(provider.requests[0].timeoutMs).toBeGreaterThan(9900)
    expect(provider.requests[0].timeoutMs).toBeLessThanOrEqual(10_000)
    expect(provider.requests[1].timeoutMs).toBeGreaterThan(44_000)
    expect(provider.requests[1].timeoutMs).toBeLessThanOrEqual(45_000)
    // 미리보기 둘. 조각의 상한은 parts.test.ts가 본다.
    expect(provider.requests.map((item) => item.maxOutputTokens)).toEqual([4096, 4096])
  })

  it('answers 504 upstream_timeout and does not retry after a timeout or when little time is left', async () => {
    const logs: Array<Record<string, unknown>> = []
    // 시한 200ms: 첫 시도가 200ms를 다 쓰고 끊기면 다시 부르지 않고 504.
    const slow = new ScriptedProvider(['timeout', 'timeout', good])
    const error = await run({ provider: slow, charts: [chart], deadlineMs: 200, log: (entry) => logs.push(entry) }).catch((caught) => caught)
    expect(error).toMatchObject({ status: 504, code: 'upstream_timeout' })
    expect(slow.calls).toBe(1)
    expect(slow.requests[0].timeoutMs).toBeGreaterThan(190)

    // 검증 실패 뒤 남은 시간이 시한의 25%보다 적으면 다시 받지 않는다.
    const late = new ScriptedProvider([{ text: 'nope', delayMs: 90 }, good])
    const invalid = await run({ provider: late, charts: [chart], deadlineMs: 100, log: (entry) => logs.push(entry) }).catch((caught) => caught)
    expect(invalid).toMatchObject({ status: 502, code: 'invalid_model_output' })
    expect(late.calls).toBe(1)
    expect(logs.some((entry) => entry.event === 'reading_retry_skipped')).toBe(true)
  })

  it('retries an upstream error once, then answers 502 without the provider body', async () => {
    const logs: Array<Record<string, unknown>> = []
    const flaky = new ScriptedProvider(['http503', good])
    expect((await run({ provider: flaky, charts: [chart], log: (entry) => logs.push(entry) })).attempts).toBe(2)
    // 제공자 오류 뒤의 재시도는 '이전 출력' 메시지 없이 처음 프롬프트 그대로다.
    expect(flaky.requests[1].messages).toHaveLength(2)

    const down = new ScriptedProvider(['http503', 'http503'])
    const error = await run({ provider: down, charts: [chart], log: (entry) => logs.push(entry) }).catch((caught) => caught)
    expect(error).toMatchObject({ status: 502, code: 'upstream_error' })
    expect(error.message).not.toContain('quota')
    expect(logs.filter((entry) => entry.event === 'llm_error')).toHaveLength(3)
    expect(String(logs[0].detail)).toContain('quota')
  })

  it('does not retry a request error that would fail the same way again', async () => {
    const denied = new ScriptedProvider(['http403', good])
    const error = await run({ provider: denied, charts: [chart] }).catch((caught) => caught)
    expect(error).toMatchObject({ status: 502, code: 'upstream_error' })
    expect(denied.calls).toBe(1)
    // 429는 잠깐 뒤면 풀리므로 한 번 더 부른다.
    const busy = new ScriptedProvider(['http429', good])
    expect((await run({ provider: busy, charts: [chart] })).attempts).toBe(2)
  })

  it('keeps the validation reason in the log, not in the response', async () => {
    const logs: Array<Record<string, unknown>> = []
    const error = await run({ provider: new ScriptedProvider(['nope', 'nope']), charts: [chart], log: (entry) => logs.push(entry) }).catch((caught) => caught)
    expect(error).toMatchObject({ status: 502, code: 'invalid_model_output' })
    expect(error.message).not.toContain('JSON')
    expect(logs.filter((entry) => entry.event === 'reading_invalid').map((entry) => entry.reason)).toEqual([
      'JSON으로 읽히지 않습니다.',
      'JSON으로 읽히지 않습니다.',
    ])
  })

  it('hands the generation to keepAlive so it outlives the request, also when it fails', async () => {
    const kept: Array<Promise<unknown>> = []
    const cache = new MemoryCache()
    await run({ provider: new ScriptedProvider([good]), charts: [chart], cache, keepAlive: (work) => kept.push(work) })
    expect(kept).toHaveLength(1)
    // 캐시 히트는 만들 것이 없으므로 맡기지 않는다.
    await run({ provider: new ScriptedProvider([good]), charts: [chart], cache, keepAlive: (work) => kept.push(work) })
    expect(kept).toHaveLength(1)
    await run({ provider: new ScriptedProvider(['nope', 'nope']), charts: [chart], keepAlive: (work) => kept.push(work) }).catch(() => undefined)
    // 맡긴 프라미스는 거절되지 않는다(waitUntil에 처리되지 않은 거절을 남기지 않는다).
    await expect(Promise.all(kept)).resolves.toHaveLength(2)
  })

  it('shares one generation between concurrent requests with the same key', async () => {
    const provider = new ScriptedProvider([{ text: good, delayMs: 30 }, { text: good, delayMs: 30 }])
    const cache = new MemoryCache()
    const inflight: InflightMap = new Map()
    const [first, second, other] = await Promise.all([
      run({ provider, cache, inflight, charts: [chart] }),
      run({ provider, cache, inflight, charts: [calculateChart({ ...request, nickname: '바람' })] }),
      run({ provider, cache, inflight, charts: [chart], theme: 'christmas-love' }),
    ])
    expect(provider.calls).toBe(2)
    expect(first.cache).toBe('miss')
    expect(second.cache).toBe('hit')
    expect(second.usage.inputTokens).toBe(0)
    expect(second.usage.latencyMs).toBeGreaterThanOrEqual(20)
    expect(second.reading.factLine.startsWith('바람 사주')).toBe(true)
    expect(first.reading.factLine.startsWith(`${request.nickname} 사주`)).toBe(true)
    expect(other.cache).toBe('miss')
    expect(inflight.size).toBe(0)

    // 실패도 같이 받고, 표에 남지 않는다.
    const failing = new ScriptedProvider([{ text: 'nope', delayMs: 10 }, 'nope'])
    const results = await Promise.allSettled([
      run({ provider: failing, inflight, charts: [chart], cache: new MemoryCache() }),
      run({ provider: failing, inflight, charts: [chart], cache: new MemoryCache() }),
    ])
    expect(results.map((item) => item.status)).toEqual(['rejected', 'rejected'])
    expect(failing.calls).toBe(2)
    expect(inflight.size).toBe(0)
  })
})

describe('HTTP API', () => {
  it('serves a preview, then a cache hit, and a compatibility reading', async () => {
    const app = createApp({
      provider: new MockProvider(),
      cache: new MemoryCache(),
      ttlSeconds: 60,
      rates,
    })
    const health = await app.request('/v1/health')
    expect(health.status).toBe(200)
    expect((await app.request('/health')).status).toBe(404)
    const body = {
      person: {
        nickname: '모래',
        gender: 'female',
        calendar: 'solar',
        date: '1995-03-15',
        time: '14:30',
        birthplace: { name: '서울', longitude: 126.978 },
      },
      preview: true,
    }
    const post = (path: string, payload: unknown) =>
      app.request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) })
    const first = await post('/v1/readings/natal', body)
    expect(first.status).toBe(200)
    const firstJson = (await first.json()) as {
      cache: string
      provider: string
      sample: boolean
      reading: { factLine: string; intro: string }
      charts: Array<{ nickname?: string; pillars: { hour: { hanja: string } } }>
    }
    expect(firstJson.cache).toBe('miss')
    expect(firstJson.provider).toBe('mock')
    expect(firstJson.sample).toBe(true)
    expect(firstJson.reading.factLine).toContain('모래 사주 연주 乙亥')
    expect(firstJson.reading.intro).toContain('모래님')
    // 닉네임은 풀이 문장에만 나온다. 차트에는 싣지 않는다.
    expect(firstJson.charts[0].nickname).toBeUndefined()
    expect(firstJson.charts[0].pillars.hour.hanja).toBe('癸未')

    const second = await post('/v1/readings/natal', { ...body, person: { ...body.person, nickname: '별' } })
    const secondJson = (await second.json()) as { cache: string; usage: { inputTokens: number }; reading: { intro: string } }
    expect(secondJson.cache).toBe('hit')
    expect(secondJson.usage.inputTokens).toBe(0)
    expect(secondJson.reading.intro).toContain('별님')

    expect((await post('/v1/readings/natal', { person: { nickname: '' } })).status).toBe(400)
    expect((await post('/v1/readings/not-a-theme', body)).status).toBe(404)

    const pair = await post('/v1/readings/compatibility', {
      personA: body.person,
      personB: { ...body.person, nickname: '별', gender: 'male', date: '1990-05-15' },
    })
    expect(pair.status).toBe(200)
    const pairJson = (await pair.json()) as { theme: string; charts: unknown[]; reading: { factLine: string } }
    expect(pairJson.theme).toBe('compatibility')
    expect(pairJson.charts).toHaveLength(2)
    expect(pairJson.reading.factLine).toContain('모래 사주')
    expect(pairJson.reading.factLine).toContain('|| 별 사주')
  })

  it('maps timeouts to 504 and hides provider and internal error text', async () => {
    const post = (provider: LlmProvider) =>
      createApp({ provider, cache: new MemoryCache(), deadlineMs: 100, log: () => {} }).request('/v1/readings/natal', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ person: { ...request, nickname: '모래' }, preview: true }),
      })
    const timeout = await post(new ScriptedProvider(['timeout', 'timeout']))
    expect(timeout.status).toBe(504)
    expect(((await timeout.json()) as { error: { code: string } }).error.code).toBe('upstream_timeout')

    const upstream = await post(new ScriptedProvider(['http503', 'http503']))
    expect(upstream.status).toBe(502)
    const upstreamText = await upstream.text()
    expect(upstreamText).toContain('upstream_error')
    expect(upstreamText).not.toContain('quota')

    const crash = await post(new ScriptedProvider(['crash']))
    expect(crash.status).toBe(500)
    const crashText = await crash.text()
    expect(crashText).toContain('"internal"')
    expect(crashText).not.toContain('secret stack detail')
  })
})

describe('cache key', () => {
  it('is stable for the same value and changes when the chart changes', async () => {
    const left = await readingCacheKey({ a: 1, b: { d: 2, c: 3 } })
    const right = await readingCacheKey({ b: { c: 3, d: 2 }, a: 1 })
    expect(left).toBe(right)
    expect(await readingCacheKey({ a: 2 })).not.toBe(left)
    expect(stableStringify({ b: 1, a: 2 })).toBe(stableStringify({ a: 2, b: 1 }))
  })
})

type Step = string | { text: string; truncated?: boolean; delayMs?: number }

/** 정해 둔 응답을 차례로 낸다. 'timeout'은 timeoutMs 뒤에 끊기고, 'http503'·'http403'·'http429'는 오류 본문이 든 LlmError다. */
class ScriptedProvider implements LlmProvider {
  readonly id = 'mock' as const
  readonly model = 'scripted'
  calls = 0
  readonly requests: LlmRequest[] = []
  constructor(private readonly steps: Step[]) {}
  async complete(request: LlmRequest): Promise<LlmResponse> {
    this.calls += 1
    this.requests.push(request)
    const step = this.steps.shift() ?? ''
    if (step === 'timeout') {
      await new Promise((resolve) => setTimeout(resolve, request.timeoutMs ?? 0))
      throw new LlmError('timeout', `Gemini가 ${request.timeoutMs} ms 안에 답하지 않았습니다.`)
    }
    if (step === 'http503') throw new LlmError('http', 'Gemini 오류 (503)', 503, '{"error":{"message":"quota exceeded for project 123"}}')
    if (step === 'http403') throw new LlmError('http', 'Gemini 오류 (403)', 403, '{"error":{"message":"API key not valid"}}')
    if (step === 'http429') throw new LlmError('http', 'Gemini 오류 (429)', 429, '{"error":{"message":"rate limited"}}')
    if (step === 'crash') throw new Error('secret stack detail')
    const reply = typeof step === 'string' ? { text: step } : step
    if (reply.delayMs) await new Promise((resolve) => setTimeout(resolve, reply.delayMs))
    return {
      text: reply.text,
      truncated: reply.truncated,
      estimatedTokens: true,
      usage: { inputTokens: 10, outputTokens: 10, thoughtsTokens: 0 },
    }
  }
}

class SpyCache extends MemoryCache {
  readonly keys: string[] = []
  readonly values: string[] = []
  override async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    this.keys.push(key)
    this.values.push(value)
    await super.set(key, value, ttlSeconds)
  }
}
