import { calculateFourPillars } from 'manseryeok'
import { describe, expect, it } from 'vitest'
import {
  ChartError,
  DAILY_RANGE,
  HOUR_BRANCHES,
  calculateChart,
  calculateDailyChart,
  calculateToday,
  dailyFactLine,
  factLine,
  type DailyBirthRequest,
} from '../src/index.js'

const seoul = { name: '서울', longitude: 126.978 }
const full = { nickname: '모래', gender: 'female' as const, calendar: 'lunar' as const, date: '1994-07-11', time: '14:00', birthplace: seoul }
/** 츠구미가 보내는 모양: 음력, 시진, 성별·출생지·닉네임 없음. */
const tsugumi: DailyBirthRequest = { calendar: 'lunar', isLeapMonth: false, date: '1994-07-11', time: null, hourBranch: '未' }

const hanja = (chart: { pillars: Record<'year' | 'month' | 'day', { hanja: string }> & { hour: { hanja: string } | null } }) => [
  chart.pillars.year.hanja,
  chart.pillars.month.hanja,
  chart.pillars.day.hanja,
  chart.pillars.hour?.hanja ?? null,
]

function chartError(run: () => unknown): string {
  try {
    run()
  } catch (error) {
    expect(error).toBeInstanceOf(ChartError)
    expect((error as ChartError).code).toBe('invalid_chart')
    return (error as ChartError).message
  }
  throw new Error('ChartError가 나지 않았다')
}

describe('lunar dates that do not exist', () => {
  it('keeps the pillars of real lunar dates', () => {
    // 기준: 음력 1994-07-11 14:00 서울 여성.
    expect(hanja(calculateChart(full))).toEqual(['甲戌', '壬申', '乙亥', '癸未'])
    expect(calculateChart(full).solarDate).toBe('1994-08-17')
  })

  it('accepts lunar 1994-02-29 and 1994-02-30: that month has 30 days (solar 1994-04-09 and 04-10)', () => {
    // manseryeok의 표와 ICU의 한국 음력(dangi)이 같다. 양력 1994-04-11이 음력 3월 1일이다.
    const dangi = new Intl.DateTimeFormat('en-u-ca-dangi', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric' })
    const icu = (date: string) => dangi.format(new Date(`${date}T03:00:00Z`))
    if (dangi.resolvedOptions().calendar === 'dangi') {
      expect([icu('1994-04-09'), icu('1994-04-10'), icu('1994-04-11')]).toEqual(['2/29', '2/30', '3/1'])
    }
    const day29 = calculateChart({ ...full, date: '1994-02-29' })
    const day30 = calculateChart({ ...full, date: '1994-02-30' })
    expect([day29.solarDate, day29.pillars.day.hanja]).toEqual(['1994-04-09', '乙丑'])
    expect([day30.solarDate, day30.pillars.day.hanja]).toEqual(['1994-04-10', '丙寅'])
    expect(day30.lunarDate).toBe('1994-02-30')
  })

  it('rejects a day past the end of a 29-day month, a missing leap month and month 13', () => {
    // 1994년 음력 4월은 29일까지다. 1994년에는 윤달이 없다(윤8월은 1995년). 1995년 윤8월은 29일까지다.
    for (const [date, isLeapMonth] of [
      ['1994-04-30', false],
      ['1994-07-11', true],
      ['1994-02-30', true],
      ['1995-08-30', true],
      ['1994-13-01', false],
      ['1994-02-00', false],
      ['1994-02-31', false],
    ] as const) {
      const run = () => calculateChart({ ...full, date, isLeapMonth })
      expect(chartError(run), `${date} ${isLeapMonth}`).toBeTruthy()
      expect(chartError(() => calculateDailyChart({ ...tsugumi, date, isLeapMonth })), `${date} ${isLeapMonth}`).toBeTruthy()
    }
    // 있는 윤달은 그대로 받는다.
    expect(calculateChart({ ...full, date: '1995-08-29', isLeapMonth: true }).solarDate).toBe('1995-10-23')
  })

  it('round-trips every lunar date it accepts', () => {
    for (const date of ['1994-01-30', '1994-03-30', '1994-07-30', '1994-12-30', '2000-01-01']) {
      const chart = calculateChart({ ...full, date })
      expect(chart.lunarDate, date).toBe(date)
    }
  })
})

describe('daily chart', () => {
  it('works without gender, birthplace and nickname, and carries no 대운 or 2027 fields', () => {
    const chart = calculateDailyChart(tsugumi)
    expect(hanja(chart)).toEqual(['甲戌', '壬申', '乙亥', '癸未'])
    expect(Object.keys(chart).sort()).toEqual(
      ['assumptions', 'boundary', 'caveats', 'clock', 'elements', 'engine', 'input', 'lunarDate', 'meanSolar', 'options', 'pillars', 'solarDate', 'timeKnown', 'uncertain', 'voidBranches'].sort(),
    )
    expect(JSON.stringify(chart)).not.toMatch(/daeun|fortune2027|tenGods2027|대운|nickname|gender/)
    expect(chart.input).toEqual({ calendar: 'lunar', isLeapMonth: false, date: '1994-07-11', time: null, hourBranch: '未', birthplace: null })
    expect(chart.options.trueSolarTime).toBe(false)
    expect(chart.timeKnown).toBe(true)
    expect(dailyFactLine(chart)).toBe('사주 연주 甲戌(갑술) 월주 壬申(임신) 일주 乙亥(을해) 시주 癸未(계미) | 오행 목 2 화 0 토 2 금 1 수 3')
  })

  it('has the same pillars, elements and caveats as calculateChart when everything is given', () => {
    const chart = calculateChart(full)
    const daily = calculateDailyChart(full)
    for (const key of ['pillars', 'elements', 'voidBranches', 'clock', 'solarDate', 'lunarDate', 'caveats', 'assumptions', 'options', 'boundary'] as const) {
      expect(daily[key], key).toEqual(chart[key])
    }
    expect(daily).toMatchObject({ nickname: '모래', gender: 'female', timeKnown: true })
    expect(daily.input).toEqual({ ...chart.input, hourBranch: null })
    // 닉네임이 있으면 기존 factLine에서 세운만 뺀 줄이다.
    expect(dailyFactLine(daily)).toBe(factLine(chart, false))
    expect(dailyFactLine(daily).startsWith('모래 사주 연주 ')).toBe(true)
  })

  it('reads hourBranch 子 on the entered day, where time 00:00 moves to the day before', () => {
    const solar = { calendar: 'solar' as const, date: '1994-08-17' }
    // 기존 time 경로: 서울 00:00은 진태양시로 전날 23시대라 일주가 전날 甲戌이다.
    const byClock = calculateChart({ ...full, ...solar, time: '00:00' })
    expect(byClock.pillars.day.hanja).toBe('甲戌')
    expect(byClock.clock.dayShift).toBe(-1)
    // 시진 子: 일주는 입력한 날 乙亥 그대로, 시주는 乙일의 子시 丙子.
    for (const person of [{ ...solar, time: null }, { calendar: 'lunar' as const, date: '1994-07-11', time: null }]) {
      const chart = calculateDailyChart({ ...person, hourBranch: '子' })
      expect(hanja(chart)).toEqual(['甲戌', '壬申', '乙亥', '丙子'])
      expect(chart.clock.dayShift).toBe(0)
      expect(chart.solarDate).toBe('1994-08-17')
    }
    // 출생지와 옵션이 와도 시진 경로는 진태양시와 야자시 관법을 쓰지 않는다. time도 보지 않는다.
    const withPlace = calculateDailyChart({ ...solar, time: '00:00', hourBranch: '子', birthplace: seoul }, { dayBoundary: 'jasi' })
    expect(hanja(withPlace)).toEqual(['甲戌', '壬申', '乙亥', '丙子'])
    expect(withPlace.options).toMatchObject({ trueSolarTime: false, dayBoundary: 'midnight' })
    expect(withPlace.input.time).toBeNull()
  })

  it('writes the hourBranch premise into caveats and assumptions in Korean', () => {
    const chart = calculateDailyChart(tsugumi)
    expect(chart.caveats).toHaveLength(1)
    expect(chart.caveats[0]).toContain('시진(未시)')
    expect(chart.caveats[0]).toMatch(/오서둔/)
    expect(chart.caveats[0]).toMatch(/진태양시 보정을 하지 않고/)
    expect(chart.caveats[0]).toMatch(/子시에도 일주를 전날이나 다음 날로 옮기지 않는다/)
    expect(chart.assumptions).toContain(chart.caveats[0])
    expect(chart.assumptions).toContain('진태양시를 끄고 동경 135도 평균시로 본다.')
  })

  it('treats no time and no hourBranch as an unknown birth time', () => {
    const chart = calculateDailyChart({ calendar: 'lunar', date: '1994-07-11', time: null })
    expect(hanja(chart)).toEqual(['甲戌', '壬申', '乙亥', null])
    expect(chart.timeKnown).toBe(false)
    expect(chart.caveats).toEqual([
      '태어난 시간을 몰라 12:00으로 연·월·일주를 잡고 시주는 비웠다.',
      '출생지를 받지 않아 진태양시 보정을 하지 않았다.',
    ])
    expect(dailyFactLine(chart)).toContain('시주 없음 |')
  })

  it('without a birthplace, reads the clock time with no true-solar-time shift', () => {
    const chart = calculateDailyChart({ calendar: 'solar', date: '1994-08-17', time: '00:00' })
    expect(hanja(chart)).toEqual(['甲戌', '壬申', '乙亥', '丙子'])
    expect(chart.options.trueSolarTime).toBe(false)
    // 출생지가 있으면 기존 경로와 같이 진태양시를 쓴다.
    expect(calculateDailyChart({ calendar: 'solar', date: '1994-08-17', time: '00:00', birthplace: seoul }).pillars.day.hanja).toBe('甲戌')
  })

  it('builds the hour pillar by 五鼠遁 exactly as manseryeok does from a clock time (10 stems × 12 branches)', () => {
    let compared = 0
    // 2001-01-01부터 열흘: 일간 열 개가 한 번씩 나온다. 서머타임이 없는 해다.
    for (let day = 1; day <= 10; day++) {
      const date = `2001-01-${String(day).padStart(2, '0')}`
      HOUR_BRANCHES.forEach((hourBranch, index) => {
        const chart = calculateDailyChart({ calendar: 'solar', date, time: null, hourBranch })
        // 시진의 가운데 시각(子는 00:00, 丑은 02:00 …)을 동경 135도 평균시로 넣은 manseryeok의 시주.
        const raw = calculateFourPillars({
          year: 2001,
          month: 1,
          day,
          hour: index * 2,
          minute: 0,
          trueSolarTime: { longitude: 135, applyEquationOfTime: false, applyHistoricalDst: true },
        })
        expect(chart.pillars.day.hanja, date).toBe(raw.dayHanja)
        expect(chart.pillars.hour, `${date} ${hourBranch}`).toMatchObject({
          hanja: raw.hourHanja,
          ko: raw.hourString,
          stem: { element: raw.hourElement.stem, yinYang: raw.hourYinYang.stem },
          branch: { hanja: hourBranch, element: raw.hourElement.branch, yinYang: raw.hourYinYang.branch },
          tenGod: raw.tenGods.hour,
        })
        compared += 1
      })
    }
    expect(compared).toBe(120)
  })

  it('names only the year and month as uncertain on a 절 day', () => {
    // 2024-02-04는 입춘 날이다. 시진만 받으면 연·월주는 12:00 기준이고 대운 이야기는 없다.
    const chart = calculateDailyChart({ calendar: 'solar', date: '2024-02-04', time: null, hourBranch: '午' })
    expect(chart.uncertain).toEqual(['year', 'month'])
    expect(chart.boundary?.term).toBe('입춘')
    expect(chart.caveats.join(' ')).toMatch(/시진만 받아 12:00으로 잡았다/)
    expect(chart.caveats.join(' ')).not.toMatch(/대운/)
    // 기존 경로의 문장은 그대로다.
    const natal = calculateChart({ ...full, calendar: 'solar', date: '2024-02-04', time: null })
    expect(natal.uncertain).toEqual(['year', 'month', 'daeun'])
    expect(natal.caveats.join(' ')).toMatch(/시간을 몰라 12:00으로 잡았다.*대운도 달라진다\./)
  })
})

describe('today', () => {
  it('gives the day pillar of the date and the element of its stem', () => {
    // 양력 1994-08-17의 일진은 乙亥(위 원국의 일주와 같은 날).
    expect(calculateToday('1994-08-17')).toEqual({
      pillar: { hanja: '乙亥', ko: '을해', stem: { hanja: '乙', ko: '을', element: '목' }, branch: { hanja: '亥', ko: '해', element: '수' } },
      element: '목',
    })
    const today = calculateToday('2026-12-01')
    expect(today.pillar.hanja).toBe('己酉')
    expect(today.element).toBe('토')
    expect(today.element).toBe(today.pillar.stem.element)
  })

  it('agrees with the day pillar of a chart born that day, and steps one 간지 a day', () => {
    const base = { nickname: 't', gender: 'female' as const, calendar: 'solar' as const, time: '12:00', birthplace: seoul }
    for (const date of ['1908-04-01', '1961-08-10', '1988-05-08', '2000-02-29', '2026-12-01', '2027-12-31']) {
      expect(calculateToday(date).pillar.hanja, date).toBe(calculateChart({ ...base, date }, { trueSolarTime: false }).pillars.day.hanja)
    }
    const cycle = new Set<string>()
    for (let offset = 0; offset < 60; offset++) {
      cycle.add(calculateToday(new Date(Date.UTC(2026, 11, 1 + offset)).toISOString().slice(0, 10)).pillar.hanja)
    }
    expect(cycle.size).toBe(60)
    expect(calculateToday('2027-01-30').pillar.hanja).toBe(calculateToday('2026-12-01').pillar.hanja)
  })

  it('rejects dates that do not exist, bad formats and dates out of range', () => {
    for (const on of ['2026-02-30', '2026-13-01', '2026-00-10', '2026-12-1', '20261201', '', '1908-03-31', '2101-01-01', '1800-01-01']) {
      expect(chartError(() => calculateToday(on)), on).toBeTruthy()
    }
    expect(calculateToday(DAILY_RANGE.from).pillar.hanja).toHaveLength(2)
    expect(calculateToday(DAILY_RANGE.to).pillar.hanja).toHaveLength(2)
    expect(calculateToday('2028-02-29').pillar.hanja).toHaveLength(2)
  })
})
