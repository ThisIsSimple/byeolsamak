/**
 * 사주 계산. 간지는 manseryeok@2.0.0만 만든다.
 * 연주는 입춘, 월주는 절(節), 한국 과거 표준시·서머타임은 항상 켠다.
 * 진태양시(경도+균시차)는 기본 켜짐. 시간을 모르면 12:00으로 연·월·일주만 잡고 시주는 null.
 * 예외 하나: 일일 풀이가 시진(hourBranch)만 받았을 때의 시주는 일간과 시진으로 여기서 세운다(오서둔, hourPillarOf).
 */
import {
  EARTHLY_BRANCHES,
  EARTHLY_BRANCHES_HANJA,
  HEAVENLY_STEMS,
  HEAVENLY_STEMS_HANJA,
  calculateFourPillars,
  equationOfTimeMinutes,
  getBranchTenGod,
  getEarthlyBranchElement,
  getEarthlyBranchYinYang,
  getHeavenlyStemElement,
  getHeavenlyStemYinYang,
  getSolarTerm,
  getTenGod,
  isValidSolarDate,
  lunarToSolar,
  solarToLunar,
  type BirthInfo,
  type DayBoundary,
  type EarthlyBranch,
  type FiveElement,
  type HeavenlyStem,
  type Pillar,
} from 'manseryeok'
import { ENGINE, FORTUNE_YEAR } from './version.js'
import { resolveLongitude, type LongitudeSource } from './places.js'
import { stageOf, type Branch, type Stage, type Stem } from './tables.js'
import {
  STANDARD_TIME_START,
  addMinutes,
  fieldsOf,
  formatWall,
  instantOfWallClock,
  koreaOffsetMinutes,
  resolveWallClock,
  type WallClock,
} from './clock.js'

const ELEMENTS = ['목', '화', '토', '금', '수'] as const

/** 2027–2028 display only. Korea has no daylight-saving time in this window. */
const KST_OFFSET_MS = 9 * 60 * 60 * 1000

const SAJU_MONTHS: Array<{ index: number; yearOffset: number; term: string; branchKo: string }> = [
  { index: 2, yearOffset: 0, term: '입춘', branchKo: '인' },
  { index: 4, yearOffset: 0, term: '경칩', branchKo: '묘' },
  { index: 6, yearOffset: 0, term: '청명', branchKo: '진' },
  { index: 8, yearOffset: 0, term: '입하', branchKo: '사' },
  { index: 10, yearOffset: 0, term: '망종', branchKo: '오' },
  { index: 12, yearOffset: 0, term: '소서', branchKo: '미' },
  { index: 14, yearOffset: 0, term: '입추', branchKo: '신' },
  { index: 16, yearOffset: 0, term: '백로', branchKo: '유' },
  { index: 18, yearOffset: 0, term: '한로', branchKo: '술' },
  { index: 20, yearOffset: 0, term: '입동', branchKo: '해' },
  { index: 22, yearOffset: 0, term: '대설', branchKo: '자' },
  { index: 0, yearOffset: 1, term: '소한', branchKo: '축' },
]

export class ChartError extends Error {
  readonly code = 'invalid_chart'
  /**
   * 밖으로 내보내도 되는 문장. 받은 날짜나 시간을 되풀이하지 않는다.
   * message에는 어느 값이 걸렸는지가 들어갈 수 있다(테스트와 디버깅용). API 응답과 로그에는 publicMessage만 쓴다.
   */
  readonly publicMessage: string
  constructor(message: string, publicMessage: string = message) {
    super(message)
    this.name = 'ChartError'
    this.publicMessage = publicMessage
  }
}

export interface BirthRequest {
  nickname: string
  gender: 'male' | 'female'
  calendar: 'solar' | 'lunar'
  isLeapMonth?: boolean
  /** YYYY-MM-DD. Lunar dates use the lunar year/month/day in this field. */
  date: string
  /** HH:mm, or null when the birth time is unknown. */
  time: string | null
  /** 없으면 진태양시 보정을 하지 않는다(동경 135도 평균시, 과거 표준시·서머타임은 반영). */
  birthplace?: { name: string; longitude?: number }
}

export interface CalcOptions {
  /**
   * Birthplace longitude + equation of time.
   * Historical Korean standard time and daylight-saving time stay on either way.
   * Default true (the profile that matched the cross-check majority under true solar time).
   */
  trueSolarTime?: boolean
  /** Default midnight. jasi moves the day pillar at 23:00. splitJasi keeps the day and only changes the hour stem. */
  dayBoundary?: DayBoundary
}

export interface GanjiPart {
  ko: string
  hanja: string
  element: FiveElement
  yinYang: '양' | '음'
}

export interface PillarJson {
  ko: string
  hanja: string
  stem: GanjiPart
  branch: GanjiPart
  tenGod: { stem: string; branch: string }
  /** 일간이 이 기둥의 지지에서 맞는 12운성(일간 기준, 화토동법). */
  stage: Stage
}

export interface MonthSegment {
  yearHanja: string
  yearKo: string
  pillarHanja: string
  pillarKo: string
  term: string
  from: string
  until: string
  fromIso: string
  untilIso: string
}

/** 절입표와 천문 계산의 차이는 1분 남짓이다. 그보다 가까운 출생은 어느 쪽인지 단정하지 않는다. */
export const TERM_TOLERANCE_MINUTES = 2

/** 절(節)이 출생일 안에 있거나(시간 모름) 출생 시각과 2분 안일 때, 절입 전과 후의 기둥. */
export interface BoundaryNote {
  reason: 'unknown-time' | 'near-term'
  /** 절 이름. 입춘이면 연주도 갈린다. */
  term: string
  /** 절입 시각. 출생 당시 한국 벽시계. */
  at: string
  /** 차트의 연·월주가 절입 전 값인지 후 값인지. */
  used: 'before' | 'after'
  before: { year: { ko: string; hanja: string }; month: { ko: string; hanja: string } }
  after: { year: { ko: string; hanja: string }; month: { ko: string; hanja: string } }
}

/**
 * 균시차를 빼고 출생지 경도만 보정한 시각(지방평균시)으로 읽으면 달라지는 기둥.
 * 시진 경계 가까이 태어나면 균시차(±16분 안팎) 하나로 시주가, 자정 가까이면 일주도 갈린다.
 * 경도만 보정하는 만세력과 기둥이 다른 까닭이다. 같은 기둥은 null이고, 둘 다 같으면 차트의 값이 null이다.
 */
export interface MeanSolarSplit {
  day: { ko: string; hanja: string } | null
  hour: { ko: string; hanja: string } | null
}

export interface Chart {
  engine: typeof ENGINE
  nickname: string
  gender: 'male' | 'female'
  timeKnown: boolean
  input: {
    calendar: 'solar' | 'lunar'
    isLeapMonth: boolean
    date: string
    time: string | null
    /** 출생지를 받지 않았으면 null이고, 진태양시 보정을 하지 않았다. */
    birthplace: { name: string; longitude: number; source: LongitudeSource } | null
  }
  options: {
    trueSolarTime: boolean
    dayBoundary: DayBoundary
    historicalClock: true
    elementCount: 'stem-plus-branch'
    yearBoundary: '입춘'
    monthBoundary: '절'
  }
  assumptions: string[]
  /**
   * assumptions 가운데 이 사람에게만 해당하는 줄(시간 모름, 날짜 이동, 건너뛴 시각, 절입 경계, 경도 대체).
   * API 응답과 화면에 그대로 나간다. 받은 날짜와 시각을 적지 않는다. 그 값은 clock, boundary.at, solarDate에 있다.
   */
  caveats: string[]
  /**
   * 단정할 수 없는 값. 비어 있으면 없다. year·month·daeun은 절입 경계(boundary)라 풀이가 '~일 수 있다'로만 말한다.
   * day·hour는 보정 방식(진태양시와 지방평균시)에 따라 갈리는 기둥이다(meanSolar). 차트는 진태양시 값이다.
   */
  uncertain: Array<'year' | 'month' | 'day' | 'hour' | 'daeun'>
  boundary: BoundaryNote | null
  /** 진태양시로 계산했을 때만 있다. 경도만 보정하면 달라지는 기둥. */
  meanSolar: MeanSolarSplit | null
  solarDate: string
  lunarDate: string
  /** 입력 벽시계를 어떤 순간과 어떤 지방시로 읽었는지. 연·월주는 instant, 일·시주는 solarTime으로 정한다. */
  clock: {
    /** 계산에 쓴 양력 벽시계. 시간을 모르면 12:00, 건너뛴 시각이면 옮긴 뒤의 값. */
    wall: string
    utcOffsetMinutes: number
    instantIso: string
    /** 일주와 시주를 정한 시각. 진태양시면 출생지 진태양시, 끄면 동경 135도 평균시. */
    solarTime: string
    /** solarTime의 날짜 − 양력 생일. 진태양시·서머타임 보정으로 자정을 넘으면 -1 또는 1. */
    dayShift: -1 | 0 | 1
    /** 표준시·서머타임 전환으로 없는 벽시계 시각이 들어와 옮겼다. */
    skippedWallClock: boolean
  }
  pillars: {
    year: PillarJson
    month: PillarJson
    day: PillarJson
    hour: PillarJson | null
  }
  /** Surface five-element counts: each present stem and branch once. Hidden stems are not included. */
  elements: Record<FiveElement, number>
  voidBranches: Array<{ ko: string; hanja: string }>
  daeun: {
    forward: boolean
    label: '순행' | '역행'
    startAge: number
    startYears: number
    startMonths: number
    startDays: number
    /**
     * age는 만 나이다. 대운수는 출생에서 절입까지의 날수 ÷ 3(년)이라, 출생 뒤 그만큼 지난 해에 대운이 든다.
     * 세는나이로 읽으면 한 해 이르다.
     */
    pillars: Array<{ age: number; ko: string; hanja: string; tenGodStem: string; tenGodBranch: string; stage: Stage }>
    activeIn2027: {
      year: number
      /** 2027 세는나이 = 2027 − 양력 출생연도 + 1. 미성년 판정에만 쓴다. */
      koreanAge: number
      /** 2027년 생일에 되는 만 나이 = 2027 − 양력 출생연도. 대운은 이 값으로 고른다. */
      age: number
      ageBasis: 'full-years-since-birth'
      /** 2027년 생일 뒤에 걸려 있는 대운. 첫 대운 전이면 null. */
      pillar: { age: number; ko: string; hanja: string } | null
      /** 2027년 생일 무렵 대운이 바뀐다. 그 전까지는 previous다. */
      changesIn2027: boolean
      previous: { age: number; ko: string; hanja: string } | null
    }
  }
  fortune2027: {
    year: number
    pillarHanja: string
    pillarKo: string
    lichun: string
    lichunIso: string
    /** 2026 대설(자월)부터 2027 소한 전까지. 달력 1월 초. */
    previousJeol: MonthSegment
    /** 소한(축월)부터 입춘 전까지. 연주는 아직 丙午. */
    beforeLichun: MonthSegment
    /** 입춘부터 다음 입춘 전까지의 12절월. */
    months: MonthSegment[]
    /** Calendar months 1–12 of 2027, split where a 절 falls inside the month. */
    calendarMonths: Array<{ month: number; segments: MonthSegment[] }>
  }
  /** 이 사람의 일간에서 본 2027 세운·월운의 십신(천간, 지지 본기). 모델이 십신을 셈하지 않게 한다. */
  tenGods2027: {
    /** 丁未(입춘 이후). */
    seun: { stem: string; branch: string }
    /** 丙午(입춘 전). 세운이다. */
    beforeLichun: { stem: string; branch: string }
    /** fortune2027.previousJeol의 월운(2026 대설부터 2027 소한 전까지의 자월). 2026년 12월 하순과 2027년 1월 초가 여기 든다. */
    previousJeol: { stem: string; branch: string }
    /** fortune2027.beforeLichun의 월운(소한부터 입춘 전까지의 축월). 2027년 1월의 대부분이다. */
    beforeLichunMonth: { stem: string; branch: string }
    /** fortune2027.months와 같은 순서의 12절월. */
    months: Array<{ term: string; hanja: string; stem: string; branch: string }>
  }
}

interface CoreRequest {
  gender?: 'male' | 'female'
  calendar: 'solar' | 'lunar'
  isLeapMonth?: boolean
  date: string
  time: string | null
  hourBranch?: HourBranch
  birthplace?: { name: string; longitude?: number }
}

/**
 * 원국(네 기둥, 표면 오행, 전제)까지의 계산. calculateChart와 calculateDailyChart가 같이 쓴다.
 * daily가 false이고 출생지가 있고 hourBranch가 없으면 예전 calculateChart의 앞부분과 같은 값을 낸다.
 */
function computeCore(request: CoreRequest, options: CalcOptions, daily: boolean) {
  const date = parseDate(request.date)
  // 시진으로 받으면 벽시계 시각은 모르는 것이다. 연·월·일주는 시간 모름과 같이 12:00으로 잡는다.
  const branch = request.hourBranch ?? null
  const clockKnown = branch === null && request.time !== null
  const clock = clockKnown ? parseTime(request.time as string) : { hour: 12, minute: 0 }
  if (request.calendar === 'solar' && request.isLeapMonth) {
    throw new ChartError('윤달은 음력에서만 지정합니다.')
  }
  const place = request.birthplace ? resolveLongitude(request.birthplace) : null
  // 출생지가 없거나 시진으로 받았으면 진태양시 보정을 하지 않는다.
  const trueSolarTime = options.trueSolarTime !== false && place !== null && branch === null
  const dayBoundary: DayBoundary = branch === null ? (options.dayBoundary ?? 'midnight') : 'midnight'

  let solar: { year: number; month: number; day: number }
  let lunar: { year: number; month: number; day: number; isLeapMonth: boolean }
  try {
    solar =
      request.calendar === 'lunar'
        ? lunarToSolar(date.year, date.month, date.day, request.isLeapMonth === true)
        : { year: date.year, month: date.month, day: date.day }
    lunar = solarToLunar(solar.year, solar.month, solar.day)
  } catch (error) {
    throw new ChartError(
      error instanceof Error ? error.message : '날짜를 읽지 못했습니다.',
      '달력에 없는 날짜입니다. 음력이면 그 달의 날수와 윤달 여부를 확인해 주세요.',
    )
  }
  // 음력 입력은 양력으로 바꾼 날을 다시 음력으로 되돌려 입력과 같은지 본다. 그 달에 없는 날, 그 해에 없는 윤달은 여기서 걸린다.
  if (request.calendar === 'lunar') {
    const leap = request.isLeapMonth === true
    if (lunar.year !== date.year || lunar.month !== date.month || lunar.day !== date.day || lunar.isLeapMonth !== leap) {
      throw new ChartError(
        `없는 음력 날짜입니다: ${request.date}${leap ? ' 윤달' : ''}`,
        '없는 음력 날짜입니다. 그 달의 날수와 윤달 여부를 확인해 주세요.',
      )
    }
  }

  assertSupportedDate(solar)

  // 표준시·서머타임 전환으로 건너뛴 벽시계 시각은 전환 전 오프셋으로 적힌 것으로 보고 같은 순간의 실제 시각으로 옮긴다.
  const entered = { ...solar, hour: clock.hour, minute: clock.minute }
  const resolved = resolveWallClock(entered)
  const wall = resolved.wall

  const birth: BirthInfo = {
    year: wall.year,
    month: wall.month,
    day: wall.day,
    hour: wall.hour,
    minute: wall.minute,
    // 일일 풀이는 대운을 쓰지 않는다. gender를 넘기지 않으면 manseryeok이 대운을 계산하지 않는다.
    gender: daily ? undefined : request.gender,
    dayBoundary,
    trueSolarTime: {
      // 135°E is the standard meridian. With equation-of-time off, this is legal clock only.
      longitude: trueSolarTime && place ? place.longitude : 135,
      applyEquationOfTime: trueSolarTime,
      applyHistoricalDst: true,
    },
  }

  let raw
  try {
    raw = calculateFourPillars(birth)
  } catch (error) {
    const message = error instanceof Error ? error.message : '사주를 계산하지 못했습니다.'
    throw new ChartError(message, '사주를 계산하지 못했습니다.')
  }

  const solarDate = ymd(solar.year, solar.month, solar.day)
  const lunarDate = `${ymd(lunar.year, lunar.month, lunar.day)}${lunar.isLeapMonth ? ' 윤달' : ''}`

  const instantMs = instantOfWallClock(wall)
  const solarOffsetMinutes = trueSolarTime && place ? place.longitude * 4 + equationOfTimeMinutes(instantMs) : 540
  const solarTime = fieldsOf(Math.floor((instantMs + solarOffsetMinutes * 60_000) / 60_000) * 60_000)
  const dayShift = Math.round(
    (Date.UTC(solarTime.year, solarTime.month - 1, solarTime.day) - Date.UTC(solar.year, solar.month - 1, solar.day)) /
      86_400_000,
  ) as -1 | 0 | 1

  const dayStemKo = raw.day.heavenlyStem
  const year = toPillar(raw.year, raw.yearString, raw.yearHanja, raw.yearElement, raw.yearYinYang, raw.tenGods.year, dayStemKo)
  const month = toPillar(raw.month, raw.monthString, raw.monthHanja, raw.monthElement, raw.monthYinYang, raw.tenGods.month, dayStemKo)
  const day = toPillar(raw.day, raw.dayString, raw.dayHanja, raw.dayElement, raw.dayYinYang, raw.tenGods.day, dayStemKo)
  const hour =
    branch !== null
      ? hourPillarOf(raw.day.heavenlyStem, branch)
      : clockKnown
        ? toPillar(raw.hour, raw.hourString, raw.hourHanja, raw.hourElement, raw.hourYinYang, raw.tenGods.hour, dayStemKo)
        : null

  const elements = emptyElements()
  for (const pillar of [year, month, day, hour]) addElements(elements, pillar)

  const meanSolar = trueSolarTime && clockKnown ? findMeanSolarSplit(birth, raw) : null

  const caveats: string[] = []
  const assumptions = [
    '연주는 입춘, 월주는 절(節) 경계로 나눈다.',
    '한국 과거 표준시와 서머타임을 항상 반영한다.',
    trueSolarTime
      ? '진태양시(출생지 경도 + 균시차)를 반영한다.'
      : '진태양시를 끄고 동경 135도 평균시로 본다.',
    dayBoundary === 'midnight'
      ? '일 경계는 자정이다.'
      : dayBoundary === 'jasi'
        ? '23시부터 다음 날 일주로 본다.'
        : '23시는 일주를 당일로 두고 시주 천간만 다음 날 일간으로 본다.',
  ]
  if (branch !== null) {
    caveats.push(
      `태어난 시각 대신 시진(${branch}시)을 받았다. 일주는 입력한 날짜 그대로 두고, 시주는 일간과 시진으로 세웠다(오서둔). 진태양시 보정을 하지 않고, 子시에도 일주를 전날이나 다음 날로 옮기지 않는다. 연주와 월주는 그날 12:00 기준이다.`,
    )
  } else if (!clockKnown) {
    caveats.push('태어난 시간을 몰라 12:00으로 연·월·일주를 잡고 시주는 비웠다.')
  }
  if (resolved.skipped) {
    caveats.push(
      '입력한 시각은 표준시·서머타임 전환으로 시계가 건너뛴 시각이다. 전환 전 시계로 적힌 것으로 보고 같은 순간의 시각으로 옮겨 읽었다.',
    )
  }
  if (clockKnown && dayShift !== 0) {
    caveats.push(
      `${trueSolarTime ? '진태양시' : '표준시'} 보정으로 태어난 시각이 자정을 넘어, 일주는 태어난 날의 ${dayShift < 0 ? '전날' : '다음 날'} 기준이다.`,
    )
  }
  if (place === null) {
    if (branch === null) caveats.push('출생지를 받지 않아 진태양시 보정을 하지 않았다.')
  } else if (place.source === 'default-seoul') {
    caveats.push('출생지 경도가 없어 서울(126.978)로 잡았다.')
  }

  const boundary = findBoundary(wall, clockKnown, birth, instantMs)
  const uncertain: Chart['uncertain'] = []
  if (boundary) {
    const yearToo = boundary.before.year.hanja !== boundary.after.year.hanja
    if (yearToo) uncertain.push('year')
    uncertain.push('month')
  }
  if (meanSolar?.day) uncertain.push('day')
  if (meanSolar?.hour) uncertain.push('hour')
  if (boundary && !daily) uncertain.push('daeun')
  if (boundary) {
    const yearToo = uncertain.includes('year')
    const side = (value: BoundaryNote['before']) =>
      `${yearToo ? `연주 ${value.year.hanja}(${value.year.ko})·` : ''}월주 ${value.month.hanja}(${value.month.ko})`
    const usedSide = boundary.used === 'before' ? boundary.before : boundary.after
    const otherSide = boundary.used === 'before' ? boundary.after : boundary.before
    const usedWord = boundary.used === 'before' ? '전' : '후'
    const otherWord = boundary.used === 'before' ? '후' : '전'
    const values = `차트는 ${boundary.term} ${usedWord} 값(${side(usedSide)})이다. ${boundary.term} ${otherWord}라면 ${side(otherSide)}${daily ? '이다.' : '이고 대운도 달라진다.'}`
    caveats.push(
      boundary.reason === 'unknown-time'
        ? `태어난 날에 ${boundary.term} 절입이 있다. ${branch !== null ? '시진만 받아' : '시간을 몰라'} 12:00으로 잡았다. ${values}`
        : `출생 시각이 ${boundary.term} 절입과 ${TERM_TOLERANCE_MINUTES}분 안이라 절입표의 오차 범위다. ${values}`,
    )
  }
  if (meanSolar) {
    const split = [
      ...(meanSolar.day ? [['일주', meanSolar.day] as const] : []),
      ...(meanSolar.hour ? [['시주', meanSolar.hour] as const] : []),
    ]
    const names = split.map(([label]) => label).join('·')
    const values = split.map(([label, value]) => `${label} ${value.hanja}(${value.ko})`).join('·')
    caveats.push(
      `${names}는 균시차까지 보정한 진태양시로 잡았다. 균시차 없이 출생지 경도만 보정하는 만세력에서는 ${values}이다.`,
    )
  }

  assumptions.push(...caveats)

  return {
    timeKnown: hour !== null,
    branch,
    place,
    trueSolarTime,
    dayBoundary,
    solar,
    wall,
    resolved,
    raw,
    solarDate,
    lunarDate,
    instantMs,
    solarTime,
    dayShift,
    pillars: { year, month, day, hour },
    elements,
    assumptions,
    caveats,
    uncertain,
    boundary,
    meanSolar,
  }
}

export function calculateChart(request: BirthRequest, options: CalcOptions = {}): Chart {
  const core = computeCore(request, options, false)
  const { place, raw, solar, wall, trueSolarTime, dayBoundary, assumptions, caveats, uncertain, boundary, meanSolar } = core
  const { solarDate, lunarDate, instantMs, solarTime, dayShift, resolved, elements } = core
  const { year, month, day, hour } = core.pillars
  const timeKnown = request.time !== null
  const luck = raw.luckPillars
  if (!luck) throw new ChartError('대운을 계산하지 못했습니다.')

  const dayStem = raw.day.heavenlyStem
  const daeunPillars = luck.pillars.map((item) => {
    const ko = `${item.pillar.heavenlyStem}${item.pillar.earthlyBranch}`
    return {
      age: item.age,
      ko,
      hanja: hanjaOfPillar(item.pillar),
      tenGodStem: getTenGod(dayStem, item.pillar.heavenlyStem),
      tenGodBranch: getBranchTenGod(dayStem, item.pillar.earthlyBranch),
      stage: stageOf(hanjaStem(dayStem) as Stem, hanjaBranch(item.pillar.earthlyBranch) as Branch),
    }
  })
  const fortune2027 = getFortune2027()
  const tenGodOf = (ko: string) => ({
    stem: getTenGod(dayStem, ko[0] as HeavenlyStem),
    branch: getBranchTenGod(dayStem, ko[1] as EarthlyBranch),
  })
  const koreanAge = FORTUNE_YEAR - solar.year + 1
  // 대운 나이는 만 나이다. 2027년 생일에 되는 나이로 고른다.
  const age2027 = FORTUNE_YEAR - solar.year
  let activeIndex = -1
  daeunPillars.forEach((item, index) => {
    if (age2027 >= item.age && age2027 < item.age + 10) activeIndex = index
  })
  const brief = (item: (typeof daeunPillars)[number] | undefined) =>
    item ? { age: item.age, ko: item.ko, hanja: item.hanja } : null
  const active = brief(daeunPillars[activeIndex])
  const changesIn2027 = active !== null && active.age === age2027
  const previous = changesIn2027 ? brief(daeunPillars[activeIndex - 1]) : null

  return {
    engine: ENGINE,
    nickname: request.nickname,
    gender: request.gender,
    timeKnown,
    input: {
      calendar: request.calendar,
      isLeapMonth: request.calendar === 'lunar' && request.isLeapMonth === true,
      date: request.date,
      time: request.time,
      birthplace:
        place && request.birthplace
          ? { name: request.birthplace.name, longitude: place.longitude, source: place.source }
          : null,
    },
    options: {
      trueSolarTime,
      dayBoundary,
      historicalClock: true,
      elementCount: 'stem-plus-branch',
      yearBoundary: '입춘',
      monthBoundary: '절',
    },
    assumptions,
    caveats,
    uncertain,
    boundary,
    meanSolar,
    solarDate,
    lunarDate,
    clock: {
      wall: formatWall(wall),
      utcOffsetMinutes: (Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute) - instantMs) / 60_000,
      instantIso: new Date(instantMs).toISOString(),
      solarTime: formatWall(solarTime),
      dayShift,
      skippedWallClock: resolved.skipped,
    },
    pillars: { year, month, day, hour },
    elements,
    voidBranches: raw.voidBranches.map((branch) => ({ ko: branch, hanja: hanjaBranch(branch) })),
    daeun: {
      forward: luck.forward,
      label: luck.forward ? '순행' : '역행',
      startAge: luck.startAge,
      startYears: luck.startYears,
      startMonths: luck.startMonths,
      startDays: luck.startDays,
      pillars: daeunPillars,
      activeIn2027: {
        year: FORTUNE_YEAR,
        koreanAge,
        age: age2027,
        ageBasis: 'full-years-since-birth',
        pillar: active,
        changesIn2027,
        previous,
      },
    },
    fortune2027,
    tenGods2027: {
      seun: tenGodOf(fortune2027.pillarKo),
      beforeLichun: tenGodOf(fortune2027.beforeLichun.yearKo),
      previousJeol: tenGodOf(fortune2027.previousJeol.pillarKo),
      beforeLichunMonth: tenGodOf(fortune2027.beforeLichun.pillarKo),
      months: fortune2027.months.map((month) => ({ term: month.term, hanja: month.pillarHanja, ...tenGodOf(month.pillarKo) })),
    },
  }
}

/** 시진(時辰)의 지지. 일일 풀이에서 태어난 시각 대신 받는다. */
export const HOUR_BRANCHES = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'] as const
export type HourBranch = (typeof HOUR_BRANCHES)[number]

/** 일일 풀이의 사람. gender, birthplace, nickname이 없어도 된다. time 대신 hourBranch를 줄 수 있고, 둘 다 있으면 hourBranch가 먼저다. */
export interface DailyBirthRequest {
  nickname?: string
  gender?: 'male' | 'female'
  calendar: 'solar' | 'lunar'
  isLeapMonth?: boolean
  date: string
  /** HH:mm, 또는 모르면 null. */
  time: string | null
  /** 시진. 있으면 time을 보지 않는다. 일주는 입력한 날짜 그대로이고 진태양시 보정이 없다. */
  hourBranch?: HourBranch
  /** 없으면 진태양시 보정을 하지 않는다. */
  birthplace?: { name: string; longitude?: number }
}

/** 일일 풀이의 차트. 원국과 전제만 있다. 대운, 2027 세운·월운은 없다(gender가 있어도 계산하지 않는다). */
export interface DailyChart {
  engine: typeof ENGINE
  nickname?: string
  gender?: 'male' | 'female'
  /** 시주가 있다(시각이나 시진을 받았다). */
  timeKnown: boolean
  input: {
    calendar: 'solar' | 'lunar'
    isLeapMonth: boolean
    date: string
    time: string | null
    hourBranch: HourBranch | null
    birthplace: { name: string; longitude: number; source: LongitudeSource } | null
  }
  options: Chart['options']
  assumptions: string[]
  caveats: string[]
  uncertain: Array<'year' | 'month' | 'day' | 'hour'>
  boundary: BoundaryNote | null
  meanSolar: MeanSolarSplit | null
  solarDate: string
  lunarDate: string
  clock: Chart['clock']
  pillars: Chart['pillars']
  elements: Chart['elements']
  voidBranches: Chart['voidBranches']
}

export function calculateDailyChart(request: DailyBirthRequest, options: CalcOptions = {}): DailyChart {
  const core = computeCore(request, options, true)
  const { place, wall } = core
  return {
    engine: ENGINE,
    ...(request.nickname === undefined ? {} : { nickname: request.nickname }),
    ...(request.gender === undefined ? {} : { gender: request.gender }),
    timeKnown: core.timeKnown,
    input: {
      calendar: request.calendar,
      isLeapMonth: request.calendar === 'lunar' && request.isLeapMonth === true,
      date: request.date,
      time: core.branch === null ? request.time : null,
      hourBranch: core.branch,
      birthplace:
        place && request.birthplace
          ? { name: request.birthplace.name, longitude: place.longitude, source: place.source }
          : null,
    },
    options: {
      trueSolarTime: core.trueSolarTime,
      dayBoundary: core.dayBoundary,
      historicalClock: true,
      elementCount: 'stem-plus-branch',
      yearBoundary: '입춘',
      monthBoundary: '절',
    },
    assumptions: core.assumptions,
    caveats: core.caveats,
    uncertain: core.uncertain.filter((key): key is DailyChart['uncertain'][number] => key !== 'daeun'),
    boundary: core.boundary,
    meanSolar: core.meanSolar,
    solarDate: core.solarDate,
    lunarDate: core.lunarDate,
    clock: {
      wall: formatWall(wall),
      utcOffsetMinutes: (Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute) - core.instantMs) / 60_000,
      instantIso: new Date(core.instantMs).toISOString(),
      solarTime: formatWall(core.solarTime),
      dayShift: core.dayShift,
      skippedWallClock: core.resolved.skipped,
    },
    pillars: core.pillars,
    elements: core.elements,
    voidBranches: core.raw.voidBranches.map((item) => ({ ko: item, hanja: hanjaBranch(item) })),
  }
}

/**
 * 오서둔(五鼠遁): 일간과 시진의 지지로 시주를 세운다.
 * 甲·己일은 甲子시, 乙·庚일은 丙子시, 丙·辛일은 戊子시, 丁·壬일은 庚子시, 戊·癸일은 壬子시에서 시작한다.
 * manseryeok이 시각으로 내는 시주와 같은 표다(test/daily.test.ts가 120칸을 견준다). 오행, 음양, 십신은 manseryeok 함수로 붙인다.
 */
function hourPillarOf(dayStem: HeavenlyStem, branchHanja: HourBranch): PillarJson {
  const branchIndex = HOUR_BRANCHES.indexOf(branchHanja)
  const stem = HEAVENLY_STEMS[((HEAVENLY_STEMS.indexOf(dayStem) % 5) * 2 + branchIndex) % 10]
  const branch = EARTHLY_BRANCHES[branchIndex]
  return toPillar(
    { heavenlyStem: stem, earthlyBranch: branch },
    `${stem}${branch}`,
    hanjaStem(stem) + hanjaBranch(branch),
    { stem: getHeavenlyStemElement(stem), branch: getEarthlyBranchElement(branch) },
    { stem: getHeavenlyStemYinYang(stem), branch: getEarthlyBranchYinYang(branch) },
    { stem: getTenGod(dayStem, stem), branch: getBranchTenGod(dayStem, branch) },
    dayStem,
  )
}

export interface TodayPillar {
  hanja: string
  ko: string
  stem: { hanja: string; ko: string; element: FiveElement }
  branch: { hanja: string; ko: string; element: FiveElement }
}

export interface Today {
  /** 그날의 일진(일주). */
  pillar: TodayPillar
  /**
   * 그날 힘이 실리는 오행 하나. 규칙: 일진 천간의 오행이다.
   * 일진을 대표하는 글자가 천간이라 그 오행을 쓴다. 지지, 지장간, 원국과의 관계는 보지 않는다. 사람과 무관하게 날짜만으로 정해진다.
   */
  element: FiveElement
}

/** 일진을 계산하는 날짜 범위(양력). 하한은 생일과 같고, 상한은 manseryeok 음력 표의 마지막 해다. */
export const DAILY_RANGE = { from: '1908-04-01', to: '2100-12-31' } as const

/** 한국 날짜 on(YYYY-MM-DD)의 일진과 그날의 오행. 자정 경계, 진태양시 없음. */
export function calculateToday(on: string): Today {
  const date = parseDate(on)
  if (!isValidSolarDate(date.year, date.month, date.day)) throw new ChartError(`없는 날짜입니다: ${on}`, '풀이할 날(on)이 달력에 없는 날짜입니다.')
  if (on < DAILY_RANGE.from || on > DAILY_RANGE.to) {
    throw new ChartError(
      `양력 ${DAILY_RANGE.from}부터 ${DAILY_RANGE.to}까지의 날짜만 계산합니다: ${on}`,
      `풀이할 날(on)은 양력 ${DAILY_RANGE.from}부터 ${DAILY_RANGE.to}까지만 계산합니다.`,
    )
  }
  let raw
  try {
    raw = calculateFourPillars({
      ...date,
      hour: 12,
      minute: 0,
      trueSolarTime: { longitude: 135, applyEquationOfTime: false, applyHistoricalDst: true },
    })
  } catch (error) {
    throw new ChartError(error instanceof Error ? error.message : '일진을 계산하지 못했습니다.', '일진을 계산하지 못했습니다.')
  }
  const { stem, branch } = toPillar(raw.day, raw.dayString, raw.dayHanja, raw.dayElement, raw.dayYinYang, raw.tenGods.day, raw.day.heavenlyStem)
  return {
    pillar: {
      hanja: raw.dayHanja,
      ko: raw.dayString,
      stem: { hanja: stem.hanja, ko: stem.ko, element: stem.element },
      branch: { hanja: branch.hanja, ko: branch.ko, element: branch.element },
    },
    element: stem.element,
  }
}

export function factLine(chart: Chart, includeSeun = true): string {
  const hour = chart.pillars.hour
    ? `${chart.pillars.hour.hanja}(${chart.pillars.hour.ko})`
    : '없음'
  const base = factBase(`${chart.nickname} 사주`, chart, hour)
  if (!includeSeun) return base
  const seun = chart.fortune2027
  return `${base} | 2027세운 ${seun.pillarHanja}(${seun.pillarKo})`
}

function factBase(head: string, chart: Pick<Chart, 'pillars' | 'elements'>, hour: string): string {
  const elements = chart.elements
  return [
    head,
    `연주 ${chart.pillars.year.hanja}(${chart.pillars.year.ko})`,
    `월주 ${chart.pillars.month.hanja}(${chart.pillars.month.ko})`,
    `일주 ${chart.pillars.day.hanja}(${chart.pillars.day.ko})`,
    `시주 ${hour}`,
    `| 오행 목 ${elements.목} 화 ${elements.화} 토 ${elements.토} 금 ${elements.금} 수 ${elements.수}`,
  ].join(' ')
}

/** 일일 풀이의 사실 줄. 닉네임이 없으면 '사주'로 시작한다(이름을 지어내지 않는다). 세운은 붙이지 않는다. */
export function dailyFactLine(chart: DailyChart): string {
  const hour = chart.pillars.hour ? `${chart.pillars.hour.hanja}(${chart.pillars.hour.ko})` : '없음'
  return factBase(chart.nickname ? `${chart.nickname} 사주` : '사주', chart, hour)
}

export function allowedHanja(charts: Chart[]): Set<string> {
  const allowed = new Set<string>()
  for (const chart of charts) {
    for (const pillar of [chart.pillars.year, chart.pillars.month, chart.pillars.day, chart.pillars.hour]) {
      if (pillar) allowed.add(pillar.hanja)
    }
    for (const item of chart.daeun.pillars) allowed.add(item.hanja)
    allowed.add(chart.fortune2027.pillarHanja)
    if (chart.boundary) {
      for (const side of [chart.boundary.before, chart.boundary.after]) {
        allowed.add(side.year.hanja)
        allowed.add(side.month.hanja)
      }
    }
    for (const segment of [chart.fortune2027.previousJeol, chart.fortune2027.beforeLichun]) {
      allowed.add(segment.yearHanja)
      allowed.add(segment.pillarHanja)
    }
    for (const month of chart.fortune2027.months) {
      allowed.add(month.yearHanja)
      allowed.add(month.pillarHanja)
    }
  }
  return allowed
}

/**
 * 출생일(시간 모름) 또는 출생 시각 ±2분 안에 절(節)이 있으면 그 절과 전후 기둥을 돌려준다.
 * 기둥은 같은 옵션으로 manseryeok을 두 번 더 불러 얻는다. 여기서 간지를 만들지 않는다.
 */
function findBoundary(wall: WallClock, timeKnown: boolean, birth: BirthInfo, instantMs: number): BoundaryNote | null {
  const [first, last] = timeKnown
    ? [addMinutes(wall, -TERM_TOLERANCE_MINUTES), addMinutes(wall, TERM_TOLERANCE_MINUTES)]
    : [
        { ...wall, hour: 0, minute: 0 },
        { ...wall, hour: 23, minute: 59 },
      ]
  const probe = (at: WallClock) =>
    calculateFourPillars({ ...birth, year: at.year, month: at.month, day: at.day, hour: at.hour, minute: at.minute })
  const before = probe(first)
  const after = probe(last)
  if (before.yearHanja === after.yearHanja && before.monthHanja === after.monthHanja) return null

  const fromMs = instantOfWallClock(first)
  const untilMs = instantOfWallClock(last)
  let term: { name: string; ms: number } | null = null
  for (const year of [wall.year - 1, wall.year, wall.year + 1]) {
    for (let index = 0; index < 24; index += 2) {
      const found = getSolarTerm(year, index)
      const ms = found.date.getTime()
      if (ms > fromMs && ms <= untilMs) term = { name: found.name, ms }
    }
  }
  if (!term) return null
  const side = (value: typeof before) => ({
    year: { ko: value.yearString, hanja: value.yearHanja },
    month: { ko: value.monthString, hanja: value.monthHanja },
  })
  return {
    reason: timeKnown ? 'near-term' : 'unknown-time',
    term: term.name,
    at: formatWall(fieldsOf(term.ms + koreaOffsetMinutes(wall) * 60_000)),
    used: instantMs < term.ms ? 'before' : 'after',
    before: side(before),
    after: side(after),
  }
}

/**
 * 같은 순간을 균시차 없이(출생지 경도만 보정) 다시 읽어 일주·시주를 견준다. 간지는 manseryeok이 만든다.
 * 대운은 출생 순간으로 정하므로 보정 방식과 상관없다. gender를 빼 대운을 계산하지 않는다.
 */
function findMeanSolarSplit(birth: BirthInfo, raw: ReturnType<typeof calculateFourPillars>): MeanSolarSplit | null {
  const mean = calculateFourPillars({
    ...birth,
    gender: undefined,
    trueSolarTime: { ...birth.trueSolarTime!, applyEquationOfTime: false },
  })
  const day = mean.dayHanja === raw.dayHanja ? null : { ko: mean.dayString, hanja: mean.dayHanja }
  const hour = mean.hourHanja === raw.hourHanja ? null : { ko: mean.hourString, hanja: mean.hourHanja }
  return day || hour ? { day, hour } : null
}

let fortuneCache: Chart['fortune2027'] | null = null

function getFortune2027(): Chart['fortune2027'] {
  if (!fortuneCache) fortuneCache = buildFortune2027()
  return fortuneCache
}

function buildFortune2027(): Chart['fortune2027'] {
  const ranges: Array<{ startMs: number; endMs: number; term: string }> = []
  const starts = SAJU_MONTHS.map((month) => ({
    ...month,
    startMs: getSolarTerm(FORTUNE_YEAR + month.yearOffset, month.index).date.getTime(),
  }))
  const nextLichun = getSolarTerm(FORTUNE_YEAR + 1, 2).date.getTime()
  for (let i = 0; i < starts.length; i++) {
    const endMs = i + 1 < starts.length ? starts[i + 1].startMs : nextLichun
    ranges.push({ startMs: starts[i].startMs, endMs, term: starts[i].term })
  }

  const months = ranges.map((range) => segmentFromRange(range.startMs, range.endMs, range.term))
  const yearHanja = months[0]?.yearHanja
  const yearKo = months[0]?.yearKo
  if (yearHanja !== '丁未' || !yearKo) {
    throw new ChartError(`2027 세운 간지가 丁未가 아닙니다: ${yearHanja ?? '없음'}`)
  }
  for (const month of months) {
    if (month.yearHanja !== '丁未') {
      throw new ChartError(`${month.term} 월의 연주가 丁未가 아닙니다: ${month.yearHanja}`)
    }
  }

  const daeseol = getSolarTerm(FORTUNE_YEAR - 1, 22).date.getTime()
  const sohan = getSolarTerm(FORTUNE_YEAR, 0).date.getTime()
  const lichunMs = starts[0].startMs
  const previousJeol = segmentFromRange(daeseol, sohan, '대설')
  const before = segmentFromRange(sohan, lichunMs, '소한')
  if (previousJeol.yearHanja !== '丙午' || before.yearHanja !== '丙午') {
    throw new ChartError('2027 입춘 이전 연주가 丙午가 아닙니다.')
  }

  const calendarMonths = []
  for (let month = 1; month <= 12; month++) {
    const from = Date.UTC(FORTUNE_YEAR, month - 1, 1) - KST_OFFSET_MS
    const until = Date.UTC(FORTUNE_YEAR, month, 1) - KST_OFFSET_MS
    const segments: MonthSegment[] = []
    const candidates = [previousJeol, before, ...months]
    for (const candidate of candidates) {
      const start = Date.parse(candidate.fromIso)
      const end = Date.parse(candidate.untilIso)
      const overlapStart = Math.max(start, from)
      const overlapEnd = Math.min(end, until)
      if (overlapStart < overlapEnd) {
        segments.push({
          ...candidate,
          from: formatKst(overlapStart),
          until: formatKst(overlapEnd),
          fromIso: new Date(overlapStart).toISOString(),
          untilIso: new Date(overlapEnd).toISOString(),
        })
      }
    }
    calendarMonths.push({ month, segments })
  }

  return {
    year: FORTUNE_YEAR,
    pillarHanja: yearHanja,
    pillarKo: yearKo,
    lichun: formatKst(lichunMs),
    lichunIso: new Date(lichunMs).toISOString(),
    previousJeol,
    beforeLichun: before,
    months,
    calendarMonths,
  }
}

function segmentFromRange(startMs: number, endMs: number, term: string): MonthSegment {
  const sample = kstFields(startMs + 2 * 60 * 1000)
  const sampled = calculateFourPillars({
    ...sample,
    gender: 'female',
    trueSolarTime: { longitude: 135, applyEquationOfTime: false, applyHistoricalDst: true },
  })
  return {
    yearHanja: sampled.yearHanja,
    yearKo: sampled.yearString,
    pillarHanja: sampled.monthHanja,
    pillarKo: sampled.monthString,
    term,
    from: formatKst(startMs),
    until: formatKst(endMs),
    fromIso: new Date(startMs).toISOString(),
    untilIso: new Date(endMs).toISOString(),
  }
}

function toPillar(
  pillar: Pillar,
  ko: string,
  hanja: string,
  element: { stem: FiveElement; branch: FiveElement },
  yinYang: { stem: '양' | '음'; branch: '양' | '음' },
  tenGod: { stem: string; branch: string },
  dayStem: HeavenlyStem,
): PillarJson {
  return {
    ko,
    hanja,
    stem: {
      ko: pillar.heavenlyStem,
      hanja: hanjaStem(pillar.heavenlyStem),
      element: element.stem,
      yinYang: yinYang.stem,
    },
    branch: {
      ko: pillar.earthlyBranch,
      hanja: hanjaBranch(pillar.earthlyBranch),
      element: element.branch,
      yinYang: yinYang.branch,
    },
    tenGod: { stem: tenGod.stem, branch: tenGod.branch },
    stage: stageOf(hanjaStem(dayStem) as Stem, hanjaBranch(pillar.earthlyBranch) as Branch),
  }
}

function addElements(target: Record<FiveElement, number>, pillar: PillarJson | null) {
  if (!pillar) return
  target[pillar.stem.element] += 1
  target[pillar.branch.element] += 1
}

function emptyElements(): Record<FiveElement, number> {
  return { 목: 0, 화: 0, 토: 0, 금: 0, 수: 0 }
}

function hanjaStem(ko: HeavenlyStem): string {
  return HEAVENLY_STEMS_HANJA[HEAVENLY_STEMS.indexOf(ko)]
}

function hanjaBranch(ko: EarthlyBranch): string {
  return EARTHLY_BRANCHES_HANJA[EARTHLY_BRANCHES.indexOf(ko)]
}

function hanjaOfPillar(pillar: Pillar): string {
  return hanjaStem(pillar.heavenlyStem) + hanjaBranch(pillar.earthlyBranch)
}

/** 양력 1908-04-01(표준시 시행)부터 FORTUNE_YEAR 12월 31일까지. 음력 입력은 양력으로 바꾼 날짜로 본다. */
export const SUPPORTED_RANGE = {
  from: ymd(STANDARD_TIME_START.year, STANDARD_TIME_START.month, STANDARD_TIME_START.day),
  to: ymd(FORTUNE_YEAR, 12, 31),
} as const

function assertSupportedDate(solar: { year: number; month: number; day: number }): void {
  const value = ymd(solar.year, solar.month, solar.day)
  if (value < SUPPORTED_RANGE.from || value > SUPPORTED_RANGE.to) {
    const range = `양력 ${SUPPORTED_RANGE.from}부터 ${SUPPORTED_RANGE.to}까지의 생일만 계산합니다`
    throw new ChartError(`${range}: ${value}`, `${range}.`)
  }
}

function parseDate(value: string): { year: number; month: number; day: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) throw new ChartError('날짜는 YYYY-MM-DD 형식이어야 합니다.')
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) }
}

function parseTime(value: string): { hour: number; minute: number } {
  const match = /^(\d{2}):(\d{2})$/.exec(value)
  if (!match) throw new ChartError('시간은 HH:mm 형식이어야 합니다.')
  const hour = Number(match[1])
  const minute = Number(match[2])
  if (hour > 23 || minute > 59) throw new ChartError('시간은 00:00부터 23:59까지입니다.')
  return { hour, minute }
}

function ymd(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/** 2027–2028년의 한국 벽시계(UTC+9). 벽시계 필드와 표기는 clock.ts의 것을 쓴다. */
function kstFields(ms: number): WallClock {
  return fieldsOf(ms + KST_OFFSET_MS)
}

function formatKst(ms: number): string {
  return formatWall(kstFields(ms))
}

export function elementTotal(chart: Chart): number {
  return ELEMENTS.reduce((sum, element) => sum + chart.elements[element], 0)
}
