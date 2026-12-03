import { describe, expect, it } from 'vitest'
import { calculateChart, calculateManse, calculateTodayScore, relationsOf, sinsalOf, strengthOf } from '../src/index.js'
import { DAILY_RANGE } from '../src/chart.js'
import { sinsal12Of, stageOf } from '../src/tables.js'

// 음력 2000-01-26 15:26 울산 북구(129.361°E) 남성. 원국 庚辰 戊寅 戊午 己未.
// 아래 지장간·12운성·12신살·십성 비율·대운·세운·월운은 다른 만세력 화면(점신, 2026-12-04)과 한 칸씩 견줘 같았다.
const person = {
  nickname: '',
  gender: 'male' as const,
  calendar: 'lunar' as const,
  date: '2000-01-26',
  time: '15:26',
  birthplace: { name: '울산 북구', longitude: 129.361 },
}
const chart = calculateChart(person)
const manse = calculateManse(chart, '2026-12-04')

/** 표 규칙만 보려고 기둥 한자로 원국 흉내를 만든다. 오행 개수는 쓰는 곳에서 따로 준다. */
function natalOf(pillars: [string, string, string, string | null], elements = { 목: 2, 화: 2, 토: 2, 금: 1, 수: 1 }) {
  const pillar = (hanja: string | null) => (hanja ? { hanja, stem: { hanja: hanja[0] }, branch: { hanja: hanja[1] } } : null)
  const [year, month, day, hour] = pillars
  return { pillars: { year: pillar(year), month: pillar(month), day: pillar(day), hour: pillar(hour) }, elements } as never
}

describe('manse', () => {
  it('adds the hidden stems, 12 stages, 12 sinsal and void marks to each pillar', () => {
    const rows = (['hour', 'day', 'month', 'year'] as const).map((key) => {
      const pillar = manse.pillars[key]!
      return [pillar.hanja, pillar.stem.tenGod, pillar.branch.tenGod, pillar.hiddenStems.map((item) => item.hanja).join(''), pillar.stage, pillar.sinsal12, pillar.void]
    })
    expect(rows).toEqual([
      ['己未', '겁재', '겁재', '丁乙己', '쇠', '천살', false],
      ['戊午', '일간', '정인', '丙己丁', '제왕', '재살', false],
      ['戊寅', '비견', '편관', '戊丙甲', '장생', '역마살', false],
      ['庚辰', '식신', '비견', '乙癸戊', '관대', '화개살', false],
    ])
    // 기둥 칸 자체에도 12운성이 붙는다(응답의 charts).
    expect([chart.pillars.year.stage, chart.pillars.month.stage, chart.pillars.day.stage, chart.pillars.hour?.stage]).toEqual(['관대', '장생', '제왕', '쇠'])
  })

  it('summarizes the profile: day element, 일주 동물, and the 월지 십성', () => {
    expect(manse.profile).toEqual({
      dayElement: '토',
      iljuAnimal: { name: '노란 말', color: '노란', animal: '말' },
      nature: { tenGod: '편관', basis: '월지 寅의 본기 甲' },
    })
  })

  it('lists the relations with the rule that found each', () => {
    expect(manse.relations.map((relation) => [relation.kind, relation.chars.join(''), relation.positions.join(',')])).toEqual([
      ['방합', '辰寅', 'year,month'],
      ['반합', '寅午', 'month,day'],
      ['육합', '午未', 'day,hour'],
      ['방합', '午未', 'day,hour'],
    ])
    expect(manse.relations[1].rule).toBe('寅午戌 화국 삼합에서 왕지 午가 든 두 글자')
    expect(manse.relations[1].element).toBe('화')
  })

  it('marks 신살·길성 with their basis', () => {
    expect(manse.sinsal.map((mark) => `${mark.position} ${mark.hanja} ${mark.name} · ${mark.basis}`)).toEqual([
      'year 辰 태극귀인 · 일간 戊 기준',
      'year 辰 홍염살 · 일간 戊 기준',
      'year 庚辰 괴강살 · 기둥 庚辰',
      'year 辰 탕화살 · 일지 午 기준',
      'month 寅 문곡귀인 · 일간 戊 기준',
      'month 寅 학당귀인 · 일간 戊 기준',
      'day 午 양인살 · 일간 戊 기준',
      'day 午 현침살 · 글자 午',
      'hour 未 천을귀인 · 일간 戊 기준',
      'hour 未 태극귀인 · 일간 戊 기준',
      'hour 未 금여록 · 일간 戊 기준',
    ])
  })

  it('gives element and ten-god ratios over the eight surface characters, the day stem counting as 비견', () => {
    expect(manse.elements.map((item) => [item.element, item.count, item.ratio, item.group, item.level])).toEqual([
      ['목', 1, 12.5, '관성', '부족'],
      ['화', 1, 12.5, '인성', '부족'],
      ['토', 5, 62.5, '비겁', '과다'],
      ['금', 1, 12.5, '식상', '부족'],
      ['수', 0, 0, '재성', '없음'],
    ])
    expect(manse.tenGods.filter((item) => item.count > 0).map((item) => [item.name, item.ratio])).toEqual([
      ['비견', 37.5],
      ['겁재', 25],
      ['식신', 12.5],
      ['편관', 12.5],
      ['정인', 12.5],
    ])
    expect(manse.tenGods.reduce((sum, item) => sum + item.count, 0)).toBe(8)
  })

  it('scores 신강신약 from the weighted positions and names the helping groups', () => {
    expect(manse.strength.score).toBe(60)
    expect(manse.strength.label).toBe('신강')
    expect(manse.strength.favorable).toEqual(['식상', '재성', '관성'])
    // 월간 戊 12 + 시간 己 11 + 연지 辰 10 + 일지 午 15 + 시지 未 12 = 60. 월지 寅과 연간 庚은 돕지 않는다.
    expect(manse.strength.factors.filter((factor) => factor.helps).map((factor) => `${factor.hanja}${factor.weight}`)).toEqual(['辰10', '戊12', '午15', '己11', '未12'])
    expect(manse.strength.factors.find((factor) => factor.hanja === '寅')).toMatchObject({ helps: false, weight: 30 })
  })

  it('renormalizes the strength weights when the birth time is unknown', () => {
    const unknown = strengthOf(calculateChart({ ...person, time: null }))
    expect(unknown.factors.map((factor) => factor.position)).not.toContain('hour')
    expect(unknown.score).toBe(Math.round(((12 + 10 + 15) / 77) * 100))
  })

  it('lists 대운 by age only, and 세운·월운 around the given day', () => {
    expect(manse.daeun.pillars.map((item) => `${item.age}${item.hanja}${item.tenGodStem}${item.tenGodBranch}${item.stage}`)).toEqual([
      '1己卯겁재정관목욕', '11庚辰식신비견관대', '21辛巳상관편인건록', '31壬午편재정인제왕', '41癸未정재겁재쇠',
      '51甲申편관식신병', '61乙酉정관상관사', '71丙戌편인비견묘', '81丁亥정인편재절', '91戊子비견정재태',
    ])
    expect(manse.seun.map((item) => `${item.year}${item.hanja}`)).toEqual([
      '2021辛丑', '2022壬寅', '2023癸卯', '2024甲辰', '2025乙巳', '2026丙午', '2027丁未', '2028戊申', '2029己酉', '2030庚戌',
    ])
    expect(manse.seun[6]).toMatchObject({ tenGodStem: '정인', tenGodBranch: '겁재', stage: '쇠' })
    expect(manse.wolun.months.map((item) => `${item.month}${item.term}${item.hanja}`)).toEqual([
      '1소한己丑', '2입춘庚寅', '3경칩辛卯', '4청명壬辰', '5입하癸巳', '6망종甲午',
      '7소서乙未', '8입추丙申', '9백로丁酉', '10한로戊戌', '11입동己亥', '12대설庚子',
    ])
    // 대운 칸에 연도가 없다. 나이와 연도를 같이 주면 생년이 나온다.
    expect(Object.keys(manse.daeun.pillars[0]).sort()).toEqual(['age', 'hanja', 'ko', 'stage', 'tenGodBranch', 'tenGodStem'])
  })

  it('rejects a reference day whose 세운 window leaves the supported range', () => {
    expect(() => calculateManse(chart, '1910-01-01')).toThrow()
    expect(() => calculateManse(chart, '2099-01-01')).toThrow()
  })
})

describe('tables', () => {
  it('runs the 12 stages forward for yang stems and backward for yin stems, with 戊己 following 丙丁', () => {
    expect([stageOf('甲', '亥'), stageOf('甲', '子'), stageOf('甲', '卯'), stageOf('甲', '午')]).toEqual(['장생', '목욕', '제왕', '사'])
    expect([stageOf('乙', '午'), stageOf('乙', '巳'), stageOf('乙', '卯'), stageOf('乙', '亥')]).toEqual(['장생', '목욕', '건록', '사'])
    expect([stageOf('戊', '寅'), stageOf('丙', '寅'), stageOf('己', '酉'), stageOf('丁', '酉')]).toEqual(['장생', '장생', '장생', '장생'])
    expect(stageOf('癸', '子')).toBe('건록')
  })

  it('reads the 12 sinsal from the base branch’s 삼합 group', () => {
    expect([sinsal12Of('子', '巳'), sinsal12Of('子', '寅'), sinsal12Of('子', '酉'), sinsal12Of('子', '辰')]).toEqual(['겁살', '역마살', '연살', '화개살'])
    expect([sinsal12Of('午', '申'), sinsal12Of('卯', '巳'), sinsal12Of('酉', '亥')]).toEqual(['역마살', '역마살', '역마살'])
  })

  it('names a full 삼합 once and does not repeat its pairs as 반합', () => {
    const natal = natalOf(['甲申', '丙子', '戊辰', '庚午'])
    const kinds = relationsOf(natal).map((relation) => `${relation.kind}${relation.chars.join('')}`)
    expect(kinds).toContain('삼합申子辰')
    expect(kinds.filter((kind) => kind.startsWith('반합'))).toEqual([])
    expect(kinds).toContain('충子午')
    expect(kinds).toContain('천간충甲庚')
  })

  it('finds 형, 파, 해, 원진 and self-punishment', () => {
    const kinds = relationsOf(natalOf(['甲寅', '丙巳', '戊辰', '壬辰'])).map((relation) => `${relation.kind}${relation.chars.join('')}`)
    expect(kinds).toEqual(expect.arrayContaining(['형寅巳', '해寅巳', '형辰辰']))
    expect(relationsOf(natalOf(['甲子', '丙酉', '戊未', null])).map((relation) => relation.kind)).toEqual(expect.arrayContaining(['파', '해', '원진']))
  })

  it('marks 괴강 and 백호 on the whole pillar and 양인 only for yang day stems', () => {
    expect(sinsalOf(natalOf(['壬戌', '丙寅', '戊辰', null])).filter((mark) => mark.layer === 'pillar').map((mark) => `${mark.name}${mark.hanja}`)).toEqual([
      '괴강살壬戌', '백호살壬戌', '백호살戊辰',
    ])
    expect(sinsalOf(natalOf(['甲子', '丙寅', '乙卯', null])).some((mark) => mark.name === '양인살')).toBe(false)
  })
})

describe('today fortune', () => {
  const fortune = calculateTodayScore(chart, '2026-12-04', { gender: 'male' })

  it('is a pure function of the chart and the day', () => {
    expect(calculateTodayScore(chart, '2026-12-04', { gender: 'male' })).toEqual(fortune)
    expect(fortune.pillar.hanja).toBe('壬子')
    expect(fortune.month.hanja).toBe('己亥')
    expect(fortune.total).toBe(Math.max(30, Math.min(98, Math.round(60 + fortune.factors.reduce((sum, factor) => sum + factor.delta, 0)))))
  })

  it('writes each factor as a reason with its delta', () => {
    expect(fortune.factors).toEqual(
      expect.arrayContaining([
        { label: '일진 천간 壬은 재성, 신강에 돕는 기운', delta: 10 },
        { label: '일진 지지 子와 일지 午의 충', delta: -10 },
        { label: '원국에 없는 수를 일진 천간이 채움', delta: 3 },
      ]),
    )
  })

  it('gives five areas, three time slots from that day’s 시진, and a five-day trend', () => {
    expect(fortune.areas.map((area) => area.title)).toEqual(['재물운', '연애운', '사업운', '건강운', '학업운'])
    expect(fortune.slots.map((slot) => `${slot.title}:${slot.pillars.map((pillar) => pillar.hanja).join('')}`)).toEqual([
      '오전:癸卯甲辰乙巳', '오후:丙午丁未戊申', '밤:己酉庚戌辛亥',
    ])
    expect(fortune.trend.map((point) => point.offset)).toEqual([-2, -1, 0, 1, 2])
    expect(fortune.trend[2]).toMatchObject({ on: '2026-12-04', total: fortune.total })
    // 다음 날의 점수는 그날을 기준으로 다시 계산한 총점과 같다.
    expect(fortune.trend[3].total).toBe(calculateTodayScore(chart, '2026-12-05').total)
    for (const score of [fortune.total, ...fortune.areas.map((area) => area.score), ...fortune.slots.map((slot) => slot.score)]) {
      expect(score).toBeGreaterThanOrEqual(30)
      expect(score).toBeLessThanOrEqual(98)
    }
  })

  it('swaps love and work for friends and family for a minor', () => {
    expect(calculateTodayScore(chart, '2026-12-04', { minor: true }).areas.map((area) => area.id)).toEqual(['wealth', 'friends', 'family', 'health', 'study'])
  })

  it('reads the partner element from gender, and both when gender is unknown', () => {
    const female = calculateTodayScore(chart, '2026-12-04', { gender: 'female' }).areas[1]
    const unknown = calculateTodayScore(chart, '2026-12-04').areas[1]
    expect(female.factors.some((factor) => factor.label.startsWith('관성'))).toBe(false)
    expect(unknown.factors.some((factor) => factor.label.startsWith('재성·관성'))).toBe(true)
  })

  it('picks a lucky element among the helping groups', () => {
    expect(['금', '수', '목']).toContain(fortune.luckyElement)
  })

  it('drops trend days outside the calculable range', () => {
    expect(calculateTodayScore(chart, DAILY_RANGE.to).trend.map((point) => point.offset)).toEqual([-2, -1, 0])
  })
})
