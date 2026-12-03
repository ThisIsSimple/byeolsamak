import { calculateChart } from '@byeolsamak/saju-engine'
import { describe, expect, it } from 'vitest'
import { MemoryCache } from '../src/cache/memory.js'
import { MockProvider } from '../src/llm/mock.js'
import { priceRatesFromEnv } from '../src/llm/pricing.js'
import { checkPlain } from '../src/reading/plain.js'
import { buildMessages } from '../src/reading/prompts.js'
import type { ReadingPart } from '../src/reading/schema.js'
import { generateReading } from '../src/reading/service.js'
import { THEME_IDS } from '../src/reading/themes.js'

// 일주 乙巳, 월주 己卯. 2027 세운 丁未.
const chart = calculateChart({
  nickname: '모래',
  gender: 'female',
  calendar: 'solar',
  date: '1995-03-15',
  time: '14:30',
  birthplace: { name: '서울', longitude: 126.978 },
})

const withBody = (body: string, basis = '일간 을목 · 세운 정미 식신'): ReadingPart => ({
  summary: '손님은 한 번 정한 일은 끝을 보는 사람이에요.',
  sections: [{ id: 'natal', title: '타고난 결', basis, body }],
})
const reasonOf = (reading: ReadingPart) => {
  const result = checkPlain(reading, [chart])
  return result.ok ? null : result
}

describe('plain-language check for the default reading', () => {
  it('rejects hanja anywhere but the factLine', () => {
    expect(reasonOf(withBody('손님은 乙 나무 같은 사람이에요.'))?.reason).toContain('한자(乙)')
    expect(reasonOf(withBody('손님은 덩굴 같은 사람이에요.', '일간 乙木'))?.reason).toContain('한자')
    // 로그에는 글자를 적지 않는다.
    expect(reasonOf(withBody('손님은 乙 나무 같은 사람이에요.'))?.logReason).toBe('factLine이 아닌 칸에 한자가 있다.')
    // factLine은 서버가 만든 문자열이고 한자가 있다.
    expect(reasonOf({ ...withBody('손님은 덩굴 같은 사람이에요.'), factLine: '손님 사주 연주 乙亥(을해)' })).toBeNull()
  })

  it('rejects saju terms in the body and lets them stand in the basis line', () => {
    for (const [sentence, term] of [
      ['손님의 일간은 덩굴 같아요.', '일간'],
      ['일주를 보면 속이 따뜻한 사람이에요.', '일주'],
      ['월주의 힘이 커요.', '월주'],
      ['정관이 둘이라 기준이 높아요.', '정관'],
      ['식신이 있어 손재주가 좋아요.', '식신'],
      ['재성이 없어 돈 이야기가 어색해요.', '재성'],
      ['올해 세운이 손님을 도와요.', '세운'],
      ['타고난 오행에서 쇠가 많아요.', '오행'],
      ['원국에 물이 없어요.', '원국'],
    ] as const) {
      expect(reasonOf(withBody(sentence))?.reason, sentence).toContain(`본문에 사주 용어('${term}')가 있다.`)
    }
    // 근거 줄에는 용어와 그 사람의 간지를 한글로 적는다.
    expect(reasonOf(withBody('손님은 덩굴 같은 사람이에요.', '일주 을사 · 월주 기묘 정재 · 세운 정미 식신'))).toBeNull()
    // 점수의 설명, 달별 칸, 행운의 설명, 여는 말과 닫는 말도 본문이다.
    expect(reasonOf({ scores: [{ key: 'money', label: '돈', score: 70, note: '정재가 있어 꾸준해요.' }] })?.reason).toContain("'정재'")
    expect(reasonOf({ months: [{ month: 3, keyword: '배움', body: '편관의 달이라 바빠요.', score: 60 }] })?.reason).toContain("'편관'")
    expect(reasonOf({ lucky: { color: '흰색', direction: '서쪽', number: 9, item: '은반지', note: '오행을 채워요.' } })?.reason).toContain("'오행'")
    expect(reasonOf({ intro: '손님의 일주를 펼쳐 볼게요.' })?.reason).toContain("'일주'")
  })

  it('does not take everyday words for terms', () => {
    for (const sentence of [
      '일주일에 한 번은 혼자 걸어 보세요.',
      '3일간 미뤄 둔 일을 먼저 해 보세요.',
      '스스로 세운 기준이 높은 편이에요.',
      '올해 세운 계획은 절반만 남겨 보세요.',
      '남의 말에 상관없이 밀고 가는 사람이에요.',
      '되풀이되는 일은 금세 식상해져요.',
      '말수가 적은 편인 것 같지만 할 말은 해요.',
      '악기 연주처럼 손으로 하는 일이 잘 맞아요.',
      '하던 대로 가려는 관성대로 움직이기 쉬워요.',
      '인정받고 싶은 마음이 커요.',
      '십 년마다 바뀌는 큰 흐름인 대운이 올해 바뀌어요.',
    ]) {
      expect(reasonOf(withBody(sentence)), sentence).toBeNull()
    }
  })

  it('rejects a ganji in the basis line that the chart does not have', () => {
    const wrong = reasonOf(withBody('손님은 덩굴 같은 사람이에요.', '일간 을목 · 대운 갑자 정인'))
    expect(wrong?.reason).toContain('basis의 간지 갑자가 [사실]에 없다.')
    // 틀린 자리의 간지가 그 사람의 다른 기둥일 수 있어 로그에는 적지 않는다.
    expect(wrong?.logReason).toBe('basis의 간지가 [사실]에 없다.')
    // 그 사람의 대운과 2027년의 달은 적을 수 있다.
    const daeun = chart.daeun.pillars[0].ko
    const month = chart.fortune2027.months[0].pillarKo
    expect(reasonOf(withBody('손님은 덩굴 같은 사람이에요.', `대운 ${daeun} · 월운 ${month}`))).toBeNull()
    // 간지가 아닌 낱말은 보지 않는다.
    expect(reasonOf(withBody('손님은 덩굴 같은 사람이에요.', '일간 을목 · 정재 둘 · 비겁 없음'))).toBeNull()
  })

  it('gives the model its facts in Hangul, with the ten-god tally it would otherwise count itself', () => {
    for (const theme of THEME_IDS) {
      for (const preview of [false, true]) {
        const messages = buildMessages({ theme, preview, charts: [chart] })
        // [factLine]만 한자를 싣는다. 그 줄을 빼면 프롬프트에 한자가 없다.
        const user = messages[1].content.split('\n[factLine]\n')[0]
        expect(`${messages[0].content}\n${user}`, `${theme} ${preview}`).not.toMatch(/\p{Script=Han}/u)
        expect(user, `${theme} ${preview}`).toMatch(/십신 분포\(일간을 뺀 7글자\): /)
      }
    }
    const facts = buildMessages({ theme: 'natal', preview: false, charts: [chart] })[1].content
    expect(facts).toContain('일주 을사: 을(목·음) 일간 / 사(화·음) 상관')
    // 일간을 뺀 일곱 글자를 묶음별로 세어, 많은 것부터 적는다.
    const tally = facts.split('\n').find((line) => line.startsWith('십신 분포'))!
    const total = [...tally.matchAll(/(?:비겁|식상|재성|관성|인성) (\d)/g)].reduce((sum, match) => sum + Number(match[1]), 0)
    expect(total).toBe(7)
    // 시간을 모르면 다섯 글자다.
    const noHour = calculateChart({ nickname: '모래', gender: 'female', calendar: 'solar', date: '1995-03-15', time: null, birthplace: { name: '서울' } })
    expect(buildMessages({ theme: 'natal', preview: false, charts: [noHour] })[1].content).toContain('십신 분포(일간을 뺀 5글자): ')
  })

  it('passes what the mock writes, for every theme, preview and full', async () => {
    for (const theme of THEME_IDS) {
      for (const preview of [false, true]) {
        const outcome = await generateReading({ theme, preview, charts: [chart], provider: new MockProvider(), cache: new MemoryCache(), ttlSeconds: 60, rates: priceRatesFromEnv({}) })
        expect(outcome.attempts, `${theme} ${preview}`).toBe(1)
        const { factLine: _factLine, ...written } = outcome.reading
        expect(JSON.stringify(written), `${theme} ${preview}`).not.toMatch(/\p{Script=Han}/u)
        expect(outcome.reading.sections.every((section) => section.basis), `${theme} ${preview}`).toBe(true)
      }
    }
  })
})
