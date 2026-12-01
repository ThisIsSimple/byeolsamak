import { describe, expect, it } from 'vitest'
import { ChartError, SUPPORTED_RANGE, calculateChart, elementTotal } from '../src/index.js'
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
    // 음력 1908-02-29는 양력 1908-03-31이다.
    expect(() => calculateChart({ ...base, calendar: 'lunar', date: '1908-02-29' })).toThrow(ChartError)
  })

  it('falls back to Seoul when the place has no longitude', () => {
    const base = toRequest(personas[0])
    const chart = calculateChart({ ...base, birthplace: { name: '없는동네' } })
    expect(chart.input.birthplace.longitude).toBe(126.978)
    expect(chart.input.birthplace.source).toBe('default-seoul')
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
