/**
 * 만세력. calculateChart()가 만든 원국에서 지장간, 12운성, 12신살, 관계, 신살·길성, 오행·십성 비율,
 * 신강신약, 대운·세운·월운을 더한다. 간지는 manseryeok이 만들고 여기는 표를 찾을 뿐이다.
 * 규칙과 학파 선택은 docs/manse.md. 받은 날짜·시각·출생지와 나이를 되짚을 값은 싣지 않는다(대운은 나이만).
 */
import { calculateFourPillars, getSolarTerm, type FiveElement } from 'manseryeok'
import { ChartError, type Chart, type DailyChart, type PillarJson } from './chart.js'
import { fieldsOf } from './clock.js'
import {
  ACADEMY,
  BLADE,
  BRANCH_ANIMAL,
  BRANCH_ELEMENT,
  BRANCH_KO,
  BRANCH_MAIN_STEM,
  BRANCHES,
  BREAK,
  CLASH,
  DIRECTIONS,
  ELEMENTS,
  ELEMENT_COLOR_WORD,
  GOLDEN_CARRIAGE,
  GROUP_OF_TEN_GOD,
  HARM,
  HIDDEN_STEMS,
  KUIGANG,
  LITERARY,
  MUSIC,
  NEEDLE_BRANCHES,
  NEEDLE_STEMS,
  NOBLE,
  PEAK,
  PROSPERITY,
  PUNISH,
  RED_FLAME,
  RESENT,
  SCALD,
  SIX_COMBINE,
  STEM_CLASH,
  STEM_COMBINE,
  STEM_ELEMENT,
  STEM_KO,
  STEMS,
  TAIJI,
  TEN_GOD_GROUPS,
  TRINES,
  WHITE_TIGER,
  generates,
  groupOf,
  keyOf,
  sinsal12Of,
  stageOf,
  tenGodOf,
  type Branch,
  type Sinsal12,
  type Stage,
  type Stem,
  type TenGodGroup,
} from './tables.js'

export type Position = 'year' | 'month' | 'day' | 'hour'
export const POSITIONS: Position[] = ['year', 'month', 'day', 'hour']
export const POSITION_KO: Record<Position, string> = { year: '연', month: '월', day: '일', hour: '시' }
export type Layer = 'stem' | 'branch'
type Natal = Pick<Chart | DailyChart, 'pillars' | 'elements'>

export interface ManseChar {
  hanja: string
  ko: string
  element: FiveElement
  yinYang: '양' | '음'
  /** 일간에서 본 십성. 일간 자리는 '일간'. */
  tenGod: string
}

export interface MansePillar {
  hanja: string
  ko: string
  stem: ManseChar
  branch: ManseChar
  /** 지장간(여기·중기·정기 순). 십성은 일간에서 본 값. */
  hiddenStems: Array<{ hanja: string; ko: string; element: FiveElement; tenGod: string }>
  /** 일간 기준 12운성. */
  stage: Stage
  /** 연지 기준 12신살. */
  sinsal12: Sinsal12
  /** 일주 기준 공망에 드는 지지인가. */
  void: boolean
}

export type RelationKind = '천간합' | '천간충' | '육합' | '삼합' | '반합' | '방합' | '충' | '형' | '파' | '해' | '원진'

export interface Relation {
  kind: RelationKind
  layer: Layer
  /** 관계를 이루는 자리. 순서는 연·월·일·시. */
  positions: Position[]
  /** 그 자리의 글자(한자). */
  chars: string[]
  /** 합이 만드는 오행(천간합, 삼합, 반합, 방합). */
  element?: FiveElement
  /** 이 관계를 찾은 규칙 한 줄. 예: '寅午戌 화국 삼합에서 왕지 午가 든 두 글자'. */
  rule: string
}

export interface SinsalMark {
  name: string
  position: Position
  /** 글자에 붙으면 stem·branch, 기둥 전체에 붙으면 pillar(괴강, 백호). */
  layer: Layer | 'pillar'
  hanja: string
  /** 근거. 예: '일간 戊 기준', '일지 午 기준', '기둥 庚辰'. */
  basis: string
}

export type ElementLevel = '없음' | '부족' | '적당' | '많음' | '과다'

export interface StrengthFactor {
  position: Position
  layer: Layer
  hanja: string
  element: FiveElement
  group: TenGodGroup
  /** 일간을 돕는 글자(비겁·인성)인가. */
  helps: boolean
  weight: number
}

export type StrengthLabel = '극신약' | '신약' | '중화' | '신강' | '극신강'

export interface Strength {
  /** 0~100. 돕는 글자의 자리 무게를 더한 값. 시간을 모르면 있는 자리만으로 100에 맞춘다. */
  score: number
  label: StrengthLabel
  factors: StrengthFactor[]
  /** 억부로 본 돕는 갈래와 덜어야 할 갈래. 중화면 적은 오행의 갈래가 돕는 쪽이다. */
  favorable: TenGodGroup[]
  unfavorable: TenGodGroup[]
}

export interface LuckCell {
  hanja: string
  ko: string
  tenGodStem: string
  tenGodBranch: string
  stage: Stage
}

export interface Manse {
  profile: {
    /** 일간의 오행. */
    dayElement: FiveElement
    /** 일간 오행의 색 + 일지의 띠. */
    iljuAnimal: { name: string; color: string; animal: string }
    /** 타고난 성향: 월지 본기의 십성(격국 자리). */
    nature: { tenGod: string; basis: string }
  }
  pillars: { year: MansePillar; month: MansePillar; day: MansePillar; hour: MansePillar | null }
  voidBranches: Array<{ hanja: string; ko: string }>
  relations: Relation[]
  sinsal: SinsalMark[]
  elements: Array<{ element: FiveElement; count: number; ratio: number; group: TenGodGroup; level: ElementLevel }>
  tenGods: Array<{ name: string; group: TenGodGroup; count: number; ratio: number }>
  strength: Strength
  daeun: { forward: boolean; label: '순행' | '역행'; startAge: number; pillars: Array<LuckCell & { age: number }> }
  seun: Array<LuckCell & { year: number }>
  wolun: { year: number; months: Array<LuckCell & { month: number; term: string }> }
  caveats: string[]
  uncertain: Chart['uncertain']
}

const STRENGTH_WEIGHTS: Record<Position, Record<Layer, number>> = {
  year: { stem: 10, branch: 10 },
  month: { stem: 12, branch: 30 },
  day: { stem: 0, branch: 15 },
  hour: { stem: 11, branch: 12 },
}

const present = (natal: Natal) => POSITIONS.filter((position) => natal.pillars[position] !== null)
const stemAt = (natal: Natal, position: Position) => natal.pillars[position]!.stem.hanja as Stem
const branchAt = (natal: Natal, position: Position) => natal.pillars[position]!.branch.hanja as Branch

/** 신강신약. 일간 말고 일곱(시간을 모르면 다섯) 글자가 비겁·인성이면 그 자리의 무게를 더한다. */
export function strengthOf(natal: Natal): Strength {
  const dayStem = stemAt(natal, 'day')
  const dayElement = STEM_ELEMENT[dayStem]
  const factors: StrengthFactor[] = []
  for (const position of present(natal)) {
    for (const layer of ['stem', 'branch'] as const) {
      if (position === 'day' && layer === 'stem') continue
      const hanja = layer === 'stem' ? stemAt(natal, position) : branchAt(natal, position)
      const element = layer === 'stem' ? STEM_ELEMENT[hanja as Stem] : BRANCH_ELEMENT[hanja as Branch]
      const group = groupOf(dayElement, element)
      factors.push({ position, layer, hanja, element, group, helps: group === '비겁' || group === '인성', weight: STRENGTH_WEIGHTS[position][layer] })
    }
  }
  const total = factors.reduce((sum, factor) => sum + factor.weight, 0)
  const helped = factors.filter((factor) => factor.helps).reduce((sum, factor) => sum + factor.weight, 0)
  const score = Math.round((helped / total) * 100)
  const label: StrengthLabel = score <= 20 ? '극신약' : score <= 40 ? '신약' : score < 60 ? '중화' : score < 80 ? '신강' : '극신강'
  let favorable: TenGodGroup[]
  let unfavorable: TenGodGroup[]
  if (score >= 60) {
    favorable = ['식상', '재성', '관성']
    unfavorable = ['비겁', '인성']
  } else if (score <= 40) {
    favorable = ['비겁', '인성']
    unfavorable = ['식상', '재성', '관성']
  } else {
    // 중화: 적은 오행(0~1개)의 갈래가 돕고, 많은 오행(3개 이상)의 갈래는 덜어야 한다.
    favorable = TEN_GOD_GROUPS.filter((group) => countOfGroup(natal, dayElement, group) <= 1)
    unfavorable = TEN_GOD_GROUPS.filter((group) => countOfGroup(natal, dayElement, group) >= 3)
  }
  return { score, label, factors, favorable, unfavorable }
}

function countOfGroup(natal: Natal, dayElement: FiveElement, group: TenGodGroup): number {
  return ELEMENTS.filter((element) => groupOf(dayElement, element) === group).reduce((sum, element) => sum + (natal.elements[element] ?? 0), 0)
}

/** 원국 안의 관계. 같은 글자가 두 자리에 있으면 짝마다 따로 적는다. */
export function relationsOf(natal: Natal): Relation[] {
  const at = present(natal)
  const out: Relation[] = []
  for (let i = 0; i < at.length; i++) {
    for (let j = i + 1; j < at.length; j++) {
      const [a, b] = [at[i], at[j]]
      const [sa, sb] = [stemAt(natal, a), stemAt(natal, b)]
      const key = keyOf(sa, sb)
      if (STEM_COMBINE[key]) out.push({ kind: '천간합', layer: 'stem', positions: [a, b], chars: [sa, sb], element: STEM_COMBINE[key], rule: `${sortPair(sa, sb)} 합은 ${STEM_COMBINE[key]}로 바뀌는 합` })
      if (STEM_CLASH.has(key)) out.push({ kind: '천간충', layer: 'stem', positions: [a, b], chars: [sa, sb], rule: `${sortPair(sa, sb)}은 서로 부딪는 천간` })
      out.push(...branchPairRelations(a, branchAt(natal, a), b, branchAt(natal, b), natal))
    }
  }
  out.push(...groupRelations(natal))
  return out
}

/** 표의 순서(甲…癸, 子…亥)로 두 글자를 잇는다. */
function sortPair(a: string, b: string): string {
  const rank = (char: string) => (STEMS as readonly string[]).includes(char) ? STEMS.indexOf(char as Stem) : BRANCHES.indexOf(char as Branch)
  return rank(a) <= rank(b) ? `${a}${b}` : `${b}${a}`
}

export function branchPairRelations(a: Position, ba: Branch, b: Position, bb: Branch, natal: Natal | null): Relation[] {
  const key = keyOf(ba, bb)
  const pair = { layer: 'branch' as const, positions: [a, b], chars: [ba, bb] }
  const out: Relation[] = []
  if (ba !== bb && SIX_COMBINE.has(key)) out.push({ kind: '육합', ...pair, rule: `${sortPair(ba, bb)} 육합` })
  const trine = TRINES.find((item) => item.members.includes(ba) && item.members.includes(bb))
  const full = (members: readonly Branch[]) => natal !== null && members.every((member) => present(natal).some((position) => branchAt(natal, position) === member))
  if (ba !== bb && trine && (PEAK.has(ba) || PEAK.has(bb)) && !full(trine.members)) {
    const peak = PEAK.has(ba) ? ba : bb
    out.push({ kind: '반합', ...pair, element: trine.element, rule: `${trine.members.join('')} ${trine.element}국 삼합에서 왕지 ${peak}가 든 두 글자` })
  }
  const direction = DIRECTIONS.find((item) => item.members.includes(ba) && item.members.includes(bb))
  if (ba !== bb && direction && !full(direction.members)) {
    out.push({ kind: '방합', ...pair, element: direction.element, rule: `${direction.members.join('')} ${direction.name} ${direction.element}의 방합 가운데 두 글자` })
  }
  if (CLASH.has(key)) out.push({ kind: '충', ...pair, rule: `${sortPair(ba, bb)} 충` })
  if (PUNISH.has(key)) out.push({ kind: '형', ...pair, rule: ba === bb ? `${ba}${bb} 자형` : `${sortPair(ba, bb)} 형` })
  if (BREAK.has(key)) out.push({ kind: '파', ...pair, rule: `${sortPair(ba, bb)} 파` })
  if (HARM.has(key)) out.push({ kind: '해', ...pair, rule: `${sortPair(ba, bb)} 해` })
  if (RESENT.has(key)) out.push({ kind: '원진', ...pair, rule: `${sortPair(ba, bb)} 원진` })
  return out
}

/** 세 글자가 다 모인 삼합과 방합. */
function groupRelations(natal: Natal): Relation[] {
  const out: Relation[] = []
  const at = present(natal)
  const find = (members: readonly Branch[]) => {
    const positions = members.map((member) => at.find((position) => branchAt(natal, position) === member))
    return positions.every((position) => position !== undefined) ? (positions as Position[]) : null
  }
  const order = (positions: Position[]) => [...positions].sort((x, y) => POSITIONS.indexOf(x) - POSITIONS.indexOf(y))
  for (const trine of TRINES) {
    const positions = find(trine.members)
    if (positions) {
      const sorted = order(positions)
      out.push({ kind: '삼합', layer: 'branch', positions: sorted, chars: sorted.map((p) => branchAt(natal, p)), element: trine.element, rule: `${trine.members.join('')} ${trine.element}국 삼합` })
    }
  }
  for (const direction of DIRECTIONS) {
    const positions = find(direction.members)
    if (positions) {
      const sorted = order(positions)
      out.push({ kind: '방합', layer: 'branch', positions: sorted, chars: sorted.map((p) => branchAt(natal, p)), element: direction.element, rule: `${direction.members.join('')} ${direction.name} ${direction.element}의 방합` })
    }
  }
  return out
}

/** 날의 지지(또는 시진) 하나와 원국 지지의 관계. 오늘의 운세 점수가 쓴다. */
export function relationsWith(natal: Natal, branch: Branch): Relation[] {
  const out: Relation[] = []
  for (const position of present(natal)) {
    // 'day'를 두 번째 자리로 둔다. 원국의 자리는 positions[0]이다.
    for (const relation of branchPairRelations(position, branchAt(natal, position), position, branch, null)) {
      out.push({ ...relation, positions: [position] })
    }
  }
  // 원국 두 글자와 날의 글자가 삼합을 채우면 따로 적는다.
  for (const trine of TRINES) {
    if (!trine.members.includes(branch)) continue
    const others = trine.members.filter((member) => member !== branch)
    const positions = others.map((member) => present(natal).find((position) => branchAt(natal, position) === member))
    if (positions.every((position) => position !== undefined)) {
      out.push({ kind: '삼합', layer: 'branch', positions: positions as Position[], chars: [...others, branch], element: trine.element, rule: `${trine.members.join('')} ${trine.element}국 삼합을 날의 글자가 채운다` })
    }
  }
  return out
}

/** 신살·길성. 학파마다 다르고, 서비스는 docs/manse.md의 한 벌을 따른다. 12신살(역마·연살·화개 등)은 기둥 칸에 따로 있다. */
export function sinsalOf(natal: Natal): SinsalMark[] {
  const out: SinsalMark[] = []
  const at = present(natal)
  const dayStem = stemAt(natal, 'day')
  const dayBranch = branchAt(natal, 'day')
  const byDayStem: Array<[string, Branch[]]> = [
    ['천을귀인', NOBLE[dayStem]],
    ['태극귀인', TAIJI[dayStem]],
    ['문창귀인', [LITERARY[dayStem]]],
    ['문곡귀인', [MUSIC[dayStem]]],
    ['학당귀인', [ACADEMY[dayStem]]],
    ['금여록', [GOLDEN_CARRIAGE[dayStem]]],
    ['건록', [PROSPERITY[dayStem]]],
    ['양인살', BLADE[dayStem] ? [BLADE[dayStem]!] : []],
    ['홍염살', [RED_FLAME[dayStem]]],
  ]
  for (const position of at) {
    const stem = stemAt(natal, position)
    const branch = branchAt(natal, position)
    for (const [name, targets] of byDayStem) {
      if (targets.includes(branch)) out.push({ name, position, layer: 'branch', hanja: branch, basis: `일간 ${dayStem} 기준` })
    }
    if (NEEDLE_STEMS.has(stem)) out.push({ name: '현침살', position, layer: 'stem', hanja: stem, basis: `글자 ${stem}` })
    if (NEEDLE_BRANCHES.has(branch)) out.push({ name: '현침살', position, layer: 'branch', hanja: branch, basis: `글자 ${branch}` })
    const pillar = `${stem}${branch}`
    if (KUIGANG.has(pillar)) out.push({ name: '괴강살', position, layer: 'pillar', hanja: pillar, basis: `기둥 ${pillar}` })
    if (WHITE_TIGER.has(pillar)) out.push({ name: '백호살', position, layer: 'pillar', hanja: pillar, basis: `기둥 ${pillar}` })
    const scald = SCALD[dayBranch]
    if (position !== 'day' && scald?.includes(branch)) out.push({ name: '탕화살', position, layer: 'branch', hanja: branch, basis: `일지 ${dayBranch} 기준` })
  }
  return out.sort((x, y) => POSITIONS.indexOf(x.position) - POSITIONS.indexOf(y.position))
}

export function elementLevel(count: number): ElementLevel {
  return count === 0 ? '없음' : count === 1 ? '부족' : count === 2 ? '적당' : count === 3 ? '많음' : '과다'
}

const TEN_GOD_NAMES = ['비견', '겁재', '식신', '상관', '편재', '정재', '편관', '정관', '편인', '정인'] as const

function luckCell(dayStem: Stem, hanja: string): LuckCell {
  const stem = hanja[0] as Stem
  const branch = hanja[1] as Branch
  return {
    hanja,
    ko: `${STEM_KO[stem]}${BRANCH_KO[branch]}`,
    tenGodStem: tenGodOf(dayStem, stem),
    tenGodBranch: tenGodOf(dayStem, BRANCH_MAIN_STEM[branch]),
    stage: stageOf(dayStem, branch),
  }
}

function manseChar(part: PillarJson['stem'], tenGod: string): ManseChar {
  return { hanja: part.hanja, ko: part.ko, element: part.element, yinYang: part.yinYang, tenGod: tenGod === '일원' ? '일간' : tenGod }
}

/** 한국 시각으로 그 해 절입 하루 뒤 정오의 연주·월주. 절입 시각의 분 단위 차이에 걸리지 않는다. */
function pillarsAfterTerm(year: number, termIndex: number): { yearHanja: string; monthHanja: string; term: string } {
  const term = getSolarTerm(year, termIndex)
  const at = fieldsOf(term.date.getTime() + 9 * 60 * 60 * 1000 + 24 * 60 * 60 * 1000)
  const raw = calculateFourPillars({
    year: at.year,
    month: at.month,
    day: at.day,
    hour: 12,
    minute: 0,
    trueSolarTime: { longitude: 135, applyEquationOfTime: false, applyHistoricalDst: true },
  })
  return { yearHanja: raw.yearHanja, monthHanja: raw.monthHanja, term: term.name }
}

/** 그해 입춘 뒤의 연주(세운). */
export function yearPillarOf(year: number): string {
  return pillarsAfterTerm(year, 2).yearHanja
}

/** 달력 달 1~12월마다 그달에 드는 절(소한, 입춘, 경칩 … 대설) 뒤의 월주(월운). */
export function monthPillarsOf(year: number): Array<{ month: number; term: string; hanja: string }> {
  return Array.from({ length: 12 }, (_, index) => {
    const found = pillarsAfterTerm(year, index * 2)
    return { month: index + 1, term: found.term, hanja: found.monthHanja }
  })
}

export const SEUN_SPAN = { before: 5, after: 4 } as const
export const MANSE_YEARS = { from: 1909, to: 2099 } as const

/**
 * 만세력. on(YYYY-MM-DD, 한국 날짜)은 세운 10년과 월운 12달의 기준 해다. 생일과 상관없다.
 * 대운은 나이만 싣는다(연도를 붙이면 생년을 되짚을 수 있다).
 */
export function calculateManse(chart: Chart, on: string): Manse {
  const onYear = Number(on.slice(0, 4))
  if (!Number.isInteger(onYear) || onYear < MANSE_YEARS.from + SEUN_SPAN.before || onYear > MANSE_YEARS.to - SEUN_SPAN.after) {
    throw new ChartError(`세운 기준 해가 범위 밖입니다: ${on}`, `기준 날짜(on)는 ${MANSE_YEARS.from + SEUN_SPAN.before}년부터 ${MANSE_YEARS.to - SEUN_SPAN.after}년까지입니다.`)
  }
  const dayStem = chart.pillars.day.stem.hanja as Stem
  const dayElement = STEM_ELEMENT[dayStem]
  const yearBranch = chart.pillars.year.branch.hanja as Branch
  const voids = new Set(chart.voidBranches.map((item) => item.hanja))

  const slot = (pillar: PillarJson | null): MansePillar | null => {
    if (!pillar) return null
    const branch = pillar.branch.hanja as Branch
    return {
      hanja: pillar.hanja,
      ko: pillar.ko,
      stem: manseChar(pillar.stem, pillar.tenGod.stem),
      branch: manseChar(pillar.branch, pillar.tenGod.branch),
      hiddenStems: HIDDEN_STEMS[branch].map((stem) => ({ hanja: stem, ko: STEM_KO[stem], element: STEM_ELEMENT[stem], tenGod: tenGodOf(dayStem, stem) })),
      stage: pillar.stage,
      sinsal12: sinsal12Of(yearBranch, branch),
      void: voids.has(branch),
    }
  }

  const total = ELEMENTS.reduce((sum, element) => sum + chart.elements[element], 0)
  const ratio = (count: number) => Math.round((count / total) * 1000) / 10
  const tenGodCounts = new Map<string, number>(TEN_GOD_NAMES.map((name) => [name, 0]))
  for (const pillar of Object.values(chart.pillars)) {
    if (!pillar) continue
    for (const name of [pillar.tenGod.stem, pillar.tenGod.branch]) {
      const key = name === '일원' || name === '일간' ? '비견' : name
      tenGodCounts.set(key, (tenGodCounts.get(key) ?? 0) + 1)
    }
  }

  const monthBranch = chart.pillars.month.branch.hanja as Branch
  const mainStem = BRANCH_MAIN_STEM[monthBranch]
  const iljuColor = ELEMENT_COLOR_WORD[dayElement]
  const iljuAnimal = BRANCH_ANIMAL[chart.pillars.day.branch.hanja as Branch]

  return {
    profile: {
      dayElement,
      iljuAnimal: { name: `${iljuColor} ${iljuAnimal}`, color: iljuColor, animal: iljuAnimal },
      nature: { tenGod: tenGodOf(dayStem, mainStem), basis: `월지 ${monthBranch}의 본기 ${mainStem}` },
    },
    pillars: {
      year: slot(chart.pillars.year)!,
      month: slot(chart.pillars.month)!,
      day: slot(chart.pillars.day)!,
      hour: slot(chart.pillars.hour),
    },
    voidBranches: chart.voidBranches,
    relations: relationsOf(chart),
    sinsal: sinsalOf(chart),
    elements: ELEMENTS.map((element) => ({
      element,
      count: chart.elements[element],
      ratio: ratio(chart.elements[element]),
      group: groupOf(dayElement, element),
      level: elementLevel(chart.elements[element]),
    })),
    tenGods: TEN_GOD_NAMES.map((name) => ({ name, group: GROUP_OF_TEN_GOD[name], count: tenGodCounts.get(name) ?? 0, ratio: ratio(tenGodCounts.get(name) ?? 0) })),
    strength: strengthOf(chart),
    daeun: {
      forward: chart.daeun.forward,
      label: chart.daeun.label,
      startAge: chart.daeun.startAge,
      pillars: chart.daeun.pillars.map((item) => ({ age: item.age, ...luckCell(dayStem, item.hanja) })),
    },
    seun: Array.from({ length: SEUN_SPAN.before + SEUN_SPAN.after + 1 }, (_, index) => {
      const year = onYear - SEUN_SPAN.before + index
      return { year, ...luckCell(dayStem, yearPillarOf(year)) }
    }),
    wolun: {
      year: onYear,
      months: monthPillarsOf(onYear).map((item) => ({ month: item.month, term: item.term, ...luckCell(dayStem, item.hanja) })),
    },
    caveats: chart.caveats,
    uncertain: chart.uncertain,
  }
}

/** 오늘의 운세 점수가 쓰는 일간 기준 도우미. */
export const helpers = { stemAt, branchAt, present, generates }
