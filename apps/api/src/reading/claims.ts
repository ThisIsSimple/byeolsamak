import { allowedHanja, calculatePair, relationsOf, type Chart } from '@byeolsamak/saju-engine'
import { guestFactLine, guestLabels } from './facts.js'
import type { ReadingPart } from './schema.js'
import { collectText } from './text.js'

const HANJA = '[甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥]'
const STEMS_KO = '갑을병정무기경신임계'
const BRANCHES_KO = '자축인묘진사오미신유술해'
const KO_PAIR = `[${STEMS_KO}][${BRANCHES_KO}]`
const LABELS = ['연주', '월주', '일주', '시주'] as const
const ELEMENT_NAMES = ['목', '화', '토', '금', '수'] as const
type ElementName = (typeof ELEMENT_NAMES)[number]

const HANJA_GANJI = new RegExp(HANJA, 'g')
/**
 * 라벨 뒤의 간지. 1 라벨, 2 조사, 3 쌍점, 4 간지(한자 두 글자 또는 한글 두 글자).
 * 프롬프트가 丙午(병오)처럼 한글 읽기도 주므로 모델이 한글로만 쓸 수 있다.
 * 라벨과 간지는 한 줄 안에 있어야 한다. 제목 끝의 '일주'와 다음 칸의 첫 낱말을 잇지 않는다.
 */
const LABELED = new RegExp(
  `(${LABELS.join('|')})(?:\\([年月日時]柱\\))?(는|은|가|이|의|인)?[ \\t]*([:：])?[ \\t]*(${HANJA}|${KO_PAIR})`,
  'g',
)
/** 간지에 붙어도 간지가 그대로 한 낱말인 말끝. 그 밖의 한글이 이어지면(정해지지, 갑자기, 정미년, 기묘한) 다른 낱말이다. */
const GANJI_ENDING =
  /^(?:예요|이에요|에요|입니다|이고|이며|이라서|이라는|이라고|이라|라서|라는|라고|이니까|이니|인데|이지만|이죠|인|의|은|는|이|가|을|를|와|과|도|로)(?![가-힣])/
/** "乙巳일 수 있어요", "을사일 거예요". '정미일에'(그날)와 가르려고 뒤 낱말까지 본다. */
const GANJI_MAYBE = /^일[ \t](?:수|거|것)/
const THEN_PILLAR_LABEL = new RegExp(`^[ \\t]+(?:${LABELS.join('|')})`)
const THEN_LUCK_LABEL = /^[ \t]+(?:대운|세운|월운)/
const GANJI_BEFORE = new RegExp(`(?:${HANJA}|${KO_PAIR})(?:\\([^)]*\\))?[ \\t]*$`)

const GLOSS = '(?:\\([木火土金水]\\))?'
/** "오행 목 2 화 1 토 3 금 1 수 1", "목 2개, 화 1개, …"처럼 다섯을 차례로 적은 꼴. 공백을 한 곳에서만 받아 되짚기가 길어지지 않게 한다. */
const ELEMENTS = new RegExp(
  ELEMENT_NAMES.map((name) => `${name}${GLOSS}[ \\t]*(\\d+)(?:[ \\t]*개)?`).join('[ \\t,·/]{0,4}'),
  'g',
)
/**
 * "목이 3개", "수(水) 기운은 0개"처럼 하나만 적은 꼴.
 * '변수 2개'는 앞 글자로, '금 기운은 6개월'과 '화가 2개 더 들어와요'는 뒤 글자로 거른다.
 */
const ONE_ELEMENT = new RegExp(
  `(?<![가-힣])(${ELEMENT_NAMES.join('|')})${GLOSS}(?:[ \\t]?기운)?(?:이|가|은|는|도)?[ \\t]*(\\d+)[ \\t]*개(?![월년])(?![ \\t]*더)`,
  'g',
)
/** '수'는 숫자라는 뜻으로도 흔히 쓴다('경우의 수는 2개', '큰 수 9개'). 오행을 말하는 문장에서만 개수로 읽는다. */
const WATER_CUE = /오행|원국|사주|팔자|기운|[木火土金水]/

/** 육십갑자는 천간과 지지의 음양이 같다. 정오(丁午)처럼 어긋난 짝은 간지가 아니다. */
function isKoGanji(value: string): boolean {
  const stem = STEMS_KO.indexOf(value[0] ?? '')
  const branch = BRANCHES_KO.indexOf(value[1] ?? '')
  return stem >= 0 && branch >= 0 && stem % 2 === branch % 2
}

/** owner는 궁합에서 "첫째 손님의 일주 …"처럼 라벨 바로 앞에 손님을 적었을 때 그 손님의 순서다. */
type LabeledClaim = { label: string; ganji: string; script: 'hanja' | 'ko'; owner?: number }

const PAIR = guestLabels(2)
/**
 * "첫째 손님의 일주", "둘째 손님 월주". 라벨에 바로 붙은 것만 본다(2 손님).
 * "첫째 손님은 일주 庚辰인 둘째 손님과"는 누구의 것인지 가르지 않는다.
 * "첫째 손님과 둘째 손님의 일주는 乙巳와 庚辰"처럼 둘을 묶어 말하면(1 앞의 손님) 한 사람의 것이 아니다.
 */
const OWNER_BEFORE = new RegExp(`(?:(${PAIR.join('|')})(?:과|와|이랑|,|·)?[ \\t]*)?(${PAIR.join('|')})의?[ \\t]*$`)

/**
 * 라벨이 그 간지를 가리키는 자리만 고른다. 틀린 풀이를 놓치는 것보다 맞는 문장을 거절하는 쪽이 비싸다
 * (모델을 한 번 더 부르고, 또 걸리면 502). 그래서 애매하면 주장으로 치지 않는다.
 */
function labeledClaims(text: string): LabeledClaim[] {
  const claims: LabeledClaim[] = []
  for (const match of text.matchAll(LABELED)) {
    const [whole, label, particle, colon, ganji] = match
    const script = STEMS_KO.includes(ganji[0]) ? 'ko' : 'hanja'
    if (script === 'ko' && !isKoGanji(ganji)) continue
    const explicit = Boolean(particle || colon)
    const before = text.slice(Math.max(0, match.index - 24), match.index)
    const rest = text.slice(match.index + whole.length, match.index + whole.length + 12)
    if (!isClaim(explicit, before, rest)) continue
    const [, together, named] = before.match(OWNER_BEFORE) ?? []
    claims.push({ label, ganji, script, ...(named && !together ? { owner: PAIR.indexOf(named) } : {}) })
  }
  return claims
}

function isClaim(explicit: boolean, before: string, rest: string): boolean {
  if (GANJI_ENDING.test(rest) || GANJI_MAYBE.test(rest)) return true
  // 정해지지, 갑자기, 정미년, 임인월, 기묘한
  if (/^[가-힣]/.test(rest)) return false
  // 글의 끝, 줄바꿈, 문장부호, 괄호
  if (!/^[ \t]+[가-힣]/.test(rest)) return true
  // "일주가 정미 세운을 만나면", "병오 일주 경자 대운": 간지는 뒤의 것이다
  if (THEN_LUCK_LABEL.test(rest)) return false
  // "일주는 갑자 월주는 기묘"는 일주의 것, "병오 일주 기묘 월주"는 월주의 것
  if (THEN_PILLAR_LABEL.test(rest)) return explicit
  // "일주가 정해 주는", "일주가 丁未 해를 만나면"은 주장이 아니다. "일주 을사 손님"은 주장이다. "신해 일주 정미 해"는 아니다.
  return !explicit && !GANJI_BEFORE.test(before)
}

/**
 * 모델 출력(손님 라벨이 든 상태)을 차트와 대조한다. 조각이면 있는 칸만 본다.
 * factLine은 guestFactLine(charts)와 같아야 한다(factLine을 싣는 조각에서만). 닉네임으로 바꾸는 것은 이 검사 뒤다.
 */
export function checkClaims(
  reading: ReadingPart,
  charts: Chart[],
): { ok: true } | { ok: false; reason: string; logReason?: string } {
  const expected = guestFactLine(charts)
  if (reading.factLine !== undefined && reading.factLine !== expected) {
    // 모델에게는 맞는 문자열을 알려 주지만, 그 문자열은 손님의 기둥 전부라 로그에는 적지 않는다.
    const logReason = 'factLine이 [factLine]과 다릅니다.'
    return { ok: false, reason: `${logReason} 이 문자열을 그대로 넣는다: ${expected}`, logReason }
  }
  const text = collectText(reading)
  const allowed = allowedHanja(charts)
  const unknown = [...text.matchAll(HANJA_GANJI)].map((match) => match[0]).filter((ganji) => !allowed.has(ganji))
  if (unknown.length > 0) {
    return { ok: false, reason: `차트에 없는 간지: ${[...new Set(unknown)].join(', ')}` }
  }
  return checkPillarAndElementClaims(text, charts)
}

type NatalFacts = Pick<Chart, 'pillars' | 'boundary' | 'elements'>

export function checkPillarAndElementClaims(text: string, charts: NatalFacts[]): { ok: true } | { ok: false; reason: string; logReason?: string } {
  for (const { label, ganji, script, owner } of labeledClaims(text)) {
    // 궁합에서 손님을 짚어 말했으면 그 손님의 기둥이어야 한다. 짚지 않았으면 둘 중 한 사람의 것이면 된다.
    const named = charts.length === PAIR.length && owner !== undefined
    const whose = named ? [charts[owner]] : charts
    const who = named ? `${PAIR[owner]}의 ` : ''
    if (label === '시주' && whose.every((chart) => chart.pillars.hour === null)) {
      return { ok: false, reason: `${who ? `${who}시간을 모르는데 시주를 썼습니다.` : '시간을 모르는 차트에 시주를 썼습니다.'}` }
    }
    if (!whose.some((chart) => pillarOptions(chart, label).some((pillar) => pillar[script] === ganji))) {
      // 틀린 자리에 적힌 간지가 그 사람의 다른 기둥(또는 상대의 기둥)일 수 있다. 로그에는 간지를 적지 않는다.
      return {
        ok: false,
        reason: `${who}${label} ${ganji}가 계산 결과와 다릅니다.`,
        logReason: `${who}${label} 간지가 계산 결과와 다릅니다.`,
      }
    }
  }
  for (const match of text.matchAll(ELEMENTS)) {
    const counts = match.slice(1, 6).map(Number)
    if (!charts.some((chart) => ELEMENT_NAMES.every((name, index) => chart.elements[name] === counts[index]))) {
      return { ok: false, reason: '오행 개수가 계산 결과와 다릅니다.' }
    }
  }
  for (const sentence of text.split(/[.!?\n]+/)) {
    for (const match of sentence.matchAll(ONE_ELEMENT)) {
      const name = match[1] as ElementName
      if (name === '수' && !WATER_CUE.test(sentence)) continue
      const count = Number(match[2])
      // 궁합에서는 "두 사람 합쳐 화가 5개"처럼 둘을 더해 말할 수 있다.
      const total = charts.length > 1 ? charts.reduce((sum, chart) => sum + chart.elements[name], 0) : null
      if (count !== total && !charts.some((chart) => chart.elements[name] === count)) {
        return { ok: false, reason: `오행 ${name} ${match[2]}개가 계산 결과와 다릅니다.` }
      }
    }
  }
  return { ok: true }
}

type Ganji = { ko: string; hanja: string }

/** 그 라벨로 불러도 되는 간지. 절입 경계로 불확실한 연주·월주는 전후 값 둘 다 된다. */
function pillarOptions(chart: NatalFacts, label: string): Ganji[] {
  const boundary = chart.boundary
  if (label === '연주') return [chart.pillars.year, ...(boundary ? [boundary.before.year, boundary.after.year] : [])]
  if (label === '월주') return [chart.pillars.month, ...(boundary ? [boundary.before.month, boundary.after.month] : [])]
  if (label === '일주') return [chart.pillars.day]
  if (label === '시주') return chart.pillars.hour ? [chart.pillars.hour] : []
  return []
}

/**
 * 절입 경계 차트는 그 절 이름을 한 번은 말해야 한다(연주·월주가 달라질 수 있다는 안내).
 * 안내는 summary나 첫 칸의 일이라, summary가 없는 조각(영역, 열두 달)에는 묻지 않는다.
 */
export function checkUncertain(reading: ReadingPart, charts: Chart[]): { ok: true } | { ok: false; reason: string } {
  if (reading.summary === undefined) return { ok: true }
  const text = collectText(reading)
  for (const chart of charts) {
    if (chart.uncertain.length === 0 || !chart.boundary) continue
    if (!text.includes(chart.boundary.term)) {
      return {
        ok: false,
        reason: `${chart.boundary.term} 절입 경계라 연주·월주가 달라질 수 있다는 말이 없다. summary나 첫 section에 한 번 밝힌다.`,
      }
    }
  }
  return { ok: true }
}

const PAIR_BRANCH_KINDS = ['육합', '반합', '방합', '삼합', '원진', '합', '충', '형', '파', '해'] as const
const PAIR_STEM_KINDS = ['천간합', '천간충', '합', '충'] as const
/** 근거 줄의 "해·사 충", "자축 육합", "인 · 오 반합". 1·2 두 글자, 3 관계. 관계 낱말 뒤에 한글이 이어지면(충분, 합격, 형편, 해요) 다른 낱말이다. */
const PAIR_BRANCH_CLAIM = new RegExp(
  `(?<![가-힣])([${BRANCHES_KO}])[ \\t]*[·・]?[ \\t]*([${BRANCHES_KO}])[ \\t]*(${PAIR_BRANCH_KINDS.join('|')})(?![가-힣])`,
  'g',
)
const PAIR_STEM_CLAIM = new RegExp(
  `(?<![가-힣])([${STEMS_KO}])[ \\t]*[·・]?[ \\t]*([${STEMS_KO}])[ \\t]*(${PAIR_STEM_KINDS.join('|')})(?![가-힣])`,
  'g',
)

/**
 * 궁합의 근거 줄(basis)에 적은 두 사람 사이의 관계가 calculatePair()에 있는가. 본문은 보지 않는다(본문에는 용어를 쓰지 않는다).
 * 두 글자와 관계가 붙어 있는 꼴만 읽는다. '합'은 육합·반합·방합(천간이면 천간합), '충'은 충(천간이면 천간충) 어느 것이든 된다.
 * 한 사람의 원국 안의 관계도 근거 줄에 올 수 있으므로, 원국 안에서 이루어지는 관계면 통과한다.
 */
export function checkPairClaims(reading: ReadingPart, charts: Chart[]): { ok: true } | { ok: false; reason: string; logReason: string } {
  if (charts.length !== 2) return { ok: true }
  const basis = (reading.sections ?? []).map((section) => section.basis ?? '').join('\n')
  if (basis === '') return { ok: true }
  const pair = calculatePair(charts[0], charts[1])
  const known = [
    ...(pair.dayStem?.relation ? [pair.dayStem.relation] : []),
    ...(pair.dayBranch ?? []),
    ...(pair.yearBranch ?? []),
    ...pair.others,
    ...charts.flatMap((chart) =>
      relationsOf(chart).map((relation) => ({
        kind: relation.kind,
        layer: relation.layer,
        ko: relation.chars.map((char) => KO_OF_HANJA[char] ?? char),
      })),
    ),
  ]
  const matches = (layer: 'stem' | 'branch', a: string, b: string, word: string) =>
    known.some((relation) => {
      if (relation.layer !== layer) return false
      const same = relation.ko.length >= 2 && relation.ko.includes(a) && relation.ko.includes(b) && (a !== b || relation.ko.filter((ko) => ko === a).length >= 2)
      if (!same) return false
      if (word === '합') return relation.kind.endsWith('합')
      if (word === '충') return relation.kind === '충' || relation.kind === '천간충'
      return relation.kind === word
    })
  for (const [layer, pattern] of [['branch', PAIR_BRANCH_CLAIM], ['stem', PAIR_STEM_CLAIM]] as const) {
    for (const match of basis.matchAll(pattern)) {
      const [whole, a, b, word] = match
      if (!matches(layer, a, b, word)) {
        return {
          ok: false,
          reason: `근거 줄의 '${whole.trim()}'는 [두 사람 사이]에 없는 관계다. [두 사람 사이]에 적힌 관계만 '○·○ 관계' 꼴로 적는다.`,
          // 두 글자 가운데 하나는 손님의 실제 글자일 수 있다. 로그에는 글자 없이 사건만 남긴다.
          logReason: '근거 줄에 [두 사람 사이]에 없는 관계가 있습니다.',
        }
      }
    }
  }
  return { ok: true }
}

const KO_OF_HANJA: Record<string, string> = Object.fromEntries(
  [...'甲乙丙丁戊己庚辛壬癸'].map((char, index) => [char, STEMS_KO[index]]).concat([...'子丑寅卯辰巳午未申酉戌亥'].map((char, index) => [char, BRANCHES_KO[index]])),
)
