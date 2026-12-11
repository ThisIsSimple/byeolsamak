import { calculateChart } from '@byeolsamak/saju-engine'
import { readingResponseSchema } from '@byeolsamak/contracts'
import { describe, expect, it } from 'vitest'
import { createApp } from '../src/api/app.js'
import { MemoryCache } from '../src/cache/memory.js'
import { MockProvider, renderMockPart } from '../src/llm/mock.js'
import type { LlmProvider, LlmRequest, LlmResponse } from '../src/llm/types.js'
import { buildMessages, promptContext, type PromptContext } from '../src/reading/prompts.js'
import { generateReading } from '../src/reading/service.js'
import { readingLength } from '../src/reading/text.js'
import { THEME_IDS, areasOf, areasOfPart, hasMonths, openingSectionOf, outlineOf, partsOf, type PartId, type ThemeId } from '../src/reading/themes.js'

// 지어낸 입력이다. 실제 사람의 생일이 아니다.
const person = {
  nickname: '모래',
  gender: 'female',
  calendar: 'solar',
  date: '1995-03-15',
  time: '14:30',
  birthplace: { name: '서울', longitude: 126.978 },
} as const
const chart = calculateChart(person)
const child = calculateChart({ ...person, nickname: '새싹', date: '2018-06-01' })
const other = calculateChart({ ...person, nickname: '별', gender: 'male', date: '1990-05-15' })
/** 긴 본편이 있는 것: 다섯 주제와 궁합. 궁합은 두 사람이다(어린 손님 쌍은 어른 한 명과 어린 손님 한 명). */
const LONG = [...THEME_IDS, 'compatibility'] as const
const chartsFor = (theme: (typeof LONG)[number], who: 'adult' | 'child') =>
  theme === 'compatibility' ? (who === 'child' ? [other, child] : [chart, other]) : [who === 'child' ? child : chart]
const rates = { inputUsdPerMtok: 0.75, outputUsdPerMtok: 3.75, usdKrw: 1400 }

/** mock의 조각을 내되, 조각별로 처음 몇 번은 고친 값을 낸다. */
class PartProvider implements LlmProvider {
  readonly id = 'mock' as const
  readonly model = 'parts'
  readonly requests: Array<{ part: PartId; request: LlmRequest }> = []
  constructor(private readonly spoil: Partial<Record<PartId, Array<(value: any) => unknown>>> = {}) {}
  async complete(request: LlmRequest): Promise<LlmResponse> {
    const context = request.context as PromptContext
    this.requests.push({ part: context.part, request })
    const value = renderMockPart(context)
    const change = this.spoil[context.part]?.shift()
    return {
      text: JSON.stringify(change ? change(value) : value),
      estimatedTokens: true,
      usage: { inputTokens: 10, outputTokens: 20, thoughtsTokens: 0 },
    }
  }
  calls(part: PartId): number {
    return this.requests.filter((item) => item.part === part).length
  }
}

function run(overrides: Partial<Parameters<typeof generateReading>[0]> & { provider: LlmProvider }) {
  return generateReading({
    theme: 'new-year-2027',
    preview: false,
    charts: [chart],
    cache: new MemoryCache(),
    ttlSeconds: 60,
    rates,
    log: () => {},
    ...overrides,
  })
}

describe('a long reading in parts', () => {
  it('splits the full reading of every theme, with a months part only where there is a month table', () => {
    for (const theme of THEME_IDS) {
      expect(partsOf(theme, false), theme).toEqual(
        hasMonths(theme) ? ['opening', 'areas-a', 'areas-b', 'months'] : ['opening', 'areas-a', 'areas-b'],
      )
      expect(partsOf(theme, true), theme).toEqual(['whole'])
    }
    expect(partsOf('natal', false)).toEqual(['opening', 'areas-a', 'areas-b'])
    // 궁합의 본편도 긴 본편이다. 달 표가 없다. 미리보기와, 긴 모양을 쓰지 않는 페르소나(사락)는 한 번에 받는다.
    expect(partsOf('compatibility', false)).toEqual(['opening', 'areas-a', 'areas-b'])
    expect(partsOf('compatibility', true)).toEqual(['whole'])
    expect(partsOf('compatibility', false, false)).toEqual(['whole'])
  })

  it('halves the area cards between the two area parts, the first taking the odd one', () => {
    for (const theme of LONG) {
      for (const minor of [false, true]) {
        const first = areasOfPart(theme, minor, 'areas-a')
        const second = areasOfPart(theme, minor, 'areas-b')
        expect([...first, ...second], theme).toEqual(areasOf(theme, minor))
        expect(second.length, theme).toBeGreaterThan(0)
        expect(first.length - second.length, theme).toBeGreaterThanOrEqual(0)
        expect(first.length - second.length, theme).toBeLessThanOrEqual(1)
      }
    }
    expect(areasOfPart('natal', false, 'areas-a').map((area) => area.id)).toEqual(['talent', 'work', 'wealth'])
    expect(areasOfPart('natal', false, 'areas-b').map((area) => area.id)).toEqual(['relations', 'daeun'])
    expect(areasOfPart('compatibility', false, 'areas-a').map((area) => area.id)).toEqual(['talk', 'fill', 'friction'])
    expect(areasOfPart('compatibility', false, 'areas-b').map((area) => area.id)).toEqual(['daily', 'year'])
  })

  it('passes the mock parts of every theme through the schema and the checks, for an adult and a child', async () => {
    for (const theme of LONG) {
      for (const who of ['adult', 'child'] as const) {
        const provider = new PartProvider()
        const outcome = await run({ provider, theme, charts: chartsFor(theme, who) })
        const label = `${theme} ${who}`
        expect(outcome.attempts, label).toBe(1)
        const areas = areasOf(theme, who === 'child')
        expect(outcome.reading.sections.map((section) => section.title), label).toEqual([
          openingSectionOf(theme).title,
          ...areas.map((area) => area.title),
          ...(hasMonths(theme) ? ['좋은 때와 조심할 때'] : []),
        ])
        expect(outcome.reading.scores.map((score) => score.key), label).toEqual(areas.map((area) => area.id))
        expect(outcome.reading.months?.length, label).toBe(hasMonths(theme) ? 12 : undefined)
        // 응답의 차례는 실제 칸과 같은 제목을 같은 순서로 적는다.
        const outline = outlineOf(theme, who === 'child')
        expect(outline?.sections.filter((title) => !['총평', '열두 달', '행운과 습관'].includes(title)), label).toEqual(
          outcome.reading.sections.map((section) => section.title),
        )
        expect(outline?.approxChars, label).toBeGreaterThanOrEqual(2500)
      }
    }
  })

  it('keeps adult words out of every card title and prompt line a child gets', () => {
    const adultWord = /연애|연인|썸|데이트|고백|이별|결혼|배우자|애인|투자|계약|주식|부동산|대출|취업/
    for (const theme of LONG) {
      for (const area of areasOf(theme, true)) {
        expect(area.title, `${theme} ${area.id}`).not.toMatch(adultWord)
        expect(area.focus, `${theme} ${area.id}`).not.toMatch(adultWord)
      }
      expect(outlineOf(theme, true)?.sections.join(' '), theme).not.toMatch(adultWord)
    }
  })

  it('words the opening and the area cards for the theme, not for the year, where the theme is not about 2027', () => {
    const user = (theme: ThemeId, part: PartId) => buildMessages({ theme, preview: false, charts: [chart], part })[1].content
    expect(user('new-year-2027', 'opening')).toContain('- keywords: 한 해의 열쇠말 3개.')
    expect(user('new-year-2027', 'areas-a')).toContain('2027년에 생기기 쉬운 일 2문장 → 2027년에 해 볼 일 한 가지를 구체적으로 2문장')
    expect(user('natal', 'opening')).toContain('- keywords: 타고난 결의 열쇠말 3개.')
    expect(user('natal', 'opening')).toContain("긴 풀이라 2부분(")
    // 영역 칸을 두 번에 받아도 모델에게는 한 부분이다.
    expect(user('natal', 'areas-b')).toContain("긴 풀이라 2부분(")
    expect(user('new-year-2027', 'areas-a')).toContain("긴 풀이라 3부분(")
    expect(user('natal', 'areas-a')).toContain('살면서 되풀이되기 쉬운 일 2문장 → 평소에 해 볼 일 한 가지를 구체적으로 2문장')
    expect(user('natal', 'areas-b')).toContain("- daeun: '대운의 흐름' 칸.")
    expect(user('natal', 'areas-a')).not.toContain("- daeun:")
    for (const part of ['areas-a', 'areas-b'] as const) expect(user('natal', part), part).not.toContain('2027년에 해 볼 일')
    // 크리스마스: 이틀이 드는 세운·월운 줄이 조각 모두에 있고, 근거 줄의 보기에 2027 세운을 적지 않는다.
    for (const part of ['opening', 'areas-a', 'areas-b'] as const) {
      expect(user('christmas-love', part), part).toContain('크리스마스(2026년 12월 24일·25일): 세운 병오')
      expect(user('christmas-love', part), part).toContain("'일간 ○○ · 세운 ○○ 식신 · 월운 ○○ 정재'")
      expect(user('christmas-love', part), part).toContain('24일과 25일의 차이를 간지나 십신으로 설명하지 않는다.')
      expect(user('christmas-love', part), part).toContain("'새해로 가는 길' 칸에서만 말한다.")
    }
    for (const part of ['areas-a', 'areas-b'] as const) expect(user('christmas-love', part), part).toContain('이번 연말에 생기기 쉬운 일 2문장 → 이번 크리스마스 무렵에 해 볼 일 한 가지를 구체적으로 2문장')
    // 단정하는 낱말을 쓰지 말라는 줄은 조각마다 있다.
    for (const part of partsOf('love-2027', false)) expect(user('love-2027', part), part).toContain('"반드시", "무조건"을 쓰지 않는다.')
    expect(user('love-2027', 'areas-a')).toContain("- meeting: '새 인연' 칸.")
    expect(user('money-work-2027', 'areas-a')).toContain("- income: '들어오는 돈' 칸.")
    expect(user('money-work-2027', 'areas-b')).toContain("- craft: '일하는 방식' 칸.")
    expect(user('money-work-2027', 'months')).toContain('2027 월운(')
  })

  it('asks for the four parts at once and joins them in order', async () => {
    const provider = new PartProvider()
    const outcome = await run({ provider })
    expect(provider.requests.map((item) => item.part)).toEqual(['opening', 'areas-a', 'areas-b', 'months'])
    expect(provider.requests.map((item) => item.request.maxOutputTokens)).toEqual([6144, 8192, 8192, 10240])
    const { reading } = outcome
    // 칸의 id와 제목은 서버가 붙인다.
    expect(reading.sections.map((section) => [section.id, section.title])).toEqual([
      ['natal', '타고난 결'],
      ['money', '돈'],
      ['work', '일'],
      ['relations', '관계'],
      ['living', '몸과 생활'],
      ['timing', '좋은 때와 조심할 때'],
    ])
    for (const section of reading.sections) expect(section.basis, section.id).toBeTruthy()
    expect(reading.scores.map((score) => [score.key, score.label])).toEqual([
      ['money', '돈'],
      ['work', '일'],
      ['relations', '관계'],
      ['living', '몸과 생활'],
    ])
    expect(reading.keywords).toHaveLength(3)
    expect(reading.lucky.note).toBeTruthy()
    expect(reading.months).toHaveLength(12)
    expect(reading.factLine.startsWith('모래 사주')).toBe(true)
    // 손님 라벨은 모든 칸에서 닉네임으로 바뀐다.
    expect(JSON.stringify(reading)).not.toContain('손님')
    expect(reading.summary).toContain('모래님')
    // 조각 넷의 토큰을 더한다. 시도 횟수는 가장 여러 번 부른 조각의 것이다.
    expect(outcome.usage).toMatchObject({ inputTokens: 40, outputTokens: 80 })
    expect(outcome.attempts).toBe(1)
    expect(outcome.cache).toBe('miss')
    expect(readingLength(reading)).toBeGreaterThan(2500)
  })

  it('gives each part only the facts it writes about', () => {
    const user = (part: PartId) => buildMessages({ theme: 'new-year-2027', preview: false, charts: [chart], part })[1].content
    expect(user('months')).toContain('2027 월운(')
    for (const part of ['opening', 'areas-a', 'areas-b'] as const) expect(user(part), part).not.toContain('2027 월운(')
    expect(user('opening')).toContain('행운 기준')
    expect(user('opening')).toContain('[factLine]')
    expect(user('opening')).toContain('[장면]')
    for (const part of ['areas-a', 'areas-b', 'months'] as const) {
      expect(user(part), part).not.toContain('행운 기준')
      expect(user(part), part).not.toContain('[factLine]')
      expect(user(part), part).not.toContain('[장면]')
    }
    // 영역 조각은 자기 칸만 받아 쓰고, 나머지 칸은 이름만 듣는다.
    expect(user('areas-a')).toContain("- money: '돈' 칸.")
    expect(user('areas-a')).toContain("- work: '일' 칸.")
    expect(user('areas-a')).not.toContain('- relations:')
    expect(user('areas-a')).toContain('영역별 풀이는 모두 4칸(돈, 일, 관계, 몸과 생활)이고, 여기서는 그중 아래 2칸만 그 키 이름으로 쓴다. 나머지 칸(관계, 몸과 생활)은 다른 곳에서 쓰니')
    expect(user('areas-b')).toContain("- relations: '관계' 칸.")
    expect(user('areas-b')).toContain("- living: '몸과 생활' 칸.")
    expect(user('areas-b')).not.toContain('- money:')
    expect(user('areas-b')).toContain('나머지 칸(돈, 일)은 다른 곳에서 쓰니')
    // 어린 손님에게는 영역 칸이 바뀐다.
    const kid = buildMessages({ theme: 'new-year-2027', preview: false, charts: [child], part: 'areas-a' })[1].content
    expect(kid).toContain("- pocket: '용돈' 칸.")
    expect(kid).not.toContain("'돈' 칸")
    expect(kid).not.toMatch(/\(돈, 일/)
    // 조각마다 프롬프트가 다르므로 캐시 키도 다르다. mock이 읽는 context에 조각이 들어 있다.
    expect(promptContext({ theme: 'new-year-2027', preview: false, charts: [chart], part: 'areas-b' }).part).toBe('areas-b')
    expect(promptContext({ theme: 'natal', preview: false, charts: [chart] }).part).toBe('whole')
  })

  it('swaps the area cards for a child', async () => {
    const outcome = await run({ provider: new PartProvider(), charts: [child] })
    expect(outcome.reading.sections.map((section) => section.title)).toEqual(['타고난 결', '용돈', '공부', '친구와 가족', '몸과 생활', '좋은 때와 조심할 때'])
    expect(outlineOf('new-year-2027', true)?.sections).toContain('용돈')
    expect(outlineOf('new-year-2027', false)).toEqual({
      sections: ['총평', '타고난 결', '돈', '일', '관계', '몸과 생활', '열두 달', '좋은 때와 조심할 때', '행운과 습관'],
      approxChars: 5000,
    })
    expect(outlineOf('natal', false)?.sections).toEqual(['총평', '타고난 결', '재능', '일과 자리', '돈의 결', '사람 사이', '대운의 흐름', '행운과 습관'])
    expect(outlineOf('compatibility', false)).toEqual({
      sections: ['총평', '두 사람의 결', '말과 마음', '서로 채움', '부딪힐 때', '함께하는 날', '2027 둘의 해', '행운과 습관'],
      approxChars: 4000,
    })
    // 어린 손님 쌍도 같은 칸 제목이다(볼 것만 친구·가족 말로 바뀐다).
    expect(outlineOf('compatibility', true)).toEqual(outlineOf('compatibility', false))
  })

  it('asks again only for the part that failed, with the reason', async () => {
    const logs: Array<Record<string, unknown>> = []
    const provider = new PartProvider({
      'areas-a': [(value) => ({ ...value, money: { ...value.money, body: '짧아요.' } })],
      months: [(value) => ({ ...value, timing: { ...value.timing, body: `${value.timing.body} 일주 甲子예요.` } })],
    })
    const outcome = await run({ provider, log: (entry) => logs.push(entry) })
    expect(provider.calls('opening')).toBe(1)
    // 영역 칸의 절반이 거절되어도 나머지 절반은 다시 받지 않는다.
    expect(provider.calls('areas-a')).toBe(2)
    expect(provider.calls('areas-b')).toBe(1)
    expect(provider.calls('months')).toBe(2)
    expect(outcome.attempts).toBe(2)
    const retries = provider.requests.filter((item) => item.request.messages.length === 3)
    expect(retries.map((item) => item.part).sort()).toEqual(['areas-a', 'months'])
    expect(retries.find((item) => item.part === 'areas-a')?.request.messages[2].content).toContain('money.body: 너무 짧다')
    expect(retries.find((item) => item.part === 'months')?.request.messages[2].content).toContain('차트에 없는 간지: 甲子')
    // 로그에는 어느 조각의 일인지 적힌다.
    expect(logs.filter((entry) => entry.event === 'reading_invalid').map((entry) => entry.part).sort()).toEqual(['areas-a', 'months'])
    // 다시 받은 절반과 한 번에 받은 절반이 순서대로 이어진다.
    expect(outcome.reading.scores.map((score) => score.key)).toEqual(['money', 'work', 'relations', 'living'])
  })

  it('keeps the parts that passed when one fails, so the next request only redoes that one', async () => {
    const cache = new MemoryCache()
    const broken = (value: any) => ({ ...value, months: value.months.slice(0, 11) })
    const provider = new PartProvider({ months: [broken, broken] })
    const error = await run({ provider, cache }).catch((caught) => caught)
    expect(error).toMatchObject({ status: 502, code: 'invalid_model_output' })
    expect(provider.requests).toHaveLength(5)

    const again = await run({ provider, cache })
    expect(provider.requests).toHaveLength(6)
    expect(provider.requests.at(-1)?.part).toBe('months')
    expect(again.cache).toBe('miss')
    expect(again.reading.months).toHaveLength(12)
    expect(again.usage).toMatchObject({ inputTokens: 10, outputTokens: 20 })

    const third = await run({ provider, cache })
    expect(provider.requests).toHaveLength(6)
    expect(third.cache).toBe('hit')
    expect(third.usage).toMatchObject({ inputTokens: 0, outputTokens: 0, estimatedKrw: 0 })
  })

  it('says the 절 once, in the opening part only', async () => {
    const edge = calculateChart({ ...person, nickname: '경계', date: '2024-02-04', time: null })
    if (edge.uncertain.length === 0 || !edge.boundary) throw new Error('절입 경계 픽스처가 아니다')
    const user = (part: PartId) => buildMessages({ theme: 'new-year-2027', preview: false, charts: [edge], part })[1].content
    expect(user('opening')).toContain('summary나 첫 section에서')
    for (const part of ['areas-a', 'areas-b'] as const) expect(user(part), part).toContain('안내는 여는 부분에서 한다')
    const outcome = await run({ provider: new PartProvider(), charts: [edge] })
    expect(outcome.reading.summary).toContain(edge.boundary.term)
  })

  it('answers over HTTP with the outline and a shape the contract accepts', async () => {
    const app = createApp({ provider: new MockProvider(), cache: new MemoryCache() })
    const post = (preview: boolean) =>
      app.request('/v1/readings/new-year-2027', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ person, preview }),
      })
    const full = readingResponseSchema.parse(await (await post(false)).json())
    expect(full.outline).toEqual(outlineOf('new-year-2027', false))
    expect(full.reading.sections).toHaveLength(6)
    expect(full.reading.sections[1].basis).toBeTruthy()
    // 미리보기는 한 번에 받는 짧은 풀이지만, 본편의 차례를 같이 준다.
    const preview = readingResponseSchema.parse(await (await post(true)).json())
    expect(preview.outline).toEqual(full.outline)
    expect(preview.reading.sections.length).toBeLessThanOrEqual(2)
    expect(preview.reading.keywords).toBeUndefined()
    // 달 표가 없는 주제의 본편에는 열두 달 조각이 없고, 달과 '좋은 때' 칸이 없다.
    const natal = readingResponseSchema.parse(
      await (
        await app.request('/v1/readings/natal', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ person }),
        })
      ).json(),
    )
    expect(natal.outline).toEqual(outlineOf('natal', false))
    expect(natal.reading.months).toBeUndefined()
    expect(natal.reading.sections.map((section) => section.id)).toEqual(['natal', 'talent', 'work', 'wealth', 'relations', 'daeun'])
    // 궁합의 본편도 긴 본편이라 차례와 열쇠말이 온다. 미리보기에도 차례가 온다.
    const postPair = (preview: boolean) =>
      app.request('/v1/readings/compatibility', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ personA: person, personB: { ...person, nickname: '별', gender: 'male', date: '1990-05-15' }, preview }),
      })
    const pair = readingResponseSchema.parse(await (await postPair(false)).json())
    expect(pair.outline).toEqual(outlineOf('compatibility', false))
    expect(pair.reading.keywords).toHaveLength(3)
    expect(pair.reading.sections.map((section) => section.id)).toEqual(['people', 'talk', 'fill', 'friction', 'daily', 'year'])
    expect(pair.reading.scores.map((score) => score.label)).toEqual(['말과 마음', '서로 채움', '부딪힐 때', '함께하는 날', '2027 둘의 해'])
    expect(pair.reading.lucky.note).toBeTruthy()
    // 손님 라벨은 닉네임으로 바뀐다.
    expect(JSON.stringify(pair.reading)).not.toMatch(/첫째 손님|둘째 손님/)
    const pairPreview = readingResponseSchema.parse(await (await postPair(true)).json())
    expect(pairPreview.outline).toEqual(pair.outline)
    expect(pairPreview.reading.keywords).toBeUndefined()
  })
})

describe('the long compatibility reading', () => {
  it('checks the basis lines of each area part against the two people, and retries only that part', async () => {
    // 子는 두 사람 어디에도 없다. 자·오 충은 [두 사람 사이]에도, 한 사람의 원국 안에도 없는 관계다.
    const spoil = (value: Record<string, { basis: string }>) => ({ ...value, talk: { ...value.talk, basis: '일간 을·경 · 자·오 충' } })
    const provider = new PartProvider({ 'areas-a': [spoil] })
    const logs: Array<Record<string, unknown>> = []
    const outcome = await run({ provider, theme: 'compatibility', charts: [chart, other], log: (entry) => logs.push(entry as never) })
    expect(outcome.attempts).toBe(2)
    expect(['opening', 'areas-a', 'areas-b'].map((part) => provider.calls(part as PartId))).toEqual([1, 2, 1])
    const invalid = logs.filter((entry) => entry.event === 'reading_invalid')
    expect(invalid.map((entry) => entry.part)).toEqual(['areas-a'])
    expect(invalid[0].reason).toBe('근거 줄에 [두 사람 사이]에 없는 관계가 있습니다.')
  })
})
