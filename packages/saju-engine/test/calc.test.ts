import { describe, expect, it } from 'vitest'
import { ChartError, SUPPORTED_RANGE, allowedHanja, calculateChart, elementTotal } from '../src/index.js'
import { loadGolden, loadPersonas, toRequest } from '../../../fixtures/load.js'

const personas = loadPersonas()
const golden = loadGolden()

describe('calculateChart', () => {
  it('matches the manseryeok true-solar-time golden subset', () => {
    for (const persona of personas) {
      const expected = golden.tst[persona.id]
      const chart = calculateChart(toRequest(persona))
      expect(pillarMap(chart), persona.id).toEqual(expected.pillars)
      expect(chart.daeun.forward, persona.id).toBe(expected.daeun.direction === 'forward')
      expect(chart.daeun.startAge, persona.id).toBe(expected.daeun.startAge)
      expect(chart.solarDate, persona.id).toBe(expected.solarDate)
      expect(chart.fortune2027.pillarHanja, persona.id).toBe('丁未')
      const total = elementTotal(chart)
      expect(total, persona.id).toBe(chart.timeKnown ? 8 : 6)
    }
  })

  it('keeps historical Korean clock when true solar time is off, and applies 야자시', () => {
    const byId = new Map(personas.map((persona) => [persona.id, persona]))
    for (const variant of golden.variants) {
      const chart = calculateChart(toRequest(byId.get(variant.id)!), {
        trueSolarTime: variant.trueSolarTime,
        dayBoundary: variant.dayBoundary,
      })
      expect(pillarMap(chart), `${variant.id} ${variant.dayBoundary}`).toEqual(variant.expect.pillars)
    }
  })

  it('moves the hour pillar of P01 from 申 to 未 under true solar time, from a lunar date', () => {
    // 음력 2000-01-26 15:26, 울산 북구(동경 129.361). 경도 -22.6분과 균시차 -12.8분으로 14:51이 되어 未시에 든다.
    const persona = personas.find((item) => item.id === 'P01')!
    const chart = calculateChart(toRequest(persona))
    expect(chart.solarDate).toBe('2000-03-01')
    expect(chart.lunarDate).toBe('2000-01-26')
    expect(chart.clock.wall).toBe('2000-03-01 15:26')
    expect(chart.clock.solarTime).toBe('2000-03-01 14:51')
    expect(pillarMap(chart)).toEqual({ year: '庚辰', month: '戊寅', day: '戊午', hour: '己未' })
    expect(chart.daeun.forward).toBe(true)
    expect(chart.daeun.startAge).toBe(1)
    expect(chart.elements).toEqual({ 목: 1, 화: 1, 토: 5, 금: 1, 수: 0 })
    // 균시차를 빼면 시주가 갈리므로 그 사실을 적는다(경도만 보정하는 만세력과 비교할 때).
    expect(chart.caveats).toEqual(['시주는 균시차까지 보정한 진태양시로 잡았다. 균시차 없이 출생지 경도만 보정하는 만세력에서는 시주 庚申(경신)이다.'])
    expect(chart.uncertain).toEqual(['hour'])
    expect(chart.meanSolar).toEqual({ day: null, hour: { hanja: '庚申', ko: '경신' } })
    // 진태양시를 끄면 시계 그대로 申시다. 연·월·일주는 그대로다.
    const legal = calculateChart(toRequest(persona), { trueSolarTime: false })
    expect(pillarMap(legal)).toEqual({ year: '庚辰', month: '戊寅', day: '戊午', hour: '庚申' })
    expect(legal.clock.solarTime).toBe('2000-03-01 15:26')
  })

  it('moves the hour pillar of P02 from 申 to 未 under true solar time, from a solar date', () => {
    // 양력 2000-07-21 15:15, 경주(동경 129.225). 경도 -23.1분과 균시차 -6.4분으로 14:45가 되어 未시에 든다.
    const persona = personas.find((item) => item.id === 'P02')!
    const chart = calculateChart(toRequest(persona))
    expect(chart.solarDate).toBe('2000-07-21')
    expect(chart.lunarDate).toBe('2000-06-20')
    expect(chart.clock.wall).toBe('2000-07-21 15:15')
    expect(chart.clock.solarTime).toBe('2000-07-21 14:45')
    expect(pillarMap(chart)).toEqual({ year: '庚辰', month: '癸未', day: '庚辰', hour: '癸未' })
    expect(chart.daeun.forward).toBe(true)
    expect(chart.daeun.startAge).toBe(6)
    // 목과 화가 모두 0개다. 가장 적은 오행이 둘인 손님이다.
    expect(chart.elements).toEqual({ 목: 0, 화: 0, 토: 4, 금: 2, 수: 2 })
    expect(chart.caveats).toEqual([])
    expect(chart.uncertain).toEqual([])
    // 진태양시를 끄면 시계 그대로 申시다. 연·월·일주는 그대로다.
    const legal = calculateChart(toRequest(persona), { trueSolarTime: false })
    expect(pillarMap(legal)).toEqual({ year: '庚辰', month: '癸未', day: '庚辰', hour: '甲申' })
    expect(legal.clock.solarTime).toBe('2000-07-21 15:15')
  })

  it('keeps the hour pillar of P03 at 未 anywhere in 경상도, a day after 입하 with a backward 대운', () => {
    // 양력 2000-05-06 14:12. 출생지는 경상도라는 것만 알아 창녕(동경 128.492)으로 어림했다.
    const persona = personas.find((item) => item.id === 'P03')!
    const chart = calculateChart(toRequest(persona))
    expect(chart.solarDate).toBe('2000-05-06')
    expect(chart.lunarDate).toBe('2000-04-03')
    expect(chart.clock.wall).toBe('2000-05-06 14:12')
    expect(chart.clock.solarTime).toBe('2000-05-06 13:49')
    // 입하(5월 5일)를 하루 지나 월주가 辛巳다. 양년생 여자라 역행이고, 지난 절기까지 하루라 대운수는 최솟값 1이다.
    expect(pillarMap(chart)).toEqual({ year: '庚辰', month: '辛巳', day: '甲子', hour: '辛未' })
    expect(chart.daeun.forward).toBe(false)
    expect(chart.daeun.startAge).toBe(1)
    // 목·화·수가 모두 1개다. 가장 적은 오행이 셋인 손님이다.
    expect(chart.elements).toEqual({ 목: 1, 화: 1, 토: 2, 금: 3, 수: 1 })
    expect(chart.caveats).toEqual([])
    expect(chart.uncertain).toEqual([])
    // 경상도의 서쪽 끝과 동쪽 끝 경도에서도 未시다. 출생지를 정확히 몰라도 시주는 같다.
    for (const longitude of [127.6, 129.6]) {
      const elsewhere = calculateChart({ ...toRequest(persona), birthplace: { name: '경상도', longitude } })
      expect(pillarMap(elsewhere), String(longitude)).toEqual(pillarMap(chart))
    }
    const legal = calculateChart(toRequest(persona), { trueSolarTime: false })
    expect(pillarMap(legal)).toEqual(pillarMap(chart))
  })

  it('drops the hour pillar when the time is unknown and still anchors year and month', () => {
    const persona = personas.find((item) => item.id === 'U01')!
    const chart = calculateChart(toRequest(persona))
    expect(chart.timeKnown).toBe(false)
    expect(chart.pillars.hour).toBeNull()
    expect(chart.assumptions.some((line) => line.includes('12:00'))).toBe(true)
    expect(chart.elements.목 + chart.elements.화 + chart.elements.토 + chart.elements.금 + chart.elements.수).toBe(6)
  })

  it('describes 2027 as 丁未 and splits calendar months on 절기', () => {
    const chart = calculateChart(toRequest(personas[0]))
    expect(chart.fortune2027.months).toHaveLength(12)
    expect(chart.fortune2027.months[0].term).toBe('입춘')
    expect(chart.fortune2027.months[0].pillarHanja).toBe('壬寅')
    expect(chart.fortune2027.beforeLichun.yearHanja).toBe('丙午')
    expect(chart.fortune2027.beforeLichun.pillarHanja).toBe('辛丑')
    expect(chart.fortune2027.calendarMonths).toHaveLength(12)
    for (const month of chart.fortune2027.calendarMonths) {
      expect(month.segments.length, `month ${month.month}`).toBeGreaterThan(0)
    }
    const januaryYears = new Set(chart.fortune2027.calendarMonths[0].segments.map((segment) => segment.yearHanja))
    expect(januaryYears.has('丙午')).toBe(true)
  })

  it('rejects a solar leap flag and an impossible date', () => {
    const base = toRequest(personas[0])
    expect(() => calculateChart({ ...base, isLeapMonth: true })).toThrow(ChartError)
    expect(() => calculateChart({ ...base, date: '1995-02-31' })).toThrow(ChartError)
  })

  it('moves year and month pillars at the minute of 절입', () => {
    const base = { ...toRequest(personas[0]), gender: 'male' as const }
    const ym = (date: string, time: string) => {
      const chart = calculateChart({ ...base, date, time })
      return `${chart.pillars.year.hanja} ${chart.pillars.month.hanja}`
    }
    // 2024 입춘 17:27 KST (KASI 2024-02-04 17:27).
    expect(ym('2024-02-04', '17:26')).toBe('癸卯 乙丑')
    expect(ym('2024-02-04', '17:27')).toBe('甲辰 丙寅')
    // 2026 경칩 22:59, 2021 소한 12:23: 월주만 바뀐다.
    expect(ym('2026-03-05', '22:58')).toBe('丙午 庚寅')
    expect(ym('2026-03-05', '22:59')).toBe('丙午 辛卯')
    expect(ym('2021-01-05', '12:22')).toBe('庚子 戊子')
    expect(ym('2021-01-05', '12:23')).toBe('庚子 己丑')
    // 1988 망종은 서머타임 벽시계로 21:15(UTC+10), 1957 입춘은 UTC+8:30 벽시계로 10:25다.
    expect(ym('1988-06-05', '21:14')).toBe('戊辰 丁巳')
    expect(ym('1988-06-05', '21:15')).toBe('戊辰 戊午')
    expect(ym('1957-02-04', '10:24')).toBe('丙申 辛丑')
    expect(ym('1957-02-04', '10:25')).toBe('丁酉 壬寅')
  })

  it('flags year, month and daeun as uncertain when the time is unknown on a 절입 day', () => {
    const base = { ...toRequest(personas[0]), gender: 'male' as const, time: null }
    const lichun = calculateChart({ ...base, date: '2024-02-04' })
    expect(lichun.uncertain).toEqual(['year', 'month', 'daeun'])
    expect(lichun.boundary).toMatchObject({
      reason: 'unknown-time',
      term: '입춘',
      at: '2024-02-04 17:27',
      used: 'before',
      before: { year: { hanja: '癸卯' }, month: { hanja: '乙丑' } },
      after: { year: { hanja: '甲辰' }, month: { hanja: '丙寅' } },
    })
    expect(lichun.pillars.year.hanja).toBe('癸卯')
    expect(lichun.assumptions.at(-1)).toContain('입춘 후라면 연주 甲辰(갑진)·월주 丙寅(병인)')
    expect(allowedHanja([lichun]).has('甲辰')).toBe(true)

    // 절입이 정오 전이면 12:00 가정은 절입 후 값을 쓴다.
    const morning = calculateChart({ ...base, date: '1957-02-04' })
    expect(morning.boundary).toMatchObject({ term: '입춘', at: '1957-02-04 10:25', used: 'after' })
    expect(morning.pillars.year.hanja).toBe('丁酉')

    // 입춘이 아닌 절은 월주와 대운만 갈린다.
    const gyeongchip = calculateChart({ ...base, date: '2026-03-05' })
    expect(gyeongchip.uncertain).toEqual(['month', 'daeun'])
    expect(gyeongchip.boundary?.before.month.hanja).toBe('庚寅')
    expect(gyeongchip.boundary?.after.month.hanja).toBe('辛卯')

    // 절입일이 아니면 깃발이 없다. 중기(우수, 춘분…)는 월주를 바꾸지 않는다.
    for (const date of ['2024-02-03', '2024-02-05', '2024-02-19', '1995-03-15']) {
      const chart = calculateChart({ ...base, date })
      expect(chart.uncertain, date).toEqual([])
      expect(chart.boundary, date).toBeNull()
    }
  })

  it('flags a known birth time within two minutes of a 절입, and not beyond', () => {
    const base = { ...toRequest(personas[0]), gender: 'male' as const, date: '2024-02-04' }
    expect(calculateChart({ ...base, time: '17:24' }).uncertain).toEqual([])
    const before = calculateChart({ ...base, time: '17:26' })
    expect(before.uncertain).toEqual(['year', 'month', 'daeun'])
    expect(before.boundary).toMatchObject({ reason: 'near-term', used: 'before' })
    const after = calculateChart({ ...base, time: '17:28' })
    expect(after.boundary).toMatchObject({ reason: 'near-term', used: 'after' })
    expect(calculateChart({ ...base, time: '17:29' }).uncertain).toEqual([])
    // saju-verify의 절입 경계 페르소나(절입 ±3분 이상)는 걸리지 않는다. 시주가 균시차로 갈리는 페르소나(T02 등)는 hour만 단다.
    for (const persona of personas) {
      const chart = calculateChart(toRequest(persona))
      expect(chart.boundary, persona.id).toBeNull()
      expect(chart.uncertain.filter((key) => key !== 'hour'), persona.id).toEqual([])
    }
  })

  it('flags the 시주 when the equation of time alone moves it across a 시진', () => {
    // 울산(129.361°E) 양력 2000-03-01 15:26. 경도만 보정하면 15:03(申시), 균시차(약 −12분)까지 넣으면 14:51(未시).
    const base = {
      nickname: '손님',
      gender: 'male' as const,
      calendar: 'lunar' as const,
      date: '2000-01-26',
      time: '15:26',
      birthplace: { name: '울산 북구', longitude: 129.361 },
    }
    const chart = calculateChart(base)
    expect(chart.clock.solarTime).toBe('2000-03-01 14:51')
    expect(chart.pillars.hour?.hanja).toBe('己未')
    expect(chart.uncertain).toEqual(['hour'])
    expect(chart.meanSolar).toEqual({ day: null, hour: { ko: '경신', hanja: '庚申' } })
    expect(chart.caveats).toEqual([
      '시주는 균시차까지 보정한 진태양시로 잡았다. 균시차 없이 출생지 경도만 보정하는 만세력에서는 시주 庚申(경신)이다.',
    ])
    expect(chart.caveats.join(' ')).not.toMatch(/2000|15:26|15:03|14:51|울산/)
    // 진태양시를 끄면 견줄 것이 없다. 시진 한가운데이거나 시간을 모르면 깃발이 없다.
    expect(calculateChart(base, { trueSolarTime: false }).meanSolar).toBeNull()
    expect(calculateChart({ ...base, time: '15:40' }).meanSolar).toBeNull()
    expect(calculateChart({ ...base, time: null }).meanSolar).toBeNull()
  })

  it('flags the 일주 too when the equation of time alone crosses midnight', () => {
    // 서울 양력 1995-11-03 00:20. 균시차가 +16분 남짓이라 진태양시는 그날 00:04, 경도만 보정하면 전날 23:48이다.
    const chart = calculateChart({ ...toRequest(personas[0]), calendar: 'solar', date: '1995-11-03', time: '00:20', birthplace: { name: '서울' } })
    expect(chart.clock.dayShift).toBe(0)
    expect(chart.uncertain).toEqual(['day', 'hour'])
    expect(chart.meanSolar).toEqual({ day: { ko: '정유', hanja: '丁酉' }, hour: { ko: '경자', hanja: '庚子' } })
    expect(chart.caveats.at(-1)).toMatch(/^일주·시주는 .*일주 丁酉\(정유\)·시주 庚子\(경자\)이다\.$/)
  })

  it('runs daeun forward for yang-year men and yin-year women, backward otherwise', () => {
    const base = toRequest(personas[0])
    const forward = (date: string, gender: 'male' | 'female') => calculateChart({ ...base, date, gender, time: '12:00' }).daeun
    // 1984 甲子년(양), 1985 乙丑년(음).
    expect(forward('1984-06-15', 'male')).toMatchObject({ forward: true, label: '순행', startAge: 7 })
    expect(forward('1984-06-15', 'female')).toMatchObject({ forward: false, label: '역행', startAge: 3 })
    expect(forward('1985-06-15', 'male')).toMatchObject({ forward: false, startAge: 3 })
    expect(forward('1985-06-15', 'female')).toMatchObject({ forward: true, startAge: 7 })
    // 순행은 월주 다음 간지부터, 역행은 이전 간지부터 열 개.
    const male = forward('1984-06-15', 'male')
    expect(male.pillars.map((item) => item.hanja).slice(0, 3)).toEqual(['辛未', '壬申', '癸酉'])
    expect(male.pillars.map((item) => item.age)).toEqual([7, 17, 27, 37, 47, 57, 67, 77, 87, 97])
    expect(forward('1984-06-15', 'female').pillars.map((item) => item.hanja).slice(0, 3)).toEqual(['己巳', '戊辰', '丁卯'])
    // 입춘 전 출생은 전해 연간으로 방향을 정한다: 1984-01-20은 癸亥년(음).
    expect(forward('1984-01-20', 'male').forward).toBe(false)
    // 대운수 = 절입까지 일수 ÷ 3 반올림: 1984-06-15 12:00 → 다음 절 소서(07-07)까지 21.9일 → 7.
    expect(male).toMatchObject({ startYears: 7, startMonths: 3 })
  })

  it('picks the 2027 daeun by full years since birth, not by Korean age', () => {
    const base = toRequest(personas[0])
    const daeun = (date: string, gender: 'male' | 'female') => calculateChart({ ...base, date, gender, time: '12:00' }).daeun
    // 1985-06-15 남: 역행, 대운수 3(3년 1개월). 대운은 3, 13, 23, 33, 43세(만)에 든다.
    // 43세 대운은 1985 + 43 = 2028년에 시작한다. 2027년은 아직 33세 대운 戊寅이다.
    // 세는나이(43)로 고르던 때는 한 해 이른 丁丑이 나왔다.
    const man = daeun('1985-06-15', 'male')
    expect(man.activeIn2027).toMatchObject({
      koreanAge: 43,
      age: 42,
      ageBasis: 'full-years-since-birth',
      pillar: { age: 33, hanja: '戊寅' },
      changesIn2027: false,
      previous: null,
    })
    // 1984-06-15 여: 대운수 3. 43세 대운이 1984 + 43 = 2027년 생일 무렵에 든다.
    const woman = daeun('1984-06-15', 'female')
    expect(woman.activeIn2027).toMatchObject({
      age: 43,
      pillar: { age: 43, hanja: '乙丑' },
      changesIn2027: true,
      previous: { age: 33, hanja: '丙寅' },
    })
    // 첫 대운 전: 2026년생은 2027년에 만 1세, 대운수 9.
    expect(daeun('2026-03-10', 'male').activeIn2027).toMatchObject({ age: 1, pillar: null, changesIn2027: false })
    // 2027년생은 만 0세다. 대운수가 1이어도 2027년에는 대운 전이다.
    expect(daeun('2027-06-10', 'male').activeIn2027).toMatchObject({ koreanAge: 1, age: 0, pillar: null })
    // 열 번째 대운이 끝난 뒤에는 null이다.
    const old = daeun('1912-03-10', 'male')
    expect(old.activeIn2027.age).toBe(115)
    expect(old.activeIn2027.pillar).toBeNull()
  })

  it('gives the ten gods of the 2027 year and month pillars from the day stem', () => {
    // G01 일간 乙(음목). 丁(음화)은 식신, 未(己 음토)는 편재. 丙(양화)은 상관, 午(丁)는 식신.
    const chart = calculateChart(toRequest(personas[0]))
    expect(chart.pillars.day.stem.hanja).toBe('乙')
    expect(chart.tenGods2027.seun).toEqual({ stem: '식신', branch: '편재' })
    expect(chart.tenGods2027.beforeLichun).toEqual({ stem: '상관', branch: '식신' })
    // 2026년 12월 하순이 드는 자월(庚子). 乙 일간에게 庚은 정관, 子(본기 癸)는 편인이다.
    expect(chart.fortune2027.previousJeol.pillarHanja).toBe('庚子')
    expect(chart.tenGods2027.previousJeol).toEqual({ stem: '정관', branch: '편인' })
    // 2027년 1월의 대부분인 축월(辛丑). 辛은 편관, 丑(본기 己)은 편재다.
    expect(chart.fortune2027.beforeLichun.pillarHanja).toBe('辛丑')
    expect(chart.tenGods2027.beforeLichunMonth).toEqual({ stem: '편관', branch: '편재' })
    expect(chart.tenGods2027.months).toHaveLength(12)
    // 壬寅: 壬(양수)은 정인, 寅(甲 양목)은 겁재. 癸卯: 癸는 편인, 卯(乙)는 비견.
    expect(chart.tenGods2027.months[0]).toEqual({ term: '입춘', hanja: '壬寅', stem: '정인', branch: '겁재' })
    expect(chart.tenGods2027.months[1]).toEqual({ term: '경칩', hanja: '癸卯', stem: '편인', branch: '비견' })
    expect(chart.tenGods2027.months.map((month) => month.hanja)).toEqual(chart.fortune2027.months.map((month) => month.pillarHanja))
    expect(chart.daeun.pillars[0]).toMatchObject({ hanja: '庚辰', tenGodStem: '정관', tenGodBranch: '정재' })
  })

  it('keeps person-specific notes in caveats, a subset of assumptions', () => {
    const base = toRequest(personas[0])
    expect(calculateChart(base).caveats).toEqual([])
    const unknown = calculateChart({ ...base, time: null, birthplace: { name: '없는동네' } })
    expect(unknown.caveats).toHaveLength(2)
    expect(unknown.assumptions.slice(-2)).toEqual(unknown.caveats)
    expect(unknown.assumptions).toHaveLength(6)
  })

  it('rejects birthdays outside 1908-04-01 … 2027-12-31, by the solar date', () => {
    const base = toRequest(personas[0])
    expect(SUPPORTED_RANGE).toEqual({ from: '1908-04-01', to: '2027-12-31' })
    for (const date of ['1800-01-01', '1899-12-31', '1908-03-31', '2028-01-01', '2100-01-01', '2300-12-31', '2301-01-01', '0000-01-01']) {
      expect(() => calculateChart({ ...base, date }), date).toThrow(ChartError)
    }
    for (const date of ['1908-04-01', '1912-01-01', '2027-12-31']) {
      expect(() => calculateChart({ ...base, date }), date).not.toThrow()
    }
    // 음력 2027-12-01은 양력 2027-12-28이라 범위 안, 음력 2027-12-10은 양력 2028-01-06이라 범위 밖이다.
    expect(calculateChart({ ...base, calendar: 'lunar', date: '2027-12-01' }).solarDate).toBe('2027-12-28')
    expect(() => calculateChart({ ...base, calendar: 'lunar', date: '2027-12-10' })).toThrow(/2028-01-06/)
    // 밖으로 내보내는 문장에는 날짜를 되풀이하지 않는다.
    const outside = (() => {
      try {
        calculateChart({ ...base, calendar: 'lunar', date: '2027-12-10' })
      } catch (error) {
        return error as ChartError
      }
    })()
    expect(outside?.publicMessage).toBe('양력 1908-04-01부터 2027-12-31까지의 생일만 계산합니다.')
    // 음력 1908-02-29는 양력 1908-03-31이다.
    expect(() => calculateChart({ ...base, calendar: 'lunar', date: '1908-02-29' })).toThrow(ChartError)
  })

  it('falls back to Seoul when the place has no longitude', () => {
    const base = toRequest(personas[0])
    const chart = calculateChart({ ...base, birthplace: { name: '없는동네' } })
    expect(chart.input.birthplace?.longitude).toBe(126.978)
    expect(chart.input.birthplace?.source).toBe('default-seoul')
  })

  it('reads the 135°E clock without true solar time when no birthplace is given', () => {
    // 서울 진태양시로는 12:37 午시, 출생지가 없으면 벽시계 13:10 그대로 未시다.
    const base = { ...toRequest(personas[0]), calendar: 'solar' as const, isLeapMonth: false, date: '1995-06-15', time: '13:10' }
    const { birthplace: _dropped, ...noPlace } = base
    const chart = calculateChart(noPlace)
    expect(chart.input.birthplace).toBeNull()
    expect(chart.options.trueSolarTime).toBe(false)
    expect(chart.meanSolar).toBeNull()
    expect(chart.clock.solarTime).toBe('1995-06-15 13:10')
    expect(chart.pillars.hour?.hanja).toBe('丁未')
    expect(chart.caveats).toContain('출생지를 받지 않아 진태양시 보정을 하지 않았다.')
    expect(chart.assumptions).toContain('진태양시를 끄고 동경 135도 평균시로 본다.')
    // 기둥과 대운은 진태양시를 끈 것과 같다.
    const off = calculateChart({ ...base, birthplace: { name: '서울' } }, { trueSolarTime: false })
    expect(chart.pillars).toEqual(off.pillars)
    expect(chart.daeun).toEqual(off.daeun)
    const seoul = calculateChart({ ...base, birthplace: { name: '서울' } })
    expect(seoul.pillars.hour?.hanja).toBe('丙午')
    // 서머타임은 출생지가 없어도 반영한다(1988-07-01 00:30은 UTC+10 → 전날 23:30).
    const dst = calculateChart({ ...noPlace, date: '1988-07-01', time: '00:30' })
    expect(dst.clock.utcOffsetMinutes).toBe(600)
    expect(dst.clock.dayShift).toBe(-1)
  })
})

function pillarMap(chart: ReturnType<typeof calculateChart>) {
  return {
    year: chart.pillars.year.hanja,
    month: chart.pillars.month.hanja,
    day: chart.pillars.day.hanja,
    hour: chart.pillars.hour?.hanja ?? null,
  }
}
