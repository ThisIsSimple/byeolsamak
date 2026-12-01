/**
 * 한국 법정시(벽시계) 표. 출처는 IANA tz database의 Asia/Seoul과 ROK 규칙이다.
 *
 * 간지는 여기서 만들지 않는다. 이 파일은 두 가지만 한다.
 * 1. 표준시·서머타임 전환으로 건너뛴(없는) 벽시계 시각을 실제로 있던 시각으로 옮긴다.
 * 2. 입력 벽시계가 가리키는 순간(UTC)을 구해, 차트에 보정 시각을 적을 수 있게 한다.
 *
 * manseryeok@2.0.0의 내부 표와 같은 값이다(test/clock.test.ts가 IANA와 대조한다).
 * 다른 것은 건너뛴 시각의 해석뿐이다. manseryeok은 전환 후 오프셋으로 읽고(시각이 뒤로 감),
 * 여기서는 전환 전 오프셋으로 읽는다(시각이 건너뛴 만큼 앞으로 감). java.time, Temporal의 기본과 같다.
 */

/** 이 날짜부터 표준시가 시행됐다. 그 전은 지방평균시(약 UTC+8:28)라 지원하지 않는다. */
export const STANDARD_TIME_START = { year: 1908, month: 4, day: 1 } as const

const MINUTE_MS = 60_000

interface WallClock {
  year: number
  month: number
  day: number
  hour: number
  minute: number
}

/** [연, 월, 일, 그날부터의 표준 오프셋(분)] */
const STANDARD_EPOCHS: ReadonlyArray<readonly [number, number, number, number]> = [
  [1908, 4, 1, 510],
  [1912, 1, 1, 540],
  [1954, 3, 21, 510],
  [1961, 8, 10, 540],
]

/** 서머타임. [시작 연,월,일,시, 끝 연,월,일,시] 벽시계 기준, 끝은 포함하지 않는다. */
const DST_INTERVALS: ReadonlyArray<readonly [number, number, number, number, number, number, number, number]> = [
  [1948, 6, 1, 0, 1948, 9, 13, 0],
  [1949, 4, 3, 0, 1949, 9, 11, 0],
  [1950, 4, 1, 0, 1950, 9, 10, 0],
  [1951, 5, 6, 0, 1951, 9, 9, 0],
  [1955, 5, 5, 0, 1955, 9, 9, 0],
  [1956, 5, 20, 0, 1956, 9, 30, 0],
  [1957, 5, 5, 0, 1957, 9, 22, 0],
  [1958, 5, 4, 0, 1958, 9, 21, 0],
  [1959, 5, 3, 0, 1959, 9, 20, 0],
  [1960, 5, 1, 0, 1960, 9, 18, 0],
  [1987, 5, 10, 2, 1987, 10, 11, 3],
  [1988, 5, 8, 2, 1988, 10, 9, 3],
]

/** 시계를 앞으로 돌려 건너뛴 구간. [연, 월, 일, 시작 분(자정부터), 길이(분)] */
const GAPS: ReadonlyArray<readonly [number, number, number, number, number]> = [
  [1912, 1, 1, 0, 30],
  [1961, 8, 10, 0, 30],
  ...DST_INTERVALS.map(([year, month, day, hour]) => [year, month, day, hour * 60, 60] as const),
]

function key(year: number, month: number, day: number, hour: number): number {
  return ((year * 12 + (month - 1)) * 31 + (day - 1)) * 24 + hour
}

/**
 * 벽시계 시각의 UTC 오프셋(분). 서머타임 포함.
 * 겹치는 시각(시계를 뒤로 돌린 구간)은 앞의 순간으로 읽는다.
 */
export function koreaOffsetMinutes(wall: WallClock): number {
  const at = key(wall.year, wall.month, wall.day, wall.hour)
  let offset = 540
  for (const [year, month, day, minutes] of STANDARD_EPOCHS) {
    if (at >= key(year, month, day, 0)) offset = minutes
  }
  for (const [sy, sm, sd, sh, ey, em, ed, eh] of DST_INTERVALS) {
    if (at >= key(sy, sm, sd, sh) && at < key(ey, em, ed, eh)) return offset + 60
  }
  return offset
}

/** 건너뛴 시각이면 건너뛴 길이(분), 아니면 0. */
export function skippedMinutes(wall: WallClock): number {
  const minuteOfDay = wall.hour * 60 + wall.minute
  for (const [year, month, day, start, length] of GAPS) {
    if (wall.year === year && wall.month === month && wall.day === day) {
      if (minuteOfDay >= start && minuteOfDay < start + length) return length
    }
  }
  return 0
}

/**
 * 건너뛴 벽시계 시각을 같은 순간의 실제 벽시계로 옮긴다.
 * 1961-08-10 00:20(UTC+8:30으로 적힌 것으로 본다) → 00:50(UTC+9).
 */
export function resolveWallClock(wall: WallClock): { wall: WallClock; skipped: boolean } {
  const length = skippedMinutes(wall)
  if (length === 0) return { wall, skipped: false }
  return { wall: addMinutes(wall, length), skipped: true }
}

/** 벽시계가 가리키는 순간(UTC ms). 건너뛴 시각은 먼저 resolveWallClock으로 옮긴다. */
export function instantOfWallClock(wall: WallClock): number {
  return wallMs(wall) - koreaOffsetMinutes(wall) * MINUTE_MS
}

export function addMinutes(wall: WallClock, minutes: number): WallClock {
  return fieldsOf(wallMs(wall) + minutes * MINUTE_MS)
}

export function fieldsOf(ms: number): WallClock {
  const date = new Date(ms)
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    hour: date.getUTCHours(),
    minute: date.getUTCMinutes(),
  }
}

export function formatWall(wall: WallClock): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${wall.year}-${pad(wall.month)}-${pad(wall.day)} ${pad(wall.hour)}:${pad(wall.minute)}`
}

function wallMs(wall: WallClock): number {
  return Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute)
}

export type { WallClock }
