import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { getSolarTerm, SOLAR_TERM_NAMES } from 'manseryeok'
import { describe, expect, it } from 'vitest'
import { ChartError, calculateChart, elementTotal, type Chart } from '../src/index.js'

const read = (name: string) => JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8'))

const kasi = read('kasi-golden.json') as {
  terms: Record<string, Array<[string, string]>>
  lunarToSolar: Record<string, { input: string; solar: string; iljin: string }>
  solarToLunar: Record<string, { lunar: string; iljin: string }>
}
const verify = read('saju-verify-tst.json') as {
  cases: Array<{ id: string; input: { calendar: 'solar' | 'lunar'; isLeapMonth: boolean; gender: 'M' | 'F'; date: string; time: string | null; place: { name: string; lon: number } } }>
}

const base = { nickname: 't', gender: 'female' as const, calendar: 'solar' as const, time: '12:00', birthplace: { name: '서울', longitude: 126.978 } }
const kst = (date: Date) => new Date(date.getTime() + 9 * 3_600_000).toISOString().slice(0, 16).replace('T', ' ')

describe('KASI golden', () => {
  it('has 절입 times within a minute of the KASI almanac for 2021 and 2023–2026 (120 terms)', () => {
    let compared = 0
    const late: string[] = []
    for (const [year, terms] of Object.entries(kasi.terms)) {
      for (const [name, expected] of terms) {
        const index = (SOLAR_TERM_NAMES as readonly string[]).indexOf(name)
        expect(index, name).toBeGreaterThanOrEqual(0)
        const got = getSolarTerm(Number(year), index).date.getTime()
        const diff = (got - (Date.parse(`${expected.replace(' ', 'T')}:00Z`) - 9 * 3_600_000)) / 60_000
        // KASI 달력자료는 초를 버린다. 0 또는 +1분만 정상이다.
        expect(diff === 0 || diff === 1, `${year} ${name} ${expected} diff ${diff}`).toBe(true)
        if (diff !== 0) late.push(`${year} ${name}`)
        compared += 1
      }
    }
    expect(compared).toBe(120)
    expect(late).toEqual(['2024 소설'])
  })

  it('converts solar dates to the KASI lunar date and day pillar (43 dates)', () => {
    for (const [date, expected] of Object.entries(kasi.solarToLunar)) {
      const chart = calculateChart({ ...base, date }, { trueSolarTime: false })
      expect(chart.pillars.day.hanja, date).toBe(expected.iljin)
      expect(chart.lunarDate, date).toBe(expected.lunar.replace('(윤)', ' 윤달'))
    }
  })

  it('converts lunar input, leap months included, to the KASI solar date', () => {
    for (const [id, expected] of Object.entries(kasi.lunarToSolar)) {
      const leap = expected.input.endsWith('(윤)')
      const chart = calculateChart(
        { ...base, calendar: 'lunar', isLeapMonth: leap, date: expected.input.replace('(윤)', '') },
        { trueSolarTime: false },
      )
      expect(chart.solarDate, id).toBe(expected.solar)
      expect(chart.pillars.day.hanja, id).toBe(expected.iljin)
      expect(chart.input.isLeapMonth, id).toBe(leap)
    }
  })
})

describe('lunar leap months', () => {
  const lunar = (date: string, isLeapMonth: boolean) => calculateChart({ ...base, calendar: 'lunar', isLeapMonth, date })

  it('places 윤4월 2020, 윤2월 2023 and 윤6월 2025 after the plain month', () => {
    expect(lunar('2020-04-01', false).solarDate).toBe('2020-04-23')
    expect(lunar('2020-04-01', true).solarDate).toBe('2020-05-23')
    expect(lunar('2020-04-01', true).lunarDate).toBe('2020-04-01 윤달')
    expect(lunar('2023-02-01', false).solarDate).toBe('2023-02-20')
    expect(lunar('2023-02-01', true).solarDate).toBe('2023-03-22')
    expect(lunar('2025-06-01', false).solarDate).toBe('2025-06-25')
    expect(lunar('2025-06-01', true).solarDate).toBe('2025-07-25')
    // 한국 윤5월(중국력은 윤6월).
    expect(lunar('2017-05-01', true).solarDate).toBe('2017-06-24')
  })

  it('rejects a leap flag on a month that is not the leap month of that year', () => {
    for (const date of ['2020-05-15', '2020-03-15', '2021-04-15', '2023-03-01', '2025-07-01', '2017-06-01', '2024-01-01']) {
      expect(() => lunar(date, true), date).toThrow(ChartError)
    }
    expect(() => lunar('2021-04-15', true)).toThrow('2021년에는 윤4월이 존재하지 않습니다.')
    // 같은 날짜를 평달로 넣으면 된다. 조용히 평달로 바꿔 주지는 않는다.
    expect(lunar('2021-04-15', false).solarDate).toBe('2021-05-26')
  })

  it('rejects day 30 in a 29-day lunar month, plain or leap', () => {
    // 2024년 음력 1월은 29일, 2월은 30일. 2025년 윤6월은 29일, 평6월은 30일.
    expect(() => lunar('2024-01-30', false)).toThrow(ChartError)
    expect(lunar('2024-01-29', false).solarDate).toBe('2024-03-09')
    expect(lunar('2024-02-30', false).solarDate).toBe('2024-04-08')
    expect(() => lunar('2025-06-30', true)).toThrow(ChartError)
    expect(lunar('2025-06-30', false).solarDate).toBe('2025-07-24')
    expect(() => lunar('2020-04-30', true)).toThrow(ChartError)
    expect(() => lunar('2024-01-31', false)).toThrow(ChartError)
    expect(() => lunar('2024-13-01', false)).toThrow(ChartError)
    expect(() => lunar('2024-00-10', false)).toThrow(ChartError)
  })
})

describe('2027', () => {
  // 절입 시각은 manseryeok 표의 값이다. 독립 계산(astronomy-engine 태양 황경 탐색)과 15개 모두 1분 안에서 같았다.
  // KASI 골든셋에는 2027년이 없다(수집 연도 2021, 2023–2026).
  const fortune = calculateChart({ ...base, date: '1990-01-01' }).fortune2027

  it('is 丁未 from 입춘 2027-02-04 10:46 KST, with twelve 절월 from 壬寅 to 癸丑', () => {
    expect(fortune).toMatchObject({ year: 2027, pillarHanja: '丁未', pillarKo: '정미', lichun: '2027-02-04 10:46', lichunIso: '2027-02-04T01:46:00.000Z' })
    expect(fortune.months.map((month) => `${month.term} ${month.pillarHanja} ${month.from}`)).toEqual([
      '입춘 壬寅 2027-02-04 10:46',
      '경칩 癸卯 2027-03-06 04:40',
      '청명 甲辰 2027-04-05 09:18',
      '입하 乙巳 2027-05-06 02:25',
      '망종 丙午 2027-06-06 06:26',
      '소서 丁未 2027-07-07 16:37',
      '입추 戊申 2027-08-08 02:27',
      '백로 己酉 2027-09-08 05:28',
      '한로 庚戌 2027-10-08 21:17',
      '입동 辛亥 2027-11-08 00:39',
      '대설 壬子 2027-12-07 17:38',
      '소한 癸丑 2028-01-06 04:55',
    ])
    expect(fortune.months.every((month) => month.yearHanja === '丁未')).toBe(true)
    expect(fortune.months.at(-1)?.until).toBe('2028-02-04 16:31')
    for (let index = 1; index < fortune.months.length; index++) {
      expect(fortune.months[index].fromIso).toBe(fortune.months[index - 1].untilIso)
    }
  })

  it('keeps 丙午 before 입춘: 庚子월 until 소한 01-05 23:10, then 辛丑월', () => {
    expect(fortune.previousJeol).toMatchObject({ yearHanja: '丙午', pillarHanja: '庚子', term: '대설', from: '2026-12-07 11:53', until: '2027-01-05 23:10' })
    expect(fortune.beforeLichun).toMatchObject({ yearHanja: '丙午', pillarHanja: '辛丑', term: '소한', from: '2027-01-05 23:10', until: '2027-02-04 10:46' })
    const brief = (month: number) =>
      fortune.calendarMonths[month - 1].segments.map((segment) => `${segment.yearHanja} ${segment.pillarHanja} ${segment.from}~${segment.until}`)
    expect(brief(1)).toEqual(['丙午 庚子 2027-01-01 00:00~2027-01-05 23:10', '丙午 辛丑 2027-01-05 23:10~2027-02-01 00:00'])
    expect(brief(2)).toEqual(['丙午 辛丑 2027-02-01 00:00~2027-02-04 10:46', '丁未 壬寅 2027-02-04 10:46~2027-03-01 00:00'])
    expect(brief(12)).toEqual(['丁未 辛亥 2027-12-01 00:00~2027-12-07 17:38', '丁未 壬子 2027-12-07 17:38~2028-01-01 00:00'])
    // 달력 달은 빈틈도 겹침도 없이 이어진다.
    const all = fortune.calendarMonths.flatMap((month) => month.segments)
    expect(all[0].fromIso).toBe('2026-12-31T15:00:00.000Z')
    expect(all.at(-1)?.untilIso).toBe('2027-12-31T15:00:00.000Z')
    for (let index = 1; index < all.length; index++) expect(all[index].fromIso).toBe(all[index - 1].untilIso)
    expect(fortune.calendarMonths.every((month) => month.segments.length === 2)).toBe(true)
  })

  it('agrees with a chart of someone born in each 2027 절월', () => {
    for (const month of fortune.months.slice(0, 11)) {
      const [date, time] = kst(new Date(Date.parse(month.fromIso) + 60 * 60_000)).split(' ')
      const chart = calculateChart({ ...base, date, time }, { trueSolarTime: false })
      expect(`${chart.pillars.year.hanja} ${chart.pillars.month.hanja}`, month.term).toBe(`丁未 ${month.pillarHanja}`)
    }
  })
})

describe('five-element counts', () => {
  const ELEMENT_OF: Record<string, string> = {
    甲: '목', 乙: '목', 丙: '화', 丁: '화', 戊: '토', 己: '토', 庚: '금', 辛: '금', 壬: '수', 癸: '수',
    寅: '목', 卯: '목', 巳: '화', 午: '화', 辰: '토', 戌: '토', 丑: '토', 未: '토', 申: '금', 酉: '금', 亥: '수', 子: '수',
  }

  function tally(chart: Chart): Record<string, number> {
    const counts: Record<string, number> = { 목: 0, 화: 0, 토: 0, 금: 0, 수: 0 }
    for (const pillar of [chart.pillars.year, chart.pillars.month, chart.pillars.day, chart.pillars.hour]) {
      if (!pillar) continue
      for (const char of pillar.hanja) counts[ELEMENT_OF[char]] += 1
    }
    return counts
  }

  it('counts the eight surface characters, or six without the hour pillar, for all 59 personas', () => {
    for (const item of verify.cases) {
      const chart = calculateChart({
        nickname: item.id,
        gender: item.input.gender === 'M' ? 'male' : 'female',
        calendar: item.input.calendar,
        isLeapMonth: item.input.isLeapMonth,
        date: item.input.date,
        time: item.input.time,
        birthplace: { name: item.input.place.name, longitude: item.input.place.lon },
      })
      expect(chart.elements, item.id).toEqual(tally(chart))
      expect(elementTotal(chart), item.id).toBe(item.input.time === null ? 6 : 8)
    }
  })

  it('counts 乙亥 己卯 乙巳 癸未 as 목 3 화 1 토 2 금 0 수 2', () => {
    const chart = calculateChart({ ...base, date: '1995-03-15', time: '14:30' })
    expect(chart.elements).toEqual({ 목: 3, 화: 1, 토: 2, 금: 0, 수: 2 })
    const unknown = calculateChart({ ...base, date: '1995-03-15', time: null })
    expect(unknown.elements).toEqual({ 목: 3, 화: 1, 토: 1, 금: 0, 수: 1 })
  })
})
