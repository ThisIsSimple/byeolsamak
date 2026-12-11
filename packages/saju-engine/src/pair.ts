/**
 * 궁합의 두 사람 사이. 두 원국에 이미 있는 글자끼리 표(tables.ts)를 찾을 뿐, 간지를 새로 만들지 않는다.
 * 두 차트를 평균내거나 합치지 않는다: 관계는 한 쌍(첫째의 한 자리 × 둘째의 한 자리)씩만 보고,
 * 세 글자 삼합·방합을 두 사람의 글자를 모아 세지 않는다(branchPairRelations에 원국을 넘기지 않는다).
 * 시간을 모르는 시주와, 보정 방식이나 절입 경계로 갈리는 기둥(chart.uncertain)은 보지 않고 skipped에 적는다.
 * 규칙(고르는 자리, 채움의 문턱)을 바꾸면 CALC_VERSION을 올린다. 규칙은 docs/compatibility-pair.md.
 */
import type { FiveElement } from 'manseryeok'
import type { Chart } from './chart.js'
import { POSITIONS, branchPairRelations, elementLevel, type ElementLevel, type Position, type RelationKind } from './manse.js'
import { BRANCH_KO, ELEMENTS, STEM_CLASH, STEM_KO, STEM_COMBINE, controls, generates, keyOf, tenGodOf, type Branch, type Stem } from './tables.js'

export type PairInput = Pick<Chart, 'pillars' | 'elements' | 'uncertain'>
/** 0은 첫째 사람(personA), 1은 둘째 사람(personB). */
export type Who = 0 | 1

/** 두 사람의 한 자리씩이 맺는 관계. positions와 chars는 [첫째의 것, 둘째의 것] 순서다. */
export interface PairRelation {
  kind: RelationKind
  layer: 'stem' | 'branch'
  positions: [Position, Position]
  chars: [string, string]
  /** chars의 한글 읽기. */
  ko: [string, string]
  /** 합이 만드는 오행(천간합, 반합, 방합). */
  element?: FiveElement
}

export interface PairDayStem {
  /** 두 일간(한자). */
  chars: [string, string]
  ko: [string, string]
  elements: [FiveElement, FiveElement]
  /** 두 일간의 오행 사이. 같음이면 from이 없다. 생·극이면 from이 생하거나 극하는 쪽이다. */
  flow: { kind: '같음' } | { kind: '생' | '극'; from: Who }
  /** tenGods[0]: 첫째의 일간에서 본 둘째의 일간. tenGods[1]: 둘째에서 본 첫째. */
  tenGods: [string, string]
  /** 두 일간끼리의 천간합·천간충. 없으면 없다. */
  relation?: PairRelation
}

export interface PairFill {
  /** 채움을 받는 사람. */
  to: Who
  element: FiveElement
  /** 받는 사람의 그 오행 수준(없음 또는 부족). */
  level: Extract<ElementLevel, '없음' | '부족'>
  /** 주는 사람이 가진 그 오행의 표면 글자 수. */
  giverCount: number
}

export interface Pair {
  /** 일간끼리. 어느 한쪽의 일주가 갈리면 null. */
  dayStem: PairDayStem | null
  /** 일지끼리. 어느 한쪽의 일주가 갈리면 null, 볼 수 있지만 관계가 없으면 빈 배열. */
  dayBranch: PairRelation[] | null
  /** 연지(띠)끼리. 어느 한쪽의 연주가 갈리면 null. */
  yearBranch: PairRelation[] | null
  /** 위 셋을 뺀 나머지 자리끼리(천간끼리, 지지끼리). 연·월·일·시 순서. */
  others: PairRelation[]
  /** 한쪽에 없거나 모자란 오행을 상대가 FILL_MIN개 이상 가졌을 때. */
  fills: PairFill[]
  /** 관계를 보지 않은 자리. hour는 시간을 모르거나 갈릴 때, 나머지는 갈릴 때다. */
  skipped: Array<{ who: Who; position: Position; reason: 'unknown' | 'uncertain' }>
}

/** 채움으로 적는 상대의 최소 글자 수. */
export const FILL_MIN = 2

const STEM_KINDS = (a: Stem, b: Stem): Array<Pick<PairRelation, 'kind' | 'element'>> => {
  const key = keyOf(a, b)
  const out: Array<Pick<PairRelation, 'kind' | 'element'>> = []
  if (STEM_COMBINE[key]) out.push({ kind: '천간합', element: STEM_COMBINE[key] })
  if (STEM_CLASH.has(key)) out.push({ kind: '천간충' })
  return out
}

function stemRelations(a: PairInput, pa: Position, b: PairInput, pb: Position): PairRelation[] {
  const sa = a.pillars[pa]!.stem.hanja as Stem
  const sb = b.pillars[pb]!.stem.hanja as Stem
  return STEM_KINDS(sa, sb).map((item) => ({ ...item, layer: 'stem', positions: [pa, pb], chars: [sa, sb], ko: [STEM_KO[sa], STEM_KO[sb]] }))
}

function branchRelations(a: PairInput, pa: Position, b: PairInput, pb: Position): PairRelation[] {
  const ba = a.pillars[pa]!.branch.hanja as Branch
  const bb = b.pillars[pb]!.branch.hanja as Branch
  return branchPairRelations(pa, ba, pb, bb, null).map((relation) => ({
    kind: relation.kind,
    layer: 'branch',
    positions: [pa, pb],
    chars: [ba, bb],
    ko: [BRANCH_KO[ba], BRANCH_KO[bb]],
    ...(relation.element ? { element: relation.element } : {}),
  }))
}

/** 그 사람에게서 볼 수 있는 자리와, 보지 않은 자리. */
function seen(chart: PairInput, who: Who, skipped: Pair['skipped']): Position[] {
  return POSITIONS.filter((position) => {
    if (chart.pillars[position] === null) {
      skipped.push({ who, position, reason: 'unknown' })
      return false
    }
    if (chart.uncertain.includes(position)) {
      skipped.push({ who, position, reason: 'uncertain' })
      return false
    }
    return true
  })
}

function flowOf(a: FiveElement, b: FiveElement): PairDayStem['flow'] {
  if (a === b) return { kind: '같음' }
  if (generates(a, b)) return { kind: '생', from: 0 }
  if (generates(b, a)) return { kind: '생', from: 1 }
  return { kind: '극', from: controls(a, b) ? 0 : 1 }
}

export function calculatePair(a: PairInput, b: PairInput): Pair {
  const skipped: Pair['skipped'] = []
  const atA = seen(a, 0, skipped)
  const atB = seen(b, 1, skipped)
  const both = (position: Position) => atA.includes(position) && atB.includes(position)

  let dayStem: PairDayStem | null = null
  if (both('day')) {
    const sa = a.pillars.day.stem.hanja as Stem
    const sb = b.pillars.day.stem.hanja as Stem
    const ea = a.pillars.day.stem.element
    const eb = b.pillars.day.stem.element
    const [relation] = stemRelations(a, 'day', b, 'day')
    dayStem = {
      chars: [sa, sb],
      ko: [STEM_KO[sa], STEM_KO[sb]],
      elements: [ea, eb],
      flow: flowOf(ea, eb),
      tenGods: [tenGodOf(sa, sb), tenGodOf(sb, sa)],
      ...(relation ? { relation } : {}),
    }
  }
  const dayBranch = both('day') ? branchRelations(a, 'day', b, 'day') : null
  const yearBranch = both('year') ? branchRelations(a, 'year', b, 'year') : null

  const others: PairRelation[] = []
  for (const pa of atA) {
    for (const pb of atB) {
      const sameDay = pa === 'day' && pb === 'day'
      if (!sameDay) others.push(...stemRelations(a, pa, b, pb))
      if (!sameDay && !(pa === 'year' && pb === 'year')) others.push(...branchRelations(a, pa, b, pb))
    }
  }

  const fills: PairFill[] = []
  for (const [to, receiver, giver] of [[0, a, b], [1, b, a]] as const) {
    for (const element of ELEMENTS) {
      const level = elementLevel(receiver.elements[element])
      const giverCount = giver.elements[element]
      if ((level === '없음' || level === '부족') && giverCount >= FILL_MIN) fills.push({ to, element, level, giverCount })
    }
  }

  return { dayStem, dayBranch, yearBranch, others, fills, skipped }
}
