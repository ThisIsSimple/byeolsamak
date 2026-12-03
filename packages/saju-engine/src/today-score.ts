/**
 * 오늘의 운세 점수. 모델이 매기지 않는다. 원국과 그날의 일진(그리고 월운 천간)만으로 정해지는 함수라
 * 같은 계산을 다른 날짜에 하면 그날의 점수가 나온다(그래프의 전날·다음 날).
 * 규칙과 가중치는 docs/today-score.md. 가중치를 바꾸면 CALC_VERSION을 올린다.
 */
import { calculateFourPillars, isValidSolarDate, type FiveElement } from 'manseryeok'
import { ChartError, DAILY_RANGE, type Chart, type DailyChart } from './chart.js'
import { POSITIONS, relationsWith, strengthOf, type Position, type Relation, type Strength } from './manse.js'
import {
  ACADEMY,
  BRANCHES,
  BRANCH_ELEMENT,
  BRANCH_KO,
  ELEMENTS,
  LITERARY,
  SINSAL12,
  SLOT_BRANCHES,
  STEMS,
  STEM_CLASH,
  STEM_COMBINE,
  STEM_ELEMENT,
  STEM_KO,
  STRONG_STAGES,
  WEAK_STAGES,
  groupOf,
  hourStemOf,
  keyOf,
  sinsal12Of,
  stageOf,
  type Branch,
  type Stage,
  type Stem,
  type TenGodGroup,
} from './tables.js'

type Natal = Pick<Chart | DailyChart, 'pillars' | 'elements'>

export const AREA_IDS = ['wealth', 'love', 'work', 'health', 'study'] as const
export const MINOR_AREA_IDS = ['wealth', 'friends', 'family', 'health', 'study'] as const
export type AreaId = (typeof AREA_IDS)[number] | (typeof MINOR_AREA_IDS)[number]
export const AREA_TITLES: Record<AreaId, string> = {
  wealth: '재물운',
  love: '연애운',
  work: '사업운',
  health: '건강운',
  study: '학업운',
  friends: '친구운',
  family: '가족운',
}
export const SLOT_IDS = ['morning', 'afternoon', 'night'] as const
export type SlotId = (typeof SLOT_IDS)[number]
export const SLOT_TITLES: Record<SlotId, string> = { morning: '오전', afternoon: '오후', night: '밤' }

export interface ScoreFactor {
  /** 근거 한 줄. 예: '일진 천간 壬은 편재(재성), 신강이라 돕는 기운'. */
  label: string
  delta: number
}

export interface FortunePillar {
  hanja: string
  ko: string
}

export interface TodayScore {
  on: string
  pillar: FortunePillar
  /** 그날의 월운(절월) 기둥. */
  month: FortunePillar
  total: number
  factors: ScoreFactor[]
  areas: Array<{ id: AreaId; title: string; score: number; factors: ScoreFactor[] }>
  slots: Array<{ id: SlotId; title: string; score: number; pillars: FortunePillar[] }>
  /** on의 이틀 전부터 이틀 뒤까지 다섯 날의 총점. */
  trend: Array<{ offset: -2 | -1 | 0 | 1 | 2; on: string; pillar: FortunePillar; total: number }>
  /** 그날 돕는 오행. 행운의 색·방향·숫자는 이 오행에서 고른다. */
  luckyElement: FiveElement
  strength: Pick<Strength, 'score' | 'label' | 'favorable' | 'unfavorable'>
}

export interface FortuneOptions {
  /** 없으면 연애운의 이성 십성을 재성·관성 둘 다로 본다. */
  gender?: 'male' | 'female'
  /** 세는나이 15세 미만. 연애운·사업운 대신 친구운·가족운이다. */
  minor?: boolean
}

const clamp = (value: number) => Math.max(30, Math.min(98, Math.round(value)))
const POSITION_WEIGHT: Record<Position, number> = { day: 1, month: 0.7, year: 0.5, hour: 0.5 }
const POSITION_WORD: Record<Position, string> = { year: '연지', month: '월지', day: '일지', hour: '시지' }
const STEM_POSITION: Record<Position, string> = { year: '연간', month: '월간', day: '일간', hour: '시간' }
const RELATION_DELTA: Partial<Record<Relation['kind'], number>> = { 육합: 6, 반합: 4, 방합: 2, 삼합: 6, 충: -10, 형: -5, 파: -3, 해: -3, 원진: -3 }

/** 한국 날짜 on의 일진과 월운(절월) 기둥. 정오 기준, 진태양시 없음. */
function dayPillarsOf(on: string): { day: string; month: string } {
  const [year, month, day] = on.split('-').map(Number)
  if (!isValidSolarDate(year, month, day) || on < DAILY_RANGE.from || on > DAILY_RANGE.to) {
    throw new ChartError(`범위 밖이거나 없는 날짜입니다: ${on}`, `날짜(on)는 양력 ${DAILY_RANGE.from}부터 ${DAILY_RANGE.to}까지입니다.`)
  }
  const raw = calculateFourPillars({ year, month, day, hour: 12, minute: 0, trueSolarTime: { longitude: 135, applyEquationOfTime: false, applyHistoricalDst: true } })
  return { day: raw.dayHanja, month: raw.monthHanja }
}

export function addDays(on: string, days: number): string {
  const [year, month, day] = on.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day + days))
  return date.toISOString().slice(0, 10)
}

/** 받침에 맞는 조사. 한자 간지는 한글 읽기로 본다. pair는 '은/는', '이/가', '과/와', '을/를'. */
function josa(word: string, pair: '은/는' | '이/가' | '과/와' | '을/를'): string {
  const last = word.at(-1) ?? ''
  const reading = STEM_KO[last as Stem] ?? BRANCH_KO[last as Branch] ?? last
  const code = reading.charCodeAt(0) - 0xac00
  const batchim = code >= 0 && code <= 11171 && code % 28 !== 0
  const [withBatchim, without] = pair.split('/')
  return `${word}${batchim ? withBatchim : without}`
}

const ko = (hanja: string): FortunePillar => ({ hanja, ko: `${STEM_KO[hanja[0] as Stem]}${BRANCH_KO[hanja[1] as Branch]}` })

interface Context {
  natal: Natal
  dayStem: Stem
  dayElement: FiveElement
  yearBranch: Branch
  dayBranch: Branch
  strength: Strength
  favorable: Set<TenGodGroup>
  unfavorable: Set<TenGodGroup>
}

function contextOf(natal: Natal): Context {
  const strength = strengthOf(natal)
  const dayStem = natal.pillars.day.stem.hanja as Stem
  return {
    natal,
    dayStem,
    dayElement: STEM_ELEMENT[dayStem],
    yearBranch: natal.pillars.year.branch.hanja as Branch,
    dayBranch: natal.pillars.day.branch.hanja as Branch,
    strength,
    favorable: new Set(strength.favorable),
    unfavorable: new Set(strength.unfavorable),
  }
}

interface Reading {
  sum: number
  factors: ScoreFactor[]
  stemGroup: TenGodGroup
  branchGroup: TenGodGroup
  relations: Relation[]
  stage: Stage
}

/** 한 기둥(일진이나 시진)이 원국에 주는 점수의 몫. 60에 더하는 값이다. */
function readPillar(ctx: Context, stem: Stem, branch: Branch, what: string): Reading {
  const factors: ScoreFactor[] = []
  const add = (label: string, delta: number) => {
    if (delta !== 0) factors.push({ label, delta: Math.round(delta * 10) / 10 })
  }
  const stemGroup = groupOf(ctx.dayElement, STEM_ELEMENT[stem])
  const branchGroup = groupOf(ctx.dayElement, BRANCH_ELEMENT[branch])
  const tone = (group: TenGodGroup) => (ctx.favorable.has(group) ? '돕는 기운' : ctx.unfavorable.has(group) ? '덜어야 할 기운' : '보통')
  add(`${what} 천간 ${josa(stem, '은/는')} ${stemGroup}, ${ctx.strength.label}에 ${tone(stemGroup)}`, ctx.favorable.has(stemGroup) ? 10 : ctx.unfavorable.has(stemGroup) ? -6 : 0)
  add(`${what} 지지 ${josa(branch, '은/는')} ${branchGroup}, ${ctx.strength.label}에 ${tone(branchGroup)}`, ctx.favorable.has(branchGroup) ? 8 : ctx.unfavorable.has(branchGroup) ? -5 : 0)

  const relations = relationsWith(ctx.natal, branch)
  for (const relation of relations) {
    const base = RELATION_DELTA[relation.kind] ?? 0
    if (relation.kind === '삼합') {
      add(`${what} 지지 ${josa(branch, '이/가')} 원국과 ${relation.chars.join('')} 삼합을 이룸`, base)
      continue
    }
    const position = relation.positions[0]
    add(`${what} 지지 ${josa(branch, '과/와')} ${POSITION_WORD[position]} ${relation.chars[0]}의 ${relation.kind}`, base * POSITION_WEIGHT[position])
  }
  const stemKey = keyOf(stem, ctx.dayStem)
  if (STEM_COMBINE[stemKey]) add(`${what} 천간 ${josa(stem, '과/와')} 일간 ${ctx.dayStem}의 천간합`, 4)
  if (STEM_CLASH.has(stemKey)) add(`${what} 천간 ${josa(stem, '과/와')} 일간 ${ctx.dayStem}의 천간충`, -6)
  for (const position of POSITIONS) {
    if (position === 'day' || !ctx.natal.pillars[position]) continue
    const other = ctx.natal.pillars[position]!.stem.hanja as Stem
    const key = keyOf(stem, other)
    if (STEM_COMBINE[key]) add(`${what} 천간 ${josa(stem, '과/와')} ${STEM_POSITION[position]} ${other}의 천간합`, 2)
    if (STEM_CLASH.has(key)) add(`${what} 천간 ${josa(stem, '과/와')} ${STEM_POSITION[position]} ${other}의 천간충`, -3)
  }
  const stage = stageOf(ctx.dayStem, branch)
  add(`일간 ${josa(ctx.dayStem, '이/가')} ${what} 지지 ${branch}에서 ${stage}`, STRONG_STAGES.has(stage) ? 4 : WEAK_STAGES.has(stage) ? -4 : 0)
  for (const [element, where] of [[STEM_ELEMENT[stem], '천간'], [BRANCH_ELEMENT[branch], '지지']] as const) {
    if ((ctx.natal.elements[element] ?? 0) === 0 && ctx.favorable.has(groupOf(ctx.dayElement, element))) {
      add(`원국에 없는 ${josa(element, '을/를')} ${what} ${josa(where, '이/가')} 채움`, 3)
    }
  }
  return { sum: factors.reduce((sum, factor) => sum + factor.delta, 0), factors, stemGroup, branchGroup, relations, stage }
}

function dayTotal(ctx: Context, dayHanja: string, monthHanja: string): { total: number; factors: ScoreFactor[]; reading: Reading } {
  const reading = readPillar(ctx, dayHanja[0] as Stem, dayHanja[1] as Branch, '일진')
  const factors = [...reading.factors]
  const monthStem = monthHanja[0] as Stem
  const monthGroup = groupOf(ctx.dayElement, STEM_ELEMENT[monthStem])
  const monthDelta = ctx.favorable.has(monthGroup) ? 2 : ctx.unfavorable.has(monthGroup) ? -2 : 0
  if (monthDelta !== 0) factors.push({ label: `월운 천간 ${josa(monthStem, '은/는')} ${monthGroup}`, delta: monthDelta })
  return { total: clamp(60 + factors.reduce((sum, factor) => sum + factor.delta, 0)), factors, reading }
}

function areaScores(ctx: Context, total: number, reading: Reading, branch: Branch, options: FortuneOptions) {
  const groups = [reading.stemGroup, reading.branchGroup]
  const has = (group: TenGodGroup) => groups.includes(group)
  const hit = (kind: Relation['kind'], position: Position) => reading.relations.some((relation) => relation.kind === kind && relation.positions[0] === position)
  const strong = STRONG_STAGES.has(reading.stage)
  const weak = WEAK_STAGES.has(reading.stage)
  const peach = sinsal12Of(ctx.yearBranch, branch) === SINSAL12[4] || sinsal12Of(ctx.dayBranch, branch) === SINSAL12[4]
  const learned = branch === LITERARY[ctx.dayStem] || branch === ACADEMY[ctx.dayStem]
  const anyPunish = reading.relations.some((relation) => relation.kind === '형')

  const area = (id: AreaId, parts: Array<[boolean, string, number]>) => {
    const factors = parts.filter(([when]) => when).map(([, label, delta]) => ({ label, delta }))
    return { id, title: AREA_TITLES[id], score: clamp(total + factors.reduce((sum, factor) => sum + factor.delta, 0)), factors }
  }
  const partner: TenGodGroup[] = options.gender === 'male' ? ['재성'] : options.gender === 'female' ? ['관성'] : ['재성', '관성']
  const wealth = area('wealth', [
    [has('재성'), '재성이 드는 날', ctx.favorable.has('재성') ? 8 : 3],
    [has('식상'), '식상이 재성을 낳는 날', 3],
    [has('비겁') && !ctx.favorable.has('비겁'), '비겁이 재성을 나누는 날', -5],
    [hit('충', 'day') || hit('충', 'month'), '일지나 월지와 충', -3],
  ])
  const health = area('health', [
    [strong, `일간이 ${reading.stage}에 있음`, 5],
    [weak, `일간이 ${reading.stage}에 있음`, -6],
    [hit('충', 'day'), '일지와 충', -6],
    [anyPunish, '원국과 형', -4],
  ])
  const study = area('study', [
    [has('인성'), '인성이 드는 날', 8],
    [learned, '문창·학당 자리의 지지', 5],
    [has('식상'), '식상이 드는 날', 2],
    [hit('충', 'month') || hit('충', 'year'), '월지나 연지와 충', -3],
  ])
  if (options.minor) {
    const friends = area('friends', [
      [has('비겁'), '비겁(또래)이 드는 날', 6],
      [hit('육합', 'day') || hit('반합', 'day'), '일지와 합', 4],
      [hit('충', 'day') || hit('원진', 'day'), '일지와 충·원진', -6],
    ])
    const family = area('family', [
      [has('인성'), '인성(돌봐 주는 기운)이 드는 날', 6],
      [hit('육합', 'month') || hit('육합', 'year') || hit('반합', 'month') || hit('반합', 'year'), '월지나 연지와 합', 4],
      [hit('충', 'month') || hit('충', 'year'), '월지나 연지와 충', -5],
    ])
    return [wealth, friends, family, health, study]
  }
  const love = area('love', [
    [partner.some(has), `${partner.join('·')}(이성의 자리)이 드는 날`, 8],
    [peach, '연살(도화) 자리의 지지', 5],
    [hit('육합', 'day'), '일지(배우자 자리)와 육합', 5],
    [hit('충', 'day'), '일지(배우자 자리)와 충', -8],
    [hit('원진', 'day'), '일지와 원진', -4],
  ])
  const work = area('work', [
    [has('관성'), '관성(맡은 자리)이 드는 날', ctx.favorable.has('관성') ? 6 : 2],
    [has('식상'), '식상(해내는 힘)이 드는 날', 4],
    [has('재성'), '재성이 드는 날', 2],
    [hit('충', 'month'), '월지(일터 자리)와 충', -6],
    [strong, `일간이 ${reading.stage}에 있음`, 3],
  ])
  return [wealth, love, work, health, study]
}

function luckyElementOf(ctx: Context, dayHanja: string): FiveElement {
  const index = STEMS.indexOf(dayHanja[0] as Stem) * 12 + BRANCHES.indexOf(dayHanja[1] as Branch)
  const candidates = ELEMENTS.filter((element) => ctx.favorable.has(groupOf(ctx.dayElement, element))).sort(
    (a, b) => (ctx.natal.elements[a] ?? 0) - (ctx.natal.elements[b] ?? 0) || ELEMENTS.indexOf(a) - ELEMENTS.indexOf(b),
  )
  if (candidates.length === 0) {
    return [...ELEMENTS].sort((a, b) => (ctx.natal.elements[a] ?? 0) - (ctx.natal.elements[b] ?? 0))[0]
  }
  return candidates[index % candidates.length]
}

/** 오늘의 운세 점수. on은 한국 날짜(YYYY-MM-DD). 앞뒤 이틀도 같은 함수로 계산한다. */
export function calculateTodayScore(natal: Natal, on: string, options: FortuneOptions = {}): TodayScore {
  const ctx = contextOf(natal)
  const today = dayPillarsOf(on)
  const { total, factors, reading } = dayTotal(ctx, today.day, today.month)
  const dayStem = today.day[0] as Stem
  const slots = SLOT_IDS.map((id) => {
    const pillars = SLOT_BRANCHES[id].map((branch) => `${hourStemOf(dayStem, branch)}${branch}`)
    const average = pillars.reduce((sum, hanja) => sum + 60 + readPillar(ctx, hanja[0] as Stem, hanja[1] as Branch, '시진').sum, 0) / pillars.length
    return { id, title: SLOT_TITLES[id], score: clamp(total * 0.5 + average * 0.5), pillars: pillars.map(ko) }
  })
  // 계산 범위의 맨 끝 날이면 범위 밖의 이웃 날은 뺀다.
  const trend = ([-2, -1, 0, 1, 2] as const).flatMap((offset): TodayScore['trend'] => {
    if (offset === 0) return [{ offset, on, pillar: ko(today.day), total }]
    const date = addDays(on, offset)
    if (date < DAILY_RANGE.from || date > DAILY_RANGE.to) return []
    const pillars = dayPillarsOf(date)
    return [{ offset, on: date, pillar: ko(pillars.day), total: dayTotal(ctx, pillars.day, pillars.month).total }]
  })
  return {
    on,
    pillar: ko(today.day),
    month: ko(today.month),
    total,
    factors,
    areas: areaScores(ctx, total, reading, today.day[1] as Branch, options),
    slots,
    trend,
    luckyElement: luckyElementOf(ctx, today.day),
    strength: { score: ctx.strength.score, label: ctx.strength.label, favorable: ctx.strength.favorable, unfavorable: ctx.strength.unfavorable },
  }
}
