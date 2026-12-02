import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { calculateChart } from '../src/index.js'
import { fieldsOf, koreaOffsetMinutes, resolveWallClock, skippedMinutes } from '../src/clock.js'

/**
 * 기준은 Node ICU의 Asia/Seoul(IANA)이다. saju-verify src/lib/time.js의 koreaLegalOffsetMin과 같은 방법:
 * 후보 오프셋으로 UTC 순간을 만들고, 그 순간의 서울 벽시계가 입력과 같으면 그 오프셋이다.
 * 겹치는 시각은 앞의 순간(큰 오프셋), 건너뛴 시각은 전환 직전 오프셋.
 */
const seoul = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Seoul',
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})

function wallOfUtc(ms: number): number {
  const parts = Object.fromEntries(seoul.formatToParts(new Date(ms)).map((part) => [part.type, part.value]))
  return Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second)
}

function ianaOffset(naive: number): { offset: number; gap: boolean } {
  const candidates = [480, 510, 540, 570, 600].filter((offset) => wallOfUtc(naive - offset * 60_000) === naive)
  if (candidates.length === 0) {
    const before = naive - 540 * 60_000 - 3 * 3_600_000
    return { offset: (wallOfUtc(before) - before) / 60_000, gap: true }
  }
  return { offset: Math.max(...candidates), gap: false }
}

/** 시계가 바뀐 날(앞으로 14번, 뒤로 13번). 이 날 앞뒤 하루는 10분 간격으로 본다. */
const FORWARD = [
  '1912-01-01', '1948-06-01', '1949-04-03', '1950-04-01', '1951-05-06', '1955-05-05', '1956-05-20',
  '1957-05-05', '1958-05-04', '1959-05-03', '1960-05-01', '1961-08-10', '1987-05-10', '1988-05-08',
]
const BACKWARD = [
  '1948-09-13', '1949-09-11', '1950-09-10', '1951-09-09', '1954-03-21', '1955-09-09', '1956-09-30',
  '1957-09-22', '1958-09-21', '1959-09-20', '1960-09-18', '1987-10-11', '1988-10-09',
]

describe('Korean legal clock table', () => {
  it('agrees with IANA Asia/Seoul from 1908-04-01 to 2027, and flags exactly the skipped times', () => {
    const samples: number[] = []
    // 전 구간 11시간 간격(하루 중 시각이 돌아가며 걸린다).
    for (let ms = Date.UTC(1908, 3, 1, 0, 30); ms < Date.UTC(2028, 0, 1); ms += 11 * 3_600_000) samples.push(ms)
    for (const day of [...FORWARD, ...BACKWARD]) {
      const start = Date.parse(`${day}T00:00:00Z`) - 86_400_000
      for (let ms = start; ms < start + 3 * 86_400_000; ms += 10 * 60_000) samples.push(ms)
    }
    const gaps = new Set<string>()
    const wrong: string[] = []
    for (const ms of samples) {
      const wall = fieldsOf(ms)
      const reference = ianaOffset(ms)
      const skipped = skippedMinutes(wall) > 0
      if (skipped !== reference.gap) wrong.push(`${new Date(ms).toISOString()} gap ${skipped} iana ${reference.gap}`)
      if (reference.gap) {
        gaps.add(new Date(ms).toISOString().slice(0, 10))
        // 건너뛴 시각은 전환 전 오프셋으로 읽은 순간과 같아야 한다.
        const moved = resolveWallClock(wall).wall
        const instant = Date.UTC(moved.year, moved.month - 1, moved.day, moved.hour, moved.minute) - koreaOffsetMinutes(moved) * 60_000
        if (instant !== ms - reference.offset * 60_000) wrong.push(`${new Date(ms).toISOString()} moved instant`)
      } else if (koreaOffsetMinutes(wall) !== reference.offset) {
        wrong.push(`${new Date(ms).toISOString()} offset ${koreaOffsetMinutes(wall)} iana ${reference.offset}`)
      }
    }
    expect(wrong).toEqual([])
    expect(samples.length).toBeGreaterThan(100_000)
    expect([...gaps].sort()).toEqual(FORWARD)
  }, 60_000)

  it('names the eras: UTC+8:30 in 1954–1961, summer time in 1948–1960 and 1987–1988', () => {
    const at = (year: number, month: number, day: number, hour = 12) => koreaOffsetMinutes({ year, month, day, hour, minute: 0 })
    expect(at(1953, 7, 1)).toBe(540)
    expect(at(1954, 3, 20)).toBe(540)
    expect(at(1954, 3, 21)).toBe(510)
    expect(at(1957, 1, 1)).toBe(510)
    expect(at(1957, 7, 1)).toBe(570)
    expect(at(1961, 8, 9)).toBe(510)
    expect(at(1961, 8, 10)).toBe(540)
    expect(at(1948, 7, 1)).toBe(600)
    expect(at(1952, 7, 1)).toBe(540)
    expect(at(1987, 5, 10, 1)).toBe(540)
    expect(at(1987, 5, 10, 3)).toBe(600)
    expect(at(1988, 10, 9, 2)).toBe(600)
    expect(at(1988, 10, 9, 3)).toBe(540)
    expect(at(1989, 7, 1)).toBe(540)
  })
})

describe('chart clock', () => {
  const base = { nickname: 't', gender: 'female' as const, calendar: 'solar' as const, birthplace: { name: '서울', longitude: 126.978 } }

  it('reads a skipped wall-clock time with the offset before the change', () => {
    // 1961-08-10 00:00(UTC+8:30)에 00:30(UTC+9)으로 건너뛰었다. 00:20은 없는 시각.
    const chart = calculateChart({ ...base, date: '1961-08-10', time: '00:20' })
    expect(chart.clock.skippedWallClock).toBe(true)
    expect(chart.clock.wall).toBe('1961-08-10 00:50')
    expect(chart.clock.instantIso).toBe('1961-08-09T15:50:00.000Z')
    expect(chart.pillars.day.hanja).toBe('乙亥')
    expect(chart.pillars.hour?.hanja).toBe('丙子')
    expect(chart.assumptions.some((line) => line.includes('건너뛴'))).toBe(true)
    // 서머타임 시작: 1987-05-10 02:30은 없다. 03:30(UTC+10)과 같은 순간이다.
    const dst = calculateChart({ ...base, date: '1987-05-10', time: '02:30' })
    expect(dst.clock.wall).toBe('1987-05-10 03:30')
    expect(dst.clock.instantIso).toBe('1987-05-09T17:30:00.000Z')
    // 있는 시각은 그대로다.
    expect(calculateChart({ ...base, date: '1961-08-10', time: '00:30' }).clock.skippedWallClock).toBe(false)
  })

  it('records the solar time that set the day and hour pillars, and says when it crosses midnight', () => {
    // 00:20 서울, 1월 1일: 경도 -32분, 균시차 약 -3분 → 전날 23:45.
    const early = calculateChart({ ...base, date: '1992-01-01', time: '00:20' })
    expect(early.clock.solarTime).toBe('1991-12-31 23:45')
    expect(early.clock.dayShift).toBe(-1)
    expect(early.pillars.day.hanja).toBe('乙亥')
    expect(early.caveats.some((line) => line.includes('일주는 태어난 날의 전날 기준'))).toBe(true)
    // 전제 문장은 응답과 화면에 그대로 나간다. 받은 날짜와 시각은 적지 않는다. 그 값은 clock에 있다.
    expect(early.caveats.join(' ')).not.toMatch(/1991|1992|00:20|23:45/)
    // 같은 사람을 00:40에 넣으면 보정 후에도 1월 1일이다.
    const later = calculateChart({ ...base, date: '1992-01-01', time: '00:40' })
    expect(later.clock.dayShift).toBe(0)
    expect(later.pillars.day.hanja).toBe('丙子')
    expect(later.assumptions.some((line) => line.includes('전날'))).toBe(false)
    // 진태양시를 끄면 135도 평균시 = 벽시계라 날짜가 넘어가지 않는다.
    const legal = calculateChart({ ...base, date: '1992-01-01', time: '00:20' }, { trueSolarTime: false })
    expect(legal.clock.solarTime).toBe('1992-01-01 00:20')
    expect(legal.pillars.day.hanja).toBe('丙子')
    // 서머타임 중 00:10은 진태양시를 꺼도 전날 23:10이다.
    const summer = calculateChart({ ...base, date: '1988-07-01', time: '00:10' }, { trueSolarTime: false })
    expect(summer.clock.utcOffsetMinutes).toBe(600)
    expect(summer.clock.solarTime).toBe('1988-06-30 23:10')
    expect(summer.clock.dayShift).toBe(-1)
  })

  it('computes the same solar time as the library: the hour branch follows clock.solarTime', () => {
    const branches = '子丑寅卯辰巳午未申酉戌亥'
    const file = JSON.parse(
      readFileSync(fileURLToPath(new URL('./fixtures/saju-verify-tst.json', import.meta.url)), 'utf8'),
    ) as { cases: Array<{ id: string; input: { calendar: 'solar' | 'lunar'; isLeapMonth: boolean; gender: 'M' | 'F'; date: string; time: string | null; place: { name: string; lon: number } } }> }
    for (const item of file.cases) {
      if (item.input.time === null) continue
      for (const trueSolarTime of [true, false]) {
        const chart = calculateChart(
          {
            nickname: item.id,
            gender: item.input.gender === 'M' ? 'male' : 'female',
            calendar: item.input.calendar,
            isLeapMonth: item.input.isLeapMonth,
            date: item.input.date,
            time: item.input.time,
            birthplace: { name: item.input.place.name, longitude: item.input.place.lon },
          },
          { trueSolarTime },
        )
        const [hour, minute] = chart.clock.solarTime.slice(11).split(':').map(Number)
        const index = Math.floor(((hour * 60 + minute + 60) % 1440) / 120)
        expect(chart.pillars.hour?.hanja[1], `${item.id} ${trueSolarTime}`).toBe(branches[index])
      }
    }
  })
})
