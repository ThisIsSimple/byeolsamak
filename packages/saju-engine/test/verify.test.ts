import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { calculateChart, type Chart } from '../src/index.js'

/**
 * saju-verify 59명 회귀. 프로필 tst(법정시 + 출생지 경도 + 균시차, 자정 경계) = 엔진 기본 옵션.
 * astroRef는 파이프라인의 독립 기준값(astronomy-engine 절입 + IANA 법정시 + 간지 산술),
 * majority는 계통당 한 표 다수값이다. 픽스처는 saju-verify 리포트에서 뽑은 것이고 손으로 고치지 않는다.
 */
interface Expected {
  solarDate: string
  pillars: { year: string; month: string; day: string; hour: string | null }
  daeun: { direction: 'forward' | 'backward'; startAge: number }
}
interface VerifyCase {
  id: string
  title: string
  input: {
    calendar: 'solar' | 'lunar'
    isLeapMonth: boolean
    gender: 'M' | 'F'
    date: string
    time: string | null
    place: { name: string; lon: number }
  }
  astroRef: Expected
  majority: Expected
}

const file = JSON.parse(
  readFileSync(fileURLToPath(new URL('./fixtures/saju-verify-tst.json', import.meta.url)), 'utf8'),
) as { cases: VerifyCase[] }

/**
 * 기준값과 다른 것을 알고 남겨 두는 목록. 키는 `${id}.${field}`.
 * 여기 없는 불일치는 테스트 실패다.
 */
const KNOWN_DIFFERENCES: Record<string, { got: string; reason: string }> = {
  // 1961-08-10 00:00에 시계가 00:30으로 건너뛰어 00:20은 없는 시각이다.
  // manseryeok은 전환 후(UTC+9)로 읽어 전날 23:4x가 되고, 기준값은 전환 전(UTC+8:30)으로 읽는다.
  'S04.day': { got: '甲戌', reason: '건너뛴 벽시계 시각을 전환 후 오프셋으로 읽음' },
  'S04.hour': { got: '甲子', reason: '일주 차이에서 파생' },
}

function actual(chart: Chart): Record<string, string | number | null> {
  return {
    solarDate: chart.solarDate,
    year: chart.pillars.year.hanja,
    month: chart.pillars.month.hanja,
    day: chart.pillars.day.hanja,
    hour: chart.pillars.hour?.hanja ?? null,
    direction: chart.daeun.forward ? 'forward' : 'backward',
    startAge: chart.daeun.startAge,
  }
}

function flatten(expected: Expected): Record<string, string | number | null> {
  return {
    solarDate: expected.solarDate,
    ...expected.pillars,
    direction: expected.daeun.direction,
    startAge: expected.daeun.startAge,
  }
}

describe('saju-verify 59 personas, profile tst', () => {
  it('has all 59 personas', () => {
    expect(file.cases).toHaveLength(59)
  })

  for (const reference of ['astroRef', 'majority'] as const) {
    it(`matches ${reference} on pillars, daeun direction and daeun start age`, () => {
      const used = new Set<string>()
      for (const item of file.cases) {
        const chart = calculateChart({
          nickname: item.id,
          gender: item.input.gender === 'M' ? 'male' : 'female',
          calendar: item.input.calendar,
          isLeapMonth: item.input.isLeapMonth,
          date: item.input.date,
          time: item.input.time,
          birthplace: { name: item.input.place.name, longitude: item.input.place.lon },
        })
        const got = actual(chart)
        const expected = flatten(item[reference])
        for (const field of Object.keys(expected)) {
          const key = `${item.id}.${field}`
          const known = KNOWN_DIFFERENCES[key]
          if (known) {
            used.add(key)
            expect(got[field], `${key} (${known.reason})`).toBe(known.got)
            expect(expected[field], `${key} 는 더 이상 예외가 아니다`).not.toBe(known.got)
          } else {
            expect(got[field], `${key} ${item.title}`).toBe(expected[field])
          }
        }
      }
      expect([...used].sort()).toEqual(Object.keys(KNOWN_DIFFERENCES).sort())
    })
  }
})
