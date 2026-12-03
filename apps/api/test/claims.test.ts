import { calculateChart, type Chart } from '@byeolsamak/saju-engine'
import { describe, expect, it } from 'vitest'
import { renderMockReading } from '../src/llm/mock.js'
import { checkMinorReading } from '../src/reading/age.js'
import { checkClaims } from '../src/reading/claims.js'
import { buildMessages, promptContext } from '../src/reading/prompts.js'
import { readingSchema, type Reading } from '../src/reading/schema.js'
import { bodyParts, collectText } from '../src/reading/text.js'
import { THEME_IDS, hasMonths, outputTokenLimit, type ThemeId } from '../src/reading/themes.js'
import { checkTone } from '../src/reading/tone.js'

// 지어낸 입력이다. 실제 사람의 생일이 아니다.
const person = {
  nickname: '모래',
  gender: 'female',
  calendar: 'solar',
  date: '1995-03-15',
  time: '14:30',
  birthplace: { name: '서울', longitude: 126.978 },
} as const

/** 연주 乙亥(을해) 월주 己卯(기묘) 일주 乙巳(을사) 시주 癸未(계미), 목 3 화 1 토 2 금 0 수 2. */
const chart = calculateChart(person)
/** 연주 庚午(경오) 월주 辛巳(신사) 일주 庚辰(경진) 시주 癸未(계미), 목 0 화 2 토 2 금 3 수 1. */
const partner = calculateChart({ ...person, nickname: '별', gender: 'male', date: '1990-05-15' })
const noHour = calculateChart({ ...person, time: null })
/** 입춘 당일, 시간 모름. 전이면 癸卯(계묘)·乙丑(을축), 후이면 甲辰(갑진)·丙寅(병인). */
const uncertain = calculateChart({ ...person, date: '2024-02-04', time: null })
const child = calculateChart({ ...person, date: '2024-06-15', time: '10:00' })

function mockReading(theme: ThemeId | 'compatibility', preview: boolean, charts: Chart[]): Reading {
  return renderMockReading(promptContext({ theme, preview, charts }))
}

/** 첫 section 본문 끝에 문장을 붙인다. */
function withBody(reading: Reading, extra: string): Reading {
  return {
    ...reading,
    sections: reading.sections.map((section, index) => (index === 0 ? { ...section, body: `${section.body} ${extra}` } : section)),
  }
}

describe('labeled pillars', () => {
  it('rejects 시주 in either script when no chart has a birth hour, and checks it against the hour pillar otherwise', () => {
    const blank = mockReading('natal', false, [noHour])
    expect(checkClaims(blank, [noHour])).toEqual({ ok: true })
    for (const text of ['시주 癸未예요.', '시주 계미예요.', '시주는 계미예요.']) {
      expect(checkClaims(withBody(blank, text), [noHour]), text).toEqual({ ok: false, reason: '시간을 모르는 차트에 시주를 썼습니다.' })
    }

    const known = mockReading('natal', false, [chart])
    expect(checkClaims(withBody(known, '시주 癸未예요.'), [chart]).ok).toBe(true)
    expect(checkClaims(withBody(known, '시주는 계미예요.'), [chart]).ok).toBe(true)
    // 일주의 간지를 시주라고 부르면 틀리다.
    expect(checkClaims(withBody(known, '시주 乙巳예요.'), [chart])).toEqual({ ok: false, reason: '시주 乙巳가 계산 결과와 다릅니다.', logReason: '시주 간지가 계산 결과와 다릅니다.' })
    expect(checkClaims(withBody(known, '시주는 을사예요.'), [chart])).toEqual({ ok: false, reason: '시주 을사가 계산 결과와 다릅니다.', logReason: '시주 간지가 계산 결과와 다릅니다.' })

    // 궁합에서 한 사람만 시간을 알면 그 사람의 시주는 쓸 수 있다.
    const pair = mockReading('compatibility', false, [noHour, partner])
    expect(checkClaims(withBody(pair, '둘째 손님의 시주는 계미예요.'), [noHour, partner]).ok).toBe(true)
    // 시간을 모르는 손님을 짚어 시주를 말하면 틀리다.
    expect(checkClaims(withBody(pair, '첫째 손님의 시주는 계미예요.'), [noHour, partner])).toEqual({ ok: false, reason: '첫째 손님의 시간을 모르는데 시주를 썼습니다.' })
  })

  it('accepts either side of a 절입 boundary in Hangul too, and nothing else', () => {
    const reading = mockReading('natal', false, [uncertain])
    expect(checkClaims(withBody(reading, '입춘 뒤라면 연주는 갑진, 월주는 병인일 수 있어요.'), [uncertain]).ok).toBe(true)
    expect(checkClaims(withBody(reading, '입춘 전이라면 연주는 계묘, 월주는 을축일 수 있어요.'), [uncertain]).ok).toBe(true)
    expect(checkClaims(withBody(reading, '연주는 을사일 수 있어요.'), [uncertain])).toEqual({ ok: false, reason: '연주 을사가 계산 결과와 다릅니다.', logReason: '연주 간지가 계산 결과와 다릅니다.' })
    // 경계가 걸린 것은 연주와 월주뿐이다. 일주는 하나다.
    expect(checkClaims(withBody(reading, '일주는 갑진일 수 있어요.'), [uncertain]).ok).toBe(false)
    // 경계가 없는 차트에서는 한글로 적어도 다른 간지를 연주라고 부를 수 없다.
    expect(checkClaims(withBody(mockReading('natal', false, [chart]), '연주는 갑진이에요.'), [chart]).ok).toBe(false)
  })

  it('reads the particle after the label and skips a ganji that belongs to the next label', () => {
    const reading = mockReading('natal', false, [chart])
    for (const text of ['일주가 을사예요.', '일주인 을사가 중심이에요.', '일주의 을사를 봐요.', '일주은 을사예요.', '일주을사예요.']) {
      expect(checkClaims(withBody(reading, text), [chart]), text).toEqual({ ok: true })
    }
    for (const text of ['일주가 기묘예요.', '일주인 기묘가 중심이에요.', '일주의 기묘를 봐요.', '일주기묘예요.']) {
      expect(checkClaims(withBody(reading, text), [chart]).ok, text).toBe(false)
    }
    // 뒤에 대운·세운이 오면 그 간지는 원국 라벨의 것이 아니다.
    expect(checkClaims(withBody(reading, '을사 일주 임오 대운이 지나가요.'), [chart]).ok).toBe(true)
    expect(checkClaims(withBody(reading, '을사 일주 정미 세운이 지나가요.'), [chart]).ok).toBe(true)
    // 한자와 한글을 같이 적은 꼴은 양쪽 다 본다.
    expect(checkClaims(withBody(reading, '일주 乙巳(을사)와 월주 기묘(己卯)예요.'), [chart]).ok).toBe(true)
  })
})

describe('element counts', () => {
  it('reads the five counts through any separator and a single count with a particle', () => {
    const reading = mockReading('natal', false, [chart])
    for (const text of [
      '목 3개 화 1개 토 2개 금 0개 수 2개예요.',
      '목 3·화 1·토 2·금 0·수 2예요.',
      '목 3 / 화 1 / 토 2 / 금 0 / 수 2예요.',
      '목3, 화1, 토2, 금0, 수2예요.',
      '금은 0개라 비어 있어요.',
      '토 기운도 2개 있어요.',
      '수가 2개예요.',
    ]) {
      expect(checkClaims(withBody(reading, text), [chart]), text).toEqual({ ok: true })
    }
    expect(checkClaims(withBody(reading, '목 3·화 1·토 2·금 1·수 2예요.'), [chart])).toEqual({ ok: false, reason: '오행 개수가 계산 결과와 다릅니다.' })
    expect(checkClaims(withBody(reading, '목3, 화1, 토2, 금0, 수3이에요.'), [chart]).ok).toBe(false)
    expect(checkClaims(withBody(reading, '금은 1개 있어요.'), [chart])).toEqual({ ok: false, reason: '오행 금 1개가 계산 결과와 다릅니다.' })
    expect(checkClaims(withBody(reading, '토 기운도 5개 있어요.'), [chart]).ok).toBe(false)
    // 시간을 모르면 여섯 글자만 센다.
    const blank = mockReading('natal', false, [noHour])
    expect(checkClaims(withBody(blank, '목 3개, 화 1개, 토 1개, 금 0개, 수 1개예요.'), [noHour]).ok).toBe(true)
    expect(checkClaims(withBody(blank, '목 3개, 화 1개, 토 2개, 금 0개, 수 2개예요.'), [noHour]).ok).toBe(false)
  })

  it('checks a compatibility reading against each guest, never against a mix of the two', () => {
    const charts = [chart, partner]
    const reading = mockReading('compatibility', false, charts)
    expect(checkClaims(reading, charts)).toEqual({ ok: true })
    // 어느 한 사람의 기둥이면 된다.
    expect(checkClaims(withBody(reading, '첫째 손님은 일주 乙巳, 둘째 손님은 일주 庚辰이에요.'), charts).ok).toBe(true)
    expect(checkClaims(withBody(reading, '첫째 손님은 일주 을사, 둘째 손님은 일주 경진이에요.'), charts).ok).toBe(true)
    // 손님을 짚어 말했으면 그 손님의 기둥이어야 한다. 상대의 기둥을 가져다 붙이면 틀리다.
    expect(checkClaims(withBody(reading, '첫째 손님의 일주는 乙巳, 둘째 손님의 일주는 庚辰이에요.'), charts).ok).toBe(true)
    expect(checkClaims(withBody(reading, '첫째 손님의 일주는 庚辰이에요.'), charts)).toEqual({
      ok: false,
      reason: '첫째 손님의 일주 庚辰가 계산 결과와 다릅니다.',
      logReason: '첫째 손님의 일주 간지가 계산 결과와 다릅니다.',
    })
    expect(checkClaims(withBody(reading, '둘째 손님 일주 을사예요.'), charts).ok).toBe(false)
    // 손님이 라벨에 바로 붙지 않으면 누구의 것인지 가르지 않는다. 맞는 문장을 거절하지 않는 쪽이다.
    expect(checkClaims(withBody(reading, '첫째 손님은 일주 庚辰인 둘째 손님과 결이 달라요.'), charts).ok).toBe(true)
    expect(checkClaims(withBody(reading, '첫째 손님과 둘째 손님의 일주는 乙巳와 庚辰이에요.'), charts).ok).toBe(true)
    expect(checkClaims(withBody(reading, '둘째 손님, 첫째 손님의 일주는 각각 庚辰과 乙巳예요.'), charts).ok).toBe(true)
    // 둘째 손님의 연주를 일주라고 부르면 누구의 것도 아니다.
    expect(checkClaims(withBody(reading, '일주 庚午예요.'), charts).ok).toBe(false)
    expect(checkClaims(withBody(reading, '일주는 경오예요.'), charts).ok).toBe(false)
    // 오행 다섯은 한 사람의 것과 통째로 같아야 한다.
    expect(checkClaims(withBody(reading, '목 0개, 화 2개, 토 2개, 금 3개, 수 1개예요.'), charts).ok).toBe(true)
    expect(checkClaims(withBody(reading, '목 3개, 화 2개, 토 2개, 금 3개, 수 1개예요.'), charts)).toEqual({ ok: false, reason: '오행 개수가 계산 결과와 다릅니다.' })
    expect(checkClaims(withBody(reading, '첫째 손님은 금이 0개, 둘째 손님은 금이 3개예요.'), charts).ok).toBe(true)
    expect(checkClaims(withBody(reading, '금이 5개예요.'), charts).ok).toBe(false)
  })
})

describe('the text the validators read', () => {
  const reading = mockReading('new-year-2027', false, [chart])
  /** 손님이 읽는 칸마다 같은 문장을 하나씩 넣어 본다. */
  const everywhere = (base: Reading, text: string): Array<[string, Reading]> => [
    ['intro', { ...base, intro: text }],
    ['summary', { ...base, summary: text }],
    ['outro', { ...base, outro: text }],
    ['section title', { ...base, sections: base.sections.map((section, index) => (index === 0 ? { ...section, title: text } : section)) }],
    ['section body', { ...base, sections: base.sections.map((section, index) => (index === 1 ? { ...section, body: text } : section)) }],
    ['score label', { ...base, scores: base.scores.map((score, index) => (index === 0 ? { ...score, label: text } : score)) }],
    ['score note', { ...base, scores: base.scores.map((score, index) => (index === 0 ? { ...score, note: text } : score)) }],
    ['month keyword', { ...base, months: base.months?.map((month, index) => (index === 0 ? { ...month, keyword: text } : month)) }],
    ['month body', { ...base, months: base.months?.map((month, index) => (index === 11 ? { ...month, body: text } : month)) }],
    ['lucky color', { ...base, lucky: { ...base.lucky, color: text } }],
    ['lucky direction', { ...base, lucky: { ...base.lucky, direction: text } }],
    ['lucky item', { ...base, lucky: { ...base.lucky, item: text } }],
  ]

  it('splits the body from 여울이’s lines, lucky and factLine, and gathers all of it for the fact checks', () => {
    const marked: Reading = {
      ...reading,
      intro: '여는말',
      outro: '닫는말',
      summary: '요약말',
      lucky: { ...reading.lucky, color: '색말', direction: '방향말', item: '물건말' },
      scores: [{ key: 'total', label: '점수이름', score: 70 }, { key: 'work', label: '둘째점수', score: 60, note: '점수설명' }],
    }
    const body = bodyParts(marked)
    expect(body[0]).toBe('요약말')
    for (const section of marked.sections) expect(body).toEqual(expect.arrayContaining([section.title, section.body]))
    for (const month of marked.months ?? []) expect(body).toEqual(expect.arrayContaining([month.keyword, month.body]))
    expect(body).toEqual(expect.arrayContaining(['점수이름', '둘째점수', '점수설명']))
    for (const outside of ['여는말', '닫는말', '색말', '방향말', '물건말', marked.factLine]) expect(body).not.toContain(outside)
    // note가 없는 점수는 빈 칸이다. 'undefined'라는 글자가 끼지 않는다.
    expect(body).not.toContain(undefined)

    const all = collectText(marked)
    for (const part of [...body, '여는말', '닫는말', '색말', '방향말', '물건말', marked.factLine]) expect(all).toContain(part)
    expect(all).not.toContain('undefined')
    // 달 표가 없는 풀이도 그대로 모은다.
    const plain = mockReading('natal', false, [chart])
    expect(plain.months).toBeUndefined()
    expect(collectText(plain)).toContain(plain.factLine)
    // summary, 칸마다 제목·근거 줄·본문, 점수마다 이름·설명, 행운의 설명. 없는 칸은 빈 글자다.
    expect(bodyParts(plain)).toHaveLength(1 + plain.sections.length * 3 + plain.scores.length * 2 + 1)
  })

  it('finds a false pillar or count in every field a guest reads', () => {
    expect(checkClaims(reading, [chart])).toEqual({ ok: true })
    for (const text of ['월주는 갑자예요.', '월주 乙亥예요.', '화가 9개예요.', '甲子의 기운이에요.']) {
      for (const [where, changed] of everywhere(reading, text)) {
        expect(checkClaims(changed, [chart]).ok, `${text} in ${where}`).toBe(false)
      }
    }
    // factLine은 서버 문자열과 한 글자라도 다르면 틀리다.
    const drifted = checkClaims({ ...reading, factLine: reading.factLine.replace('목 3', '목 4') }, [chart])
    expect(drifted.ok ? '' : drifted.reason).toContain(`이 문자열을 그대로 넣는다: ${reading.factLine}`)
  })

  it('finds a word for adults in every field of a child’s reading, and leaves an adult’s reading alone', () => {
    const young = mockReading('love-2027', false, [child])
    expect(checkMinorReading(young, [child])).toEqual({ ok: true })
    for (const [where, changed] of everywhere(young, '고백하기 좋은 날')) {
      const result = checkMinorReading(changed, [child])
      expect(result.ok, where).toBe(false)
      expect(result.ok ? '' : result.reason).toContain("'고백'")
      // 어른의 풀이에서는 같은 문장이 걸리지 않는다.
      expect(checkMinorReading(changed, [chart]), where).toEqual({ ok: true })
    }
    // 궁합에서는 한 사람만 어려도 건다.
    expect(checkMinorReading({ ...young, summary: '투자 이야기예요.' }, [chart, child]).ok).toBe(false)
  })

  it('counts 합니다체 in the body only, and looks for frightening words in 여울이’s lines and the lucky item too', () => {
    const formal = '기반을 다집니다. 속도를 늦춥니다. 숨을 고릅니다.'
    const counted = new Set(['summary', 'section title', 'section body', 'score label', 'score note', 'month keyword', 'month body'])
    for (const [where, changed] of everywhere(reading, formal)) {
      expect(checkTone(changed, [chart]).ok, where).toBe(!counted.has(where))
    }
    // 세 칸에 하나씩 흩어져 있어도 합쳐서 센다.
    const scattered: Reading = {
      ...reading,
      summary: '기반을 다지는 해입니다.',
      scores: reading.scores.map((score, index) => (index === 0 ? { ...score, note: '속도를 늦춥니다.' } : score)),
      months: reading.months?.map((month, index) => (index === 5 ? { ...month, body: '숨을 고릅니다.' } : month)),
    }
    const result = checkTone(scattered, [chart])
    expect(result.ok ? '' : result.reason).toContain("'~니다'로 끝나는 문장이 3개")

    const fearSeen = new Set(['intro', 'summary', 'outro', 'section title', 'section body', 'score label', 'score note', 'month keyword', 'month body', 'lucky item'])
    for (const [where, changed] of everywhere(reading, '반드시 챙겨요')) {
      expect(checkTone(changed, [chart]).ok, where).toBe(!fearSeen.has(where))
    }
  })
})

describe('themes with a month table', () => {
  it('answers from one place for the schema, the prompt, the token cap and the mock', () => {
    expect(THEME_IDS.filter((theme) => hasMonths(theme))).toEqual(['new-year-2027', 'money-work-2027', 'love-2027'])
    expect(hasMonths('compatibility')).toBe(false)

    const pair = [chart, partner]
    for (const theme of [...THEME_IDS, 'compatibility'] as const) {
      const charts = theme === 'compatibility' ? pair : [chart]
      const full = mockReading(theme, false, charts)
      const preview = mockReading(theme, true, charts)
      const user = buildMessages({ theme, preview: false, charts })[1].content
      // 달 표가 있는 주제만 열두 달을 받고, 월운 사실을 프롬프트에 싣고, 출력 상한이 크다.
      expect(full.months?.length, theme).toBe(hasMonths(theme) ? 12 : undefined)
      expect(user.includes('2027 월운('), theme).toBe(hasMonths(theme))
      expect(user.includes('months는 넣지 않는다'), theme).toBe(!hasMonths(theme))
      expect(outputTokenLimit(theme, false), theme).toBe(hasMonths(theme) ? 8192 : 6144)
      expect(readingSchema(theme, false).safeParse(full).success, theme).toBe(true)
      // 미리보기에는 어느 주제든 달 표가 없다.
      expect(preview.months, theme).toBeUndefined()
      expect(outputTokenLimit(theme, true), theme).toBe(4096)
      expect(readingSchema(theme, true).safeParse(preview).success, theme).toBe(true)
      expect(buildMessages({ theme, preview: true, charts })[1].content, theme).not.toContain('2027 월운(')
    }
  })

  it('gives compatibility the shape of a theme without months', () => {
    const pair = [chart, partner]
    const reading = mockReading('compatibility', false, pair)
    const months = mockReading('new-year-2027', false, [chart]).months
    expect(months).toHaveLength(12)
    for (const theme of ['compatibility', 'natal', 'christmas-love'] as const) {
      expect(readingSchema(theme, false).safeParse(reading).success, theme).toBe(true)
      // 열두 달 표를 달고 오면 틀린 모양이다.
      expect(readingSchema(theme, false).safeParse({ ...reading, months }).success, theme).toBe(false)
    }
    // 달 표가 있는 주제는 달이 없는 풀이를 받지 않는다.
    expect(readingSchema('new-year-2027', false).safeParse(reading).success).toBe(false)
    // 본편은 section이 둘 이상, 미리보기는 둘 이하다.
    expect(readingSchema('compatibility', false).safeParse({ ...reading, sections: reading.sections.slice(0, 1) }).success).toBe(false)
    expect(readingSchema('compatibility', true).safeParse(mockReading('compatibility', true, pair)).success).toBe(true)
  })
})

describe('ordinary sentences that only look like a claim', () => {
  const reading = mockReading('new-year-2027', false, [chart])

  it('does not read a word that starts with a ganji, or a ganji that belongs to the year, month or luck that follows', () => {
    for (const text of [
      '을사 일주가 정미년을 만나면 불이 더해져요.',
      '손님의 일주는 정미년 세운과 잘 어울려요.',
      '일주가 임인월에 힘을 얻어요.',
      '일주가 정미 세운을 만나요.',
      '일주가 丁未 해를 만나요.',
      '乙巳 일주 丁未 해에는 불이 더해져요.',
      '태어난 달의 절기로 월주가 정해져요.',
      '월주는 정해진 계절을 뜻해요.',
      '일주가 정해 주는 기본 성향은 차분함이에요.',
      '일주가 갑자기 흔들리는 해는 아니에요.',
      '연주와 일주의 기묘한 어울림이 보여요.',
      '을사 일주 기묘 월주예요.',
    ]) {
      expect(checkClaims(withBody(reading, text), [chart]), text).toEqual({ ok: true })
    }
    // 시간을 모르는 손님에게 가장 자연스러운 문장이다.
    const blank = mockReading('natal', false, [noHour])
    expect(checkClaims(withBody(blank, '태어난 시간을 몰라 시주는 정해지지 않았어요.'), [noHour])).toEqual({ ok: true })
  })

  it('does not join a title that ends in a label with the next field', () => {
    const changed = {
      ...reading,
      sections: reading.sections.map((section, index) =>
        index === 0 ? { ...section, title: '타고난 일주', body: '갑자기 바뀌는 일은 드물어요. 丁未년에는 불이 더해져요.' } : section,
      ),
    }
    expect(checkClaims(changed, [chart])).toEqual({ ok: true })
  })

  it('still reads a claim written with a particle, a colon, a gloss or a list of pillars', () => {
    for (const [text, reason] of [
      ['일주는 갑자 월주는 기묘예요.', '일주 갑자가 계산 결과와 다릅니다.'],
      ['일주는 갑자 일주예요.', '일주 갑자가 계산 결과와 다릅니다.'],
      ['일주: 갑자예요.', '일주 갑자가 계산 결과와 다릅니다.'],
      ['월주(月柱)는 갑자예요.', '월주 갑자가 계산 결과와 다릅니다.'],
      // 乙亥는 이 차트의 연주라 허용 목록은 통과한다. 월주라고 부르면 틀리다.
      ['월주는 乙亥예요.', '월주 乙亥가 계산 결과와 다릅니다.'],
      ['일주乙亥(을해)인 손님이에요.', '일주 乙亥가 계산 결과와 다릅니다.'],
      ['일주는 기묘일 수 있어요.', '일주 기묘가 계산 결과와 다릅니다.'],
    ]) {
      expect(checkClaims(withBody(reading, text), [chart]), text).toMatchObject({ ok: false, reason })
    }
    expect(checkClaims(withBody(reading, '일주: 을사, 월주(月柱)는 己卯(기묘)예요.'), [chart])).toEqual({ ok: true })
  })

  it('reads N개 as an element count only where it is one', () => {
    for (const text of [
      '금 기운은 6개월 뒤에 채워져요.',
      '화 기운이 3개월 동안 강해요.',
      '화 기운이 2개 더 들어와요.',
      '경우의 수는 9개예요.',
      '고를 수 있는 수 9개 가운데 하나를 골라요.',
    ]) {
      expect(checkClaims(withBody(reading, text), [chart]), text).toEqual({ ok: true })
    }
    expect(checkClaims(withBody(reading, '화(火)가 9개나 있어요.'), [chart])).toEqual({ ok: false, reason: '오행 화 9개가 계산 결과와 다릅니다.' })
    expect(checkClaims(withBody(reading, '오행에서 수가 9개예요.'), [chart])).toEqual({ ok: false, reason: '오행 수 9개가 계산 결과와 다릅니다.' })
    expect(checkClaims(withBody(reading, '목(木) 3개, 화(火) 1개, 토(土) 2개, 금(金) 1개, 수(水) 2개예요.'), [chart]).ok).toBe(false)
    // 궁합에서는 두 사람을 더한 수도 맞는 말이다. 화는 1개와 2개다.
    const pair = mockReading('compatibility', false, [chart, partner])
    expect(checkClaims(withBody(pair, '두 사람을 합치면 화가 3개예요.'), [chart, partner])).toEqual({ ok: true })
    expect(checkClaims(withBody(pair, '두 사람을 합치면 화가 5개예요.'), [chart, partner]).ok).toBe(false)
  })

  it('finishes at once on long runs of spaces between counts', () => {
    const gap = ' '.repeat(200)
    const started = performance.now()
    expect(checkClaims(withBody(reading, `목 1${gap}화 2${gap}토 3${gap}금 4${gap}끝`), [chart])).toEqual({ ok: true })
    expect(performance.now() - started).toBeLessThan(50)
  })
})
