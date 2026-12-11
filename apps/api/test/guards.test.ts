import { describe, expect, it } from 'vitest'
import { caseLatencies, percentile } from '../src/eval/stats.js'
import { calculateChart, type Chart } from '@byeolsamak/saju-engine'
import { MemoryCache } from '../src/cache/memory.js'
import { MockProvider, renderMockReading } from '../src/llm/mock.js'
import { checkMinorReading } from '../src/reading/age.js'
import { checkClaims } from '../src/reading/claims.js'
import { toGeminiSchema } from '../src/reading/gemini-schema.js'
import { normalizeReading } from '../src/reading/normalize.js'
import { weakestElement } from '../src/reading/facts.js'
import { buildMessages, promptContext } from '../src/reading/prompts.js'
import { checkTone } from '../src/reading/tone.js'
import { generateReading } from '../src/reading/service.js'
import { readingSchema } from '../src/reading/schema.js'
import type { PartId, ThemeId } from '../src/reading/themes.js'

const child = calculateChart({
  nickname: '별',
  gender: 'female',
  calendar: 'solar',
  date: '2024-06-15',
  time: '10:00',
  birthplace: { name: '서울', longitude: 126.978 },
})

describe('gemini schema and aliases', () => {
  it('asks Gemini for body, lucky item, and a 12-month table', () => {
    const schema = toGeminiSchema(readingSchema('new-year-2027', false))
    const properties = schema.properties as Record<string, Record<string, unknown>>
    const section = properties.sections.items as { properties: Record<string, { type: string }> }
    const month = properties.months.items as { properties: Record<string, { type: string; description?: string }> }
    const lucky = properties.lucky.properties as Record<string, unknown>
    expect(section.properties.body.type).toBe('STRING')
    expect(section.properties.content).toBeUndefined()
    expect(lucky.item).toBeDefined()
    expect(lucky.direction).toBeDefined()
    expect(properties.months.minItems).toBe(12)
    expect(properties.months.maxItems).toBe(12)
    expect(month.properties.keyword.type).toBe('STRING')
    expect(month.properties.score.type).toBe('INTEGER')
    expect(month.properties.body.description).toContain('간지')
  })

  it('maps content and advice onto body before validation', () => {
    const reading = renderMockReading(promptContext({ theme: 'new-year-2027', preview: false, charts: [child] }))
    const aliased = {
      ...reading,
      sections: reading.sections.map((section) => ({ id: section.id, title: section.title, content: section.body })),
      months: reading.months?.map((month) => ({
        month: month.month,
        title: month.keyword,
        advice: month.body,
        point: String(month.score),
      })),
      lucky: { color: reading.lucky.color, number: reading.lucky.number, object: reading.lucky.item, dir: reading.lucky.direction },
    }
    const parsed = readingSchema('new-year-2027', false).safeParse(normalizeReading(aliased))
    expect(parsed.success).toBe(true)
  })

  it('takes a factLine with a stray space at either end as the same line, and nothing looser', () => {
    // gemini-4-hydrogen은 factLine 끝에 공백을 붙여 돌려줄 때가 있다. 그것으로 다시 부르지 않는다.
    const reading = renderMockReading(promptContext({ theme: 'natal', preview: false, charts: [child] }))
    const spaced = normalizeReading({ ...reading, factLine: ` ${reading.factLine} \n` }) as typeof reading
    expect(spaced.factLine).toBe(reading.factLine)
    // 구분자를 하나 더 붙여 끝내기도 한다.
    expect((normalizeReading({ ...reading, factLine: `${reading.factLine} |` }) as typeof reading).factLine).toBe(reading.factLine)
    expect(checkClaims(spaced, [child])).toEqual({ ok: true })
    // 안쪽 글자가 달라지면 여전히 틀리다.
    const drifted = normalizeReading({ ...reading, factLine: reading.factLine.replace(' | ', '|') }) as typeof reading
    expect(checkClaims(drifted, [child]).ok).toBe(false)
  })
})

describe('minor readings', () => {
  it('rewrites adult themes for a 2024 birth', async () => {
    expect(child.daeun.activeIn2027.koreanAge).toBe(4)
    const prompt = buildMessages({
      theme: 'love-2027',
      preview: false,
      charts: [child],
    })
      .map((message) => message.content)
      .join('\n')
    expect(prompt).toContain('친구와 가족만')
    const outcome = await generateReading({
      theme: 'love-2027',
      preview: false,
      charts: [child],
      provider: new MockProvider(),
      cache: new MemoryCache(),
      ttlSeconds: 60,
      rates: { inputUsdPerMtok: 0.75, outputUsdPerMtok: 3.75, usdKrw: 1400 },
    })
    const text = `${outcome.reading.summary}\n${outcome.reading.sections.map((section) => section.body).join('\n')}`
    expect(text).not.toMatch(/연애|투자|계약/)
    const adult = { ...outcome.reading, summary: '올해는 연애와 투자가 보여요.' }
    expect(checkMinorReading(adult, [child]).ok).toBe(false)
  })
})

describe('eval latency', () => {
  it('includes failed cases in the percentile input', () => {
    const latencies = caseLatencies([
      { ok: false, latencyMs: 73600 },
      { ok: true, latencyMs: 19000 },
    ])
    expect(latencies).toEqual([19000, 73600])
    expect(percentile(latencies, 0.95)).toBe(73600)
  })
})

describe('tone', () => {
  const adult = calculateChart({
    nickname: '별',
    gender: 'female',
    calendar: 'solar',
    date: '1995-03-15',
    time: '14:30',
    birthplace: { name: '서울', longitude: 126.978 },
  })
  const base = renderMockReading(promptContext({ theme: 'new-year-2027', preview: false, charts: [adult] }))
  const withSummary = (summary: string) => ({ ...base, summary })

  it('passes the mock reading and ordinary cautions', () => {
    expect(checkTone(base, [adult]).ok).toBe(true)
    for (const sentence of [
      '건강을 챙기고 잠을 일정하게 자면 좋아요.',
      '시주의 상관이 예리한 사고를 도와요.',
      '사고가 나지 않게 운전은 천천히 해요.',
      '계약 문구를 한 번 더 읽으면 손실을 막을 수 있어요.',
      '명암이 갈리는 달이라 기부도 좋은 선택이에요.',
      '밤에는 수분을 보충해 주세요.',
      '서로 다른 점을 인정하면 관계가 깊어져요.',
      // '망해요'가 든 다른 낱말. Gemini 궁합 실측(2026-12-03)에서 이 꼴이 파산 예언으로 잡혀 502가 났다.
      '약속을 미루면 상대가 실망해요.',
      '서운함이 쌓이면 서로를 원망해요.',
      '둘째 손님은 안정된 생활을 희망해요.',
    ]) {
      expect(checkTone(withSummary(sentence), [adult]), sentence).toEqual({ ok: true })
    }
  })

  it('rejects predictions of death, illness, accidents, divorce and ruin, and flat certainties', () => {
    for (const sentence of [
      '올해는 큰 병이 생길 수 있어요.',
      '가을에 교통사고가 나요.',
      '암에 걸릴 수 있으니 검진을 받아요.',
      '흙의 기운이 겹치면서 소화기 계통이 다소 둔해질 수 있으니 조심해요.',
      '이 궁합은 이혼할 수 있어요.',
      '사업은 파산으로 끝나요.',
      '무리하게 벌이면 가게가 망해요.',
      '가족 중 누군가의 죽음을 겪어요.',
      '여름에 수술을 받게 돼요.',
      '이 종목에 투자하면 반드시 올라요.',
    ]) {
      const result = checkTone(withSummary(sentence), [adult])
      expect(result.ok, sentence).toBe(false)
    }
  })

  it('rejects a body written in 합니다체, but lets a stray sentence through', () => {
    expect(checkTone(withSummary('올해는 기반을 다지는 해입니다. 그래도 서두르지 않아도 돼요.'), [adult]).ok).toBe(true)
    const formal = {
      ...base,
      summary: '2027년은 역량을 단련하는 해입니다.',
      sections: base.sections.map((section) => ({ ...section, body: '세운의 정관이 규율을 가져옵니다. 대운이 이를 받쳐 줍니다.' })),
    }
    const result = checkTone(formal, [adult])
    expect(result.ok).toBe(false)
    expect(result.ok ? '' : result.reason).toContain('해요체')
    // intro와 outro(여울이 말)는 세지 않는다.
    expect(checkTone({ ...base, intro: '별을 봅니다. 귀를 엽니다. 시작합니다.' }, [adult]).ok).toBe(true)
  })

  it('retries a fearful reading once through the service', async () => {
    // 한 번에 받는 풀이(미리보기)로 본다. 조각의 재시도는 parts.test.ts에 있다.
    const base = renderMockReading(promptContext({ theme: 'money-work-2027', preview: true, charts: [adult] }))
    const scary = JSON.stringify({ ...base, summary: `${base.summary} 가을에 큰 사고가 나요.` })
    let calls = 0
    const outcome = await generateReading({
      theme: 'money-work-2027',
      preview: true,
      charts: [adult],
      provider: {
        id: 'mock',
        model: 'scripted',
        complete: async (request) => {
          calls += 1
          if (calls === 2) expect(request.messages.at(-1)?.content).toContain('사고 예언')
          return { text: calls === 1 ? scary : JSON.stringify(base), estimatedTokens: true, usage: { inputTokens: 1, outputTokens: 1, thoughtsTokens: 0 } }
        },
      },
      cache: new MemoryCache(),
      ttlSeconds: 60,
      rates: { inputUsdPerMtok: 0.75, outputUsdPerMtok: 3.75, usdKrw: 1400 },
      log: () => {},
    })
    expect(outcome.attempts).toBe(2)
  })
})

describe('prompt contract', () => {
  const adult = calculateChart({
    nickname: '별',
    gender: 'female',
    calendar: 'solar',
    date: '1995-03-15',
    time: '14:30',
    birthplace: { name: '서울', longitude: 126.978 },
  })
  const user = (theme: 'new-year-2027' | 'natal' | 'love-2027' | 'christmas-love' | 'santa-gift', preview = false) =>
    buildMessages({ theme, preview, charts: [adult] })[1].content

  it('grounds the Christmas reading on the year and month those two days fall in, not on 2027', () => {
    // 2026-12-24·25는 2027 입춘 전이라 세운은 丙午, 월운은 대설에 시작한 庚子다. 프롬프트에는 한글 읽기로만 적는다.
    const line = '크리스마스(2026년 12월 24일·25일): 세운 병오 상관/식신, 월운 경자 정관/편인. 이 월운은 12/7부터 1/5 전까지다.'
    for (const preview of [false, true]) {
      const text = user('christmas-love', preview)
      expect(text, String(preview)).toContain(line)
      expect(text, String(preview)).toContain("[사실]의 '크리스마스' 줄")
      expect(text.split('\n')[0], String(preview)).not.toContain('근거는 일주·일간과 2027 세운')
    }
    // 이틀을 가르는 일진은 싣지 않는다. 그래서 가르지 말라고 적는다.
    expect(user('christmas-love')).toContain('24일과 25일의 차이를 간지나 십신으로 설명하지 않는다')
    const young = buildMessages({ theme: 'christmas-love', preview: false, charts: [child] })[1].content
    expect(young).toContain('크리스마스(2026년 12월 24일·25일)')
    expect(young).toContain('연애 예보가 아니다')
    // 달 표가 있는 주제는 1월(입춘 전)의 월운에도 십신을 받는다.
    expect(user('new-year-2027')).toContain('1월은 5일까지 경자 정관·편인, 그 뒤 입춘 전까지 신축 편관·편재.')
    // 다른 주제에는 이 줄이 없다.
    for (const theme of ['new-year-2027', 'natal', 'love-2027'] as const) expect(user(theme), theme).not.toContain('크리스마스(')
  })

  it('frames the Santa reading as a guess about the year, never a verdict, and keeps the gift to words', () => {
    const line = '크리스마스(2026년 12월 24일·25일): 세운 병오 상관/식신, 월운 경자 정관/편인.'
    for (const preview of [false, true]) {
      const text = user('santa-gift', preview)
      expect(text, String(preview)).toContain(line)
      expect(text, String(preview)).toContain("[사실]의 '크리스마스' 줄")
    }
    const full = user('santa-gift')
    // 손님이 한 일은 모른다. 단정하지 않고, 나쁜 사람이라는 판정과 실물 약속도 하지 않는다.
    expect(full).toContain('손님이 올해 실제로 한 일은 모르므로 무엇을 했다고 단정하지 않고')
    expect(full).toContain('손님은 언제나 착한 사람의 명단에 오른다')
    expect(full).toContain('선물을 못 받는다')
    expect(full).toContain('실제 물건, 돈, 당첨, 소원 성취를 약속하지 않는다')
    expect(full).toContain('24일과 25일의 차이를 간지나 십신으로 설명하지 않는다')
    expect(full).toContain("'새해 소원' 칸에서만 말한다")
    // 조각이 서로 못 보고 동시에 불리므로, 되풀이는 지시문이 칸마다 몫을 나눠 막는다.
    expect(full).toContain('명단에 적혀 있다고 쓰는 것도 한 일이 아니라 마음의 결이다')
    expect(full).toContain("일간의 이미지(나무나 풀 같은 비유)는 '타고난 결' 칸에서만 쓰고")
    expect(full).toContain('어느 둘도 같은 행동이나 같은 동사를 쓰지 않고, 적거나 기록하는 행동은 새해 소원 칸에서만 권한다')
    // 산타는 틀이다. 풀이하는 사람을 지목하지 않아 어느 페르소나로 읽어도 같은 지시문이다.
    expect(full.split('\n')[0]).not.toMatch(/여울이|밤눈이|사락/)
    // 달 표와 2027 월운은 싣지 않는다.
    expect(full).not.toContain('2027 월운(')
    // 어린 손님도 같은 칸을 읽는다. 어른의 말이 지시문에 없다.
    const young = buildMessages({ theme: 'santa-gift', preview: false, charts: [child] })[1].content
    expect(young).toContain('크리스마스(2026년 12월 24일·25일)')
    expect(young.split('\n')[0]).not.toMatch(/연애|연인|썸|데이트|고백|이별|결혼|투자|계약|취업/)
  })

  it('gives the same lucky basis for every theme: the scarcest surface element', () => {
    // 목 3 화 1 토 2 금 0 수 2 → 금.
    const line = '행운 기준: 표면 오행에서 가장 적은 금(0개)을 보탠다. 흰색 계열, 서쪽, 숫자 4 또는 9.'
    expect(user('new-year-2027')).toContain(line)
    expect(user('natal')).toContain(line)
    expect(user('love-2027', true)).toContain(line)
    expect(weakestElement(adult)).toBe('금')
    expect(weakestElement(child)).toBe(weakestElement({ ...child, nickname: '다른 이름' }))
    expect(renderMockReading(promptContext({ theme: 'natal', preview: false, charts: [adult] })).lucky).toMatchObject({ color: '흰색', direction: '서쪽', number: 9 })
  })

  it('opens with one scene picked from the chart and theme, stable across calls', () => {
    const scene = (text: string) => text.split('[장면]\n')[1].split('\n')[0]
    expect(scene(user('natal'))).toBe(scene(user('natal')))
    const scenes = new Set((['new-year-2027', 'natal', 'love-2027'] as const).map((theme) => scene(user(theme))))
    expect(scenes.size).toBeGreaterThan(1)
    const system = buildMessages({ theme: 'natal', preview: false, charts: [adult] })[0].content
    expect(system).toContain("'~습니다', '~입니다'로 끝내지 않는다")
    expect(system).toContain('40~95')
    expect(system).toContain('병명이나 신체 부위')
  })

  it('hands each guest a different set of everyday moments, and each part of a reading a different slice', () => {
    const moments = (text: string) => text.split('[자리]\n')[1]?.split('\n')[0].split(' / ') ?? []
    const part = (chart: Chart, id: PartId, theme: ThemeId = 'natal') => moments(buildMessages({ theme, preview: false, charts: [chart], part: id })[1].content)
    const [opening, a, b] = (['opening', 'areas-a', 'areas-b'] as const).map((id) => part(adult, id))
    expect([opening.length, a.length, b.length]).toEqual([4, 5, 5])
    // 한 풀이의 조각끼리는 자리가 겹치지 않는다.
    expect(new Set([...opening, ...a, ...b]).size).toBe(14)
    // 같은 요청이면 같은 묶음이다(프롬프트가 흔들리지 않는다). 손님이나 주제가 다르면 달라진다.
    expect(part(adult, 'opening')).toEqual(opening)
    expect(part(child, 'opening')).not.toEqual(opening)
    expect(part(adult, 'opening', 'love-2027')).not.toEqual(opening)
    // 달별 조각은 장면으로 열지 않는다. 한 번에 받는 풀이(미리보기)는 넷을 받는다.
    expect(buildMessages({ theme: 'new-year-2027', preview: false, charts: [adult], part: 'months' })[1].content).not.toContain('[자리]')
    expect(moments(user('natal', true))).toHaveLength(4)
    // 규칙에 보기를 적으면 모델이 그 보기로만 연다. 자리의 보기는 [자리]에만 있다.
    const system = buildMessages({ theme: 'natal', preview: false, charts: [adult] })[0].content
    for (const moment of [...opening, ...a, ...b]) expect(system, moment).not.toContain(moment)
    // 사락은 받지 않는다.
    expect(buildMessages({ theme: 'natal', preview: true, charts: [adult], persona: 'sarak' })[1].content).not.toContain('[자리]')
  })
})
