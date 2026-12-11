import { FORTUNE_YEAR, factLine, type Chart, type Pair, type PairRelation, type PillarJson, type Who } from '@byeolsamak/saju-engine'
import type { Reading } from './schema.js'
import { hasChristmas, hasMonths, type PartId, type ThemeId } from './themes.js'

/**
 * 모델에는 닉네임을 주지 않는다. 한 사람이면 '손님', 궁합이면 '첫째 손님'·'둘째 손님'으로 부르게 하고,
 * 응답을 내보낼 때 닉네임으로 바꾼다. 같은 명식·주제면 닉네임이 달라도 같은 프롬프트, 같은 캐시 키다.
 * 라벨은 모두 '님'으로 끝난다. '○○님'으로 바꿔도 뒤의 조사(은/이/을/과)가 그대로 맞는다.
 */
const PAIR_LABELS = ['첫째 손님', '둘째 손님']

export function guestLabels(count: number): string[] {
  return count === 1 ? ['손님'] : PAIR_LABELS.slice(0, count)
}

/** 모델이 그대로 돌려줘야 하는 factLine. 닉네임 자리에 손님 라벨이 들어간다. */
export function guestFactLine(charts: Chart[]): string {
  const labels = guestLabels(charts.length)
  return joinFactLines(charts.map((chart, index) => ({ ...chart, nickname: labels[index] })))
}

/** 응답에 싣는 factLine. 닉네임이 들어간다. */
export function expectedFactLine(charts: Chart[]): string {
  return joinFactLines(charts)
}

function joinFactLines(charts: Chart[]): string {
  if (charts.length === 1) return factLine(charts[0], true)
  return `${factLine(charts[0], false)} || ${factLine(charts[1], true)}`
}

export function honorific(nickname: string): string {
  return nickname.endsWith('님') ? nickname : `${nickname}님`
}

/** 손님 라벨을 닉네임으로 바꾸고 factLine을 닉네임이 든 문자열로 바꾼다. 캐시에는 바꾸기 전 것을 둔다. */
export function renderForGuests(reading: Reading, charts: Chart[]): Reading {
  const labels = guestLabels(charts.length)
  const names = new Map(labels.map((label, index) => [label, honorific(charts[index].nickname)]))
  // 긴 라벨(손님A)을 먼저 본다. 모델이 '손님님'이라고 써도 님이 겹치지 않게 뒤의 '님'을 같이 먹는다.
  const pattern = new RegExp(`(${[...labels].sort((a, b) => b.length - a.length).join('|')})님?`, 'g')
  const swap = (text: string) => text.replace(pattern, (_, label: string) => names.get(label) ?? label)
  return {
    ...reading,
    intro: swap(reading.intro),
    summary: swap(reading.summary),
    ...(reading.keywords === undefined ? {} : { keywords: reading.keywords.map(swap) }),
    sections: reading.sections.map((section) => ({
      ...section,
      title: swap(section.title),
      ...(section.basis === undefined ? {} : { basis: swap(section.basis) }),
      body: swap(section.body),
    })),
    scores: reading.scores.map((score) => ({
      ...score,
      label: swap(score.label),
      ...(score.note === undefined ? {} : { note: swap(score.note) }),
    })),
    lucky: { ...reading.lucky, ...(reading.lucky.note === undefined ? {} : { note: swap(reading.lucky.note) }) },
    months: reading.months?.map((month) => ({ ...month, keyword: swap(month.keyword), body: swap(month.body) })),
    outro: swap(reading.outro),
    factLine: expectedFactLine(charts),
  }
}

export interface FactsOptions {
  theme: ThemeId | 'compatibility'
  preview: boolean
  /** 긴 본편의 조각. 없으면 whole. 월운 줄은 열두 달 조각에만, 행운 기준은 lucky를 쓰는 조각에만 싣는다. */
  part?: PartId
  /** 행운 기준 줄을 싣는가. 궁합은 첫째 손님만 싣는다(lucky는 첫째 손님 기준이다). 없으면 싣는다. */
  lucky?: boolean
}

/**
 * 프롬프트에 넣는 사실. 차트 JSON 전체가 아니라 주제에 필요한 줄만 적는다.
 * 여기 없는 간지는 모델이 쓸 이유가 없다. 생년월일, 출생지, 닉네임은 넣지 않는다.
 * 간지는 한글 읽기로만 적는다. 풀이에 한자를 쓰지 않으므로(factLine만 예외) 재료에도 한자를 두지 않는다.
 */
export function chartFacts(chart: Chart, label: string, options: FactsOptions): string {
  const active = chart.daeun.activeIn2027
  const piece = options.part ?? 'whole'
  const lines: string[] = []
  lines.push(
    `[${label}] ${chart.gender === 'male' ? '남성' : '여성'}. 2027년에 만 ${active.age}세(세는나이 ${active.koreanAge}).`,
  )

  if (options.preview) {
    lines.push(
      `원국: 연주 ${brief(chart.pillars.year)} 월주 ${brief(chart.pillars.month)} 일주 ${brief(chart.pillars.day)} 시주 ${chart.pillars.hour ? brief(chart.pillars.hour) : '없음(태어난 시간 모름)'}`,
      `일간: ${part(chart.pillars.day.stem)}`,
    )
  } else {
    lines.push(
      `연주 ${detail(chart.pillars.year)}`,
      `월주 ${detail(chart.pillars.month)}`,
      `일주 ${detail(chart.pillars.day)}`,
      chart.pillars.hour ? `시주 ${detail(chart.pillars.hour)}` : '시주 없음(태어난 시간 모름). 시주와 시간대 이야기는 하지 않는다.',
    )
  }
  const e = chart.elements
  lines.push(`표면 오행(${chart.pillars.hour ? 8 : 6}글자): 목 ${e.목} 화 ${e.화} 토 ${e.토} 금 ${e.금} 수 ${e.수}`)
  lines.push(tenGodLine(chart))

  if (!options.preview) {
    lines.push(`공망: ${chart.voidBranches.map((branch) => branch.ko).join('')}`)
    lines.push(daeunLine(chart))
  }

  const seun = chart.tenGods2027.seun
  const before = chart.tenGods2027.beforeLichun
  const fortune = chart.fortune2027
  if (hasChristmas(options.theme)) lines.push(christmasLine(chart))
  lines.push(
    options.preview
      ? `2027 세운: ${fortune.pillarKo} ${seun.stem}/${seun.branch}.`
      : `2027 세운: ${fortune.pillarKo} ${seun.stem}/${seun.branch}. 입춘 ${fortune.lichun}부터다. 그 전은 ${fortune.beforeLichun.yearKo} ${before.stem}/${before.branch}.`,
  )

  if (wantsMonths(options)) {
    const months = chart.tenGods2027.months.map((month, index) => {
      const from = fortune.months[index].from
      const date = `${from.startsWith('2028') ? '2028 ' : ''}${Number(from.slice(5, 7))}/${Number(from.slice(8, 10))}`
      return `${date} ${fortune.months[index].pillarKo} ${month.stem}·${month.branch}`
    })
    // 1월은 입춘 전이라 위 12절월에 없다. 십신을 같이 적지 않으면 모델이 1월 점수의 근거를 스스로 셈한다.
    const early = chart.tenGods2027.previousJeol
    const late = chart.tenGods2027.beforeLichunMonth
    lines.push(
      `2027 월운(절월이 시작하는 날, 간지, 십신 천간·지지): ${months.join(', ')}. 1월은 ${Number(fortune.previousJeol.until.slice(8, 10))}일까지 ${fortune.previousJeol.pillarKo} ${early.stem}·${early.branch}, 그 뒤 입춘 전까지 ${fortune.beforeLichun.pillarKo} ${late.stem}·${late.branch}.`,
    )
  }

  if ((piece === 'whole' || piece === 'opening') && options.lucky !== false) lines.push(luckyLine(chart))

  // 전제는 차트의 caveats를 옮기지 않고 프롬프트에 맞는 문장으로 따로 적는다.
  if (chart.clock.dayShift !== 0 && chart.timeKnown) {
    lines.push(
      `전제: ${chart.options.trueSolarTime ? '진태양시' : '표준시'} 보정으로 자정을 넘어, 일주는 태어난 날의 ${chart.clock.dayShift < 0 ? '전날' : '다음 날'} 기준이다.`,
    )
  }
  if (chart.input.birthplace?.source === 'default-seoul') lines.push('전제: 출생지 경도를 몰라 서울 경도로 잡았다.')
  const boundary = chart.boundary
  if (boundary && chart.uncertain.length > 0) {
    const yearToo = chart.uncertain.includes('year')
    const side = (value: typeof boundary.before) =>
      `${yearToo ? `연주 ${value.year.ko}·` : ''}월주 ${value.month.ko}`
    const used = boundary.used === 'before' ? boundary.before : boundary.after
    const other = boundary.used === 'before' ? boundary.after : boundary.before
    const names = (['year', 'month', 'daeun'] as const)
      .filter((key) => chart.uncertain.includes(key))
      .map((key) => ({ year: '연주', month: '월주', daeun: '대운' })[key])
      .join('·')
    lines.push(
      `불확실: ${names}. ${boundary.reason === 'unknown-time' ? `태어난 날에 ${boundary.term} 절입이 있는데 시간을 모른다` : `태어난 시각이 ${boundary.term} 절입과 2분 안이다`}. 위 값은 ${boundary.term} ${boundary.used === 'before' ? '전' : '후'} 기준(${side(used)})이고, ${boundary.term} ${boundary.used === 'before' ? '후' : '전'}라면 ${side(other)}이며 대운도 달라진다.`,
      piece === 'whole' || piece === 'opening'
        ? `단정하지 않는다. summary나 첫 section에서 "태어난 때가 ${boundary.term} 무렵이라 사주의 기둥 하나가 달라질 수 있어요"라는 뜻을 한 번 밝히고(${boundary.term}이라는 이름을 적는다), 이 값에 기대는 풀이는 "~일 수 있어요"로 쓴다.`
        : `단정하지 않는다. 값이 달라질 수 있다는 안내는 여는 부분에서 한다. 여기서는 되풀이하지 않고, 이 값에 기대는 풀이만 "~일 수 있어요"로 쓴다.`,
    )
  }
  return lines.join('\n')
}

/**
 * 크리스마스는 2027 입춘 전이라 그날의 세운은 丙午이고, 월운은 대설에 시작한 자월이다.
 * 이틀의 일진은 계산하지 않는다. 그래서 24일과 25일을 가르는 근거는 싣지 않는다.
 */
function christmasLine(chart: Chart): string {
  const month = chart.fortune2027.previousJeol
  const year = chart.tenGods2027.beforeLichun
  const monthGods = chart.tenGods2027.previousJeol
  const day = (value: string) => `${Number(value.slice(5, 7))}/${Number(value.slice(8, 10))}`
  return `크리스마스(${FORTUNE_YEAR - 1}년 12월 24일·25일): 세운 ${month.yearKo} ${year.stem}/${year.branch}, 월운 ${month.pillarKo} ${monthGods.stem}/${monthGods.branch}. 이 월운은 ${day(month.from)}부터 ${day(month.until)} 전까지다.`
}

export function wantsMonths(options: FactsOptions): boolean {
  const part = options.part ?? 'whole'
  return !options.preview && hasMonths(options.theme) && (part === 'whole' || part === 'months')
}

const LUCKY_BY_ELEMENT = {
  목: '초록 계열, 동쪽, 숫자 3 또는 8',
  화: '붉은 계열, 남쪽, 숫자 2 또는 7',
  토: '노랑·모래색 계열, 중앙, 숫자 5 또는 10',
  금: '흰색 계열, 서쪽, 숫자 4 또는 9',
  수: '검정·남색 계열, 북쪽, 숫자 1 또는 6',
} as const

/**
 * 행운 칸의 기준. 표면 오행에서 가장 적은 오행(같으면 목·화·토·금·수 순서로 앞의 것)을 보태는 쪽이다.
 * 사주 계산이 아니라 개수의 최솟값이고, 같은 사람이 주제마다 다른 색을 받지 않게 서버가 정한다.
 */
export function weakestElement(chart: Chart): '목' | '화' | '토' | '금' | '수' {
  const order = ['목', '화', '토', '금', '수'] as const
  let weakest: (typeof order)[number] = order[0]
  for (const element of order) if (chart.elements[element] < chart.elements[weakest]) weakest = element
  return weakest
}

function luckyLine(chart: Chart): string {
  const weakest = weakestElement(chart)
  return `행운 기준: 표면 오행에서 가장 적은 ${weakest}(${chart.elements[weakest]}개)을 보탠다. ${LUCKY_BY_ELEMENT[weakest]}.`
}

function brief(pillar: PillarJson): string {
  return pillar.ko
}

function part(value: PillarJson['stem']): string {
  return `${value.ko}(${value.element}·${value.yinYang})`
}

const TEN_GOD_GROUPS = [
  ['비겁', ['비견', '겁재']],
  ['식상', ['식신', '상관']],
  ['재성', ['편재', '정재']],
  ['관성', ['편관', '정관']],
  ['인성', ['편인', '정인']],
] as const

/**
 * 일간을 뺀 원국 글자의 십신을 묶음별로 센 줄. 무엇이 많고 무엇이 없는지를 모델이 스스로 세지 않게 서버가 적는다.
 * 많은 것부터 적고, 같으면 비겁·식상·재성·관성·인성의 순서다.
 */
function tenGodLine(chart: Chart): string {
  const pillars = [chart.pillars.year, chart.pillars.month, chart.pillars.day, chart.pillars.hour].filter((pillar) => pillar !== null)
  const names = pillars.flatMap((pillar) => (pillar === chart.pillars.day ? [pillar.tenGod.branch] : [pillar.tenGod.stem, pillar.tenGod.branch]))
  const groups = TEN_GOD_GROUPS.map(([group, members]) => {
    const counts = members.map((member) => ({ member, count: names.filter((name) => name === member).length }))
    const total = counts.reduce((sum, item) => sum + item.count, 0)
    const inside = counts.filter((item) => item.count > 0).map((item) => `${item.member} ${item.count}`)
    return { total, text: total === 0 ? `${group} 없음` : `${group} ${total}(${inside.join('·')})` }
  })
  const sorted = [...groups].sort((a, b) => b.total - a.total)
  return `십신 분포(일간을 뺀 ${names.length}글자): ${sorted.map((group) => group.text).join(', ')}`
}

function detail(pillar: PillarJson): string {
  return `${brief(pillar)}: ${part(pillar.stem)} ${pillar.tenGod.stem} / ${part(pillar.branch)} ${pillar.tenGod.branch}`
}

function daeunLine(chart: Chart): string {
  const daeun = chart.daeun
  const active = daeun.activeIn2027
  const head = `대운: ${daeun.label}, 대운수 ${daeun.startAge}(만 나이).`
  if (!active.pillar) {
    const first = daeun.pillars[0]
    return active.age < daeun.startAge && first
      ? `${head} 2027년은 첫 대운 전이다. 첫 대운 ${first.ko}는 만 ${first.age}세부터.`
      : `${head} 2027년에 걸린 대운은 없다.`
  }
  const index = daeun.pillars.findIndex((item) => item.age === active.pillar?.age)
  const current = daeun.pillars[index]
  const next = daeun.pillars[index + 1]
  const tenGods = (item: (typeof daeun.pillars)[number]) => `${item.tenGodStem}/${item.tenGodBranch}`
  const parts = [head]
  if (active.changesIn2027 && active.previous) {
    parts.push(
      `2027년 생일 무렵 ${active.previous.ko} 대운에서 ${current.ko}(${tenGods(current)}) 대운으로 바뀐다.`,
    )
  } else if (active.changesIn2027) {
    parts.push(`2027년 생일 무렵 첫 대운 ${current.ko}(${tenGods(current)})가 시작한다.`)
  } else {
    parts.push(`2027년 대운 ${current.ko}(만 ${current.age}~${current.age + 9}세, ${tenGods(current)}).`)
  }
  if (next) parts.push(`다음 ${next.ko}(만 ${next.age}세부터, ${tenGods(next)}).`)
  return parts.join(' ')
}

const SEAT_KO: Record<'year' | 'month' | 'day' | 'hour', string> = { year: '연', month: '월', day: '일', hour: '시' }
const PILLAR_KO = { year: '연주', month: '월주', day: '일주', hour: '시주' } as const
const ELEMENT_ORDER = ['목', '화', '토', '금', '수'] as const

/** 그 밖의 맞물림을 프롬프트에 적는 최대 개수. 다 적으면 모델이 사소한 원진·파를 앞세운다. */
export const PAIR_OTHERS_MAX = 4
/** 그 밖의 맞물림을 고르는 순서. 합과 충을 먼저, 일주·월주가 든 짝을 먼저 둔다. */
const KIND_RANK = ['천간합', '육합', '충', '천간충', '반합', '방합', '형', '원진', '파', '해', '삼합'] as const
const SEAT_RANK = { day: 0, month: 1, year: 2, hour: 3 } as const

/** 두 글자는 늘 '·'로 띄운다. 붙여 쓰면 '신해'처럼 간지로 읽혀 쉬운 말 검사가 차트에 없는 간지로 거절한다. */
export function pairRelationText(relation: PairRelation): string {
  return `${relation.ko[0]}·${relation.ko[1]} ${relation.kind}${relation.element ? `(${relation.element})` : ''}`
}

export function pickPairOthers(others: PairRelation[]): PairRelation[] {
  const rank = (relation: PairRelation) => [
    KIND_RANK.indexOf(relation.kind as (typeof KIND_RANK)[number]),
    Math.min(SEAT_RANK[relation.positions[0]], SEAT_RANK[relation.positions[1]]),
    SEAT_RANK[relation.positions[0]] + SEAT_RANK[relation.positions[1]],
  ]
  return [...others]
    .map((relation, index) => ({ relation, index, key: rank(relation) }))
    .sort((x, y) => x.key[0] - y.key[0] || x.key[1] - y.key[1] || x.key[2] - y.key[2] || x.index - y.index)
    .slice(0, PAIR_OTHERS_MAX)
    .map((item) => item.relation)
}

/**
 * 궁합의 [두 사람 사이]. calculatePair()의 값을 한글로만 적는다(한자는 factLine에만 있다).
 * 미리보기에는 일간, 일지, 채움만 싣는다. 본편에는 연지(띠), 그 밖의 맞물림, 보지 않은 자리까지 싣는다.
 */
export function pairFacts(pair: Pair, preview: boolean): string {
  const [first, second] = guestLabels(2)
  const who = (index: Who) => (index === 0 ? first : second)
  const lines = ['[두 사람 사이] 두 원국의 글자를 한 자리씩 짝지어 표에서 찾은 값이다. 여기 없는 합·충·형·파·해·원진은 쓰지 않는다.']

  const day = pair.dayStem
  if (day) {
    const flow =
      day.flow.kind === '같음'
        ? `두 일간의 오행이 ${josa(day.elements[0], '으로', '로')} 같다.`
        : `${who(day.flow.from)}의 ${josa(day.elements[day.flow.from], '이', '가')} ${who((1 - day.flow.from) as Who)}의 ${josa(day.elements[1 - day.flow.from], '을', '를')} ${day.flow.kind === '생' ? '생한다' : '극한다'}.`
    const relation = day.relation ? ` 두 일간은 ${pairRelationText(day.relation)}이다.` : ''
    lines.push(
      `일간: ${first} ${day.ko[0]}(${day.elements[0]}), ${second} ${day.ko[1]}(${day.elements[1]}). ${flow} ${first}에게 ${josa(second, '은', '는')} ${day.tenGods[0]}, ${second}에게 ${josa(first, '은', '는')} ${day.tenGods[1]}.${relation}`,
    )
  } else {
    lines.push('일간: 일주가 갈려 보지 않았다.')
  }
  lines.push(`일지: ${seatLine(pair.dayBranch, '일주가 갈려 보지 않았다')}`)
  if (!preview) lines.push(`연지(띠): ${seatLine(pair.yearBranch, '연주가 갈려 보지 않았다')}`)

  const fills = pair.fills
    .slice()
    .sort((x, y) => x.to - y.to || ELEMENT_ORDER.indexOf(x.element) - ELEMENT_ORDER.indexOf(y.element))
    .map((fill) => `${who(fill.to)}에게 ${fill.level === '없음' ? '없는' : '모자란'} ${josa(fill.element, '을', '를')} ${josa(who((1 - fill.to) as Who), '이', '가')} ${fill.giverCount}개 가졌다`)
  lines.push(`채움: ${fills.length > 0 ? `${fills.join('. ')}.` : '한쪽에 없거나 모자란 오행을 상대가 넉넉히 가진 경우가 없다.'}`)

  if (!preview) {
    const picked = pickPairOthers(pair.others)
    const seat = (relation: PairRelation, index: 0 | 1) =>
      `${who(index)} ${SEAT_KO[relation.positions[index]]}${relation.layer === 'stem' ? '간' : '지'}`
    lines.push(
      picked.length === 0
        ? '그 밖의 맞물림: 없다.'
        : `그 밖의 맞물림(모두 ${pair.others.length}개 중 ${picked.length}개): ${picked.map((relation) => `${josa(seat(relation, 0), '과', '와')} ${seat(relation, 1)}의 ${pairRelationText(relation)}`).join(', ')}.`,
    )
    if (pair.skipped.length > 0) {
      const skipped = pair.skipped.map(
        (item) => `${who(item.who)} ${PILLAR_KO[item.position]}(${item.reason === 'unknown' ? '태어난 시간 모름' : '갈릴 수 있음'})`,
      )
      lines.push(`보지 않은 자리: ${skipped.join(', ')}. 이 자리의 관계는 말하지 않는다.`)
    }
  }
  return lines.join('\n')
}

function seatLine(relations: PairRelation[] | null, skipped: string): string {
  if (relations === null) return skipped
  return relations.length === 0 ? '적을 관계가 없다.' : `${relations.map(pairRelationText).join(', ')}.`
}

/** 받침이 있으면 withFinal, 없으면 without. 'ㄹ' 받침 뒤의 '으로'는 '로'다. */
function josa(word: string, withFinal: string, without: string): string {
  const code = (word.at(-1) ?? '').charCodeAt(0) - 0xac00
  if (code < 0 || code > 11171) return `${word}${without}`
  const final = code % 28
  if (final === 0 || (withFinal === '으로' && final === 8)) return `${word}${without}`
  return `${word}${withFinal}`
}
