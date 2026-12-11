import { describe, expect, it } from 'vitest'
import { calculateChart, calculatePair, type Pair, type PairInput } from '../src/index.js'
import { BRANCH_ELEMENT, STEM_ELEMENT, type Branch, type Stem } from '../src/tables.js'

/** 표 규칙만 보려고 기둥 한자로 원국 흉내를 만든다. 오행 개수는 기둥에서 센다. */
function natalOf(pillars: [string, string, string, string | null], uncertain: PairInput['uncertain'] = []): PairInput {
  const elements = { 목: 0, 화: 0, 토: 0, 금: 0, 수: 0 }
  const pillar = (hanja: string | null) => {
    if (!hanja) return null
    const stem = STEM_ELEMENT[hanja[0] as Stem]
    const branch = BRANCH_ELEMENT[hanja[1] as Branch]
    elements[stem] += 1
    elements[branch] += 1
    return { hanja, stem: { hanja: hanja[0], element: stem }, branch: { hanja: hanja[1], element: branch } }
  }
  const [year, month, day, hour] = pillars
  return { pillars: { year: pillar(year), month: pillar(month), day: pillar(day), hour: pillar(hour) }, elements, uncertain } as never
}

const kinds = (list: Pair['others'] | null) => (list ?? []).map((relation) => `${relation.kind}:${relation.chars.join('')}:${relation.positions.join('-')}`)

describe('calculatePair', () => {
  it('reads the two day stems: combine, element flow, and the ten god each way', () => {
    // 甲 일간과 己 일간: 甲己 합 토. 목이 토를 극한다. 甲에서 본 己는 정재, 己에서 본 甲은 정관.
    const pair = calculatePair(natalOf(['庚辰', '丙子', '甲子', '丙寅']), natalOf(['辛巳', '丁酉', '己丑', '庚午']))
    expect(pair.dayStem).toEqual({
      chars: ['甲', '己'],
      ko: ['갑', '기'],
      elements: ['목', '토'],
      flow: { kind: '극', from: 0 },
      tenGods: ['정재', '정관'],
      relation: { kind: '천간합', layer: 'stem', positions: ['day', 'day'], chars: ['甲', '己'], ko: ['갑', '기'], element: '토' },
    })
    // 일지 子·丑은 육합이자 亥子丑 방합의 두 글자(만세력과 같은 규칙), 연지 辰·巳 사이에는 적을 관계가 없다.
    expect(kinds(pair.dayBranch)).toEqual(['육합:子丑:day-day', '방합:子丑:day-day'])
    expect(pair.yearBranch).toEqual([])
  })

  it('names the side that feeds the other, and the same element', () => {
    const feeds = calculatePair(natalOf(['庚辰', '丙子', '壬子', null]), natalOf(['辛巳', '丁酉', '甲寅', null]))
    expect(feeds.dayStem?.flow).toEqual({ kind: '생', from: 0 })
    const same = calculatePair(natalOf(['庚辰', '丙子', '甲子', null]), natalOf(['辛巳', '丁酉', '乙卯', null]))
    expect(same.dayStem?.flow).toEqual({ kind: '같음' })
    expect(same.dayStem?.tenGods).toEqual(['겁재', '겁재'])
  })

  it('mirrors when the two people swap places', () => {
    const a = natalOf(['庚辰', '丙子', '甲子', '丙寅'])
    const b = natalOf(['辛巳', '丁酉', '己丑', '庚午'])
    const ab = calculatePair(a, b)
    const ba = calculatePair(b, a)
    expect(ba.dayStem?.tenGods).toEqual([...ab.dayStem!.tenGods].reverse())
    expect(ba.dayStem?.flow).toEqual({ kind: '극', from: 1 })
    const flip = (list: Pair['others']) => list.map((relation) => `${relation.kind}:${[...relation.chars].reverse().join('')}:${[...relation.positions].reverse().join('-')}`).sort()
    expect(kinds(ba.others).sort()).toEqual(flip(ab.others))
    expect(ba.fills.map((fill) => [1 - fill.to, fill.element])).toEqual(expect.arrayContaining(ab.fills.map((fill) => [fill.to, fill.element])))
    expect(ba.fills).toHaveLength(ab.fills.length)
  })

  it('looks at one pair of seats at a time and never builds a three-letter trine across two people', () => {
    // 첫째의 연지 寅, 둘째의 월지 午, 둘째의 일지 戌. 寅午戌이 두 사람에 걸쳐 다 있어도 삼합으로 적지 않는다.
    const pair = calculatePair(natalOf(['甲寅', '丁卯', '甲子', null]), natalOf(['癸丑', '戊午', '庚戌', null]))
    const all = [...(pair.dayBranch ?? []), ...(pair.yearBranch ?? []), ...pair.others]
    expect(all.some((relation) => relation.kind === '삼합')).toBe(false)
    // 寅(연)·午(월)은 왕지 午가 든 두 글자, 반합 화.
    expect(pair.others).toContainEqual({ kind: '반합', layer: 'branch', positions: ['year', 'month'], chars: ['寅', '午'], ko: ['인', '오'], element: '화' })
    // 일간끼리, 일지끼리, 연지끼리는 others에 다시 적지 않는다.
    expect(pair.others.some((relation) => relation.positions[0] === 'day' && relation.positions[1] === 'day')).toBe(false)
    expect(pair.others.some((relation) => relation.layer === 'branch' && relation.positions.join() === 'year,year')).toBe(false)
  })

  it('leaves out an unknown hour and the pillars that split, and says so', () => {
    const pair = calculatePair(natalOf(['庚辰', '丙子', '甲子', null]), natalOf(['辛巳', '丁酉', '己丑', '庚午'], ['day', 'hour']))
    expect(pair.dayStem).toBeNull()
    expect(pair.dayBranch).toBeNull()
    expect(pair.yearBranch).not.toBeNull()
    expect(pair.skipped).toEqual([
      { who: 0, position: 'hour', reason: 'unknown' },
      { who: 1, position: 'day', reason: 'uncertain' },
      { who: 1, position: 'hour', reason: 'uncertain' },
    ])
    expect(pair.others.every((relation) => relation.positions[0] !== 'hour' && relation.positions[1] !== 'day' && relation.positions[1] !== 'hour')).toBe(true)
    const year = calculatePair(natalOf(['庚辰', '丙子', '甲子', null], ['year', 'month', 'daeun']), natalOf(['辛巳', '丁酉', '己丑', null]))
    expect(year.yearBranch).toBeNull()
    expect(year.dayBranch).not.toBeNull()
  })

  it('fills an element one side lacks only when the other has at least two', () => {
    // 첫째: 목 0 화 0 토 2 금 2 수 4. 둘째: 목 4 화 2 토 0 금 0 수 2.
    const a = natalOf(['庚子', '壬子', '庚辰', '壬辰'])
    const b = natalOf(['甲寅', '丙寅', '甲子', '丙子'])
    expect(a.elements).toEqual({ 목: 0, 화: 0, 토: 2, 금: 2, 수: 4 })
    expect(b.elements).toEqual({ 목: 4, 화: 2, 토: 0, 금: 0, 수: 2 })
    expect(calculatePair(a, b).fills).toEqual([
      { to: 0, element: '목', level: '없음', giverCount: 4 },
      { to: 0, element: '화', level: '없음', giverCount: 2 },
      { to: 1, element: '토', level: '없음', giverCount: 2 },
      { to: 1, element: '금', level: '없음', giverCount: 2 },
    ])
  })

  it('runs on real charts without making any ganji of its own', () => {
    const base = { calendar: 'solar' as const, birthplace: { name: '서울', longitude: 126.978 } }
    const a = calculateChart({ ...base, nickname: 'a', gender: 'female', date: '1996-05-14', time: '09:30' })
    const b = calculateChart({ ...base, nickname: 'b', gender: 'male', date: '1995-03-15', time: null })
    const pair = calculatePair(a, b)
    const ownA = new Set(['year', 'month', 'day', 'hour'].flatMap((key) => { const p = a.pillars[key as 'day']; return p ? [p.stem.hanja, p.branch.hanja] : [] }))
    const ownB = new Set(['year', 'month', 'day'].flatMap((key) => [b.pillars[key as 'day'].stem.hanja, b.pillars[key as 'day'].branch.hanja]))
    for (const relation of [...(pair.dayBranch ?? []), ...(pair.yearBranch ?? []), ...pair.others]) {
      expect(ownA.has(relation.chars[0])).toBe(true)
      expect(ownB.has(relation.chars[1])).toBe(true)
    }
    expect(pair.skipped).toContainEqual({ who: 1, position: 'hour', reason: 'unknown' })
  })
})
