import type { Chart } from '@byeolsamak/saju-engine'
import type { ReadingPart } from './schema.js'

type CheckResult = { ok: true } | { ok: false; reason: string; logReason?: string }

/**
 * 기본 풀이(여울이)의 쉬운 말 검사. 근거(용어와 간지)는 칸마다의 basis 한 줄에만 한글로 있고,
 * 본문은 한자와 사주 용어 없이 사람 이야기를 쓴다(persona-voice.ts의 YEOUL_RULES).
 *
 * 용어 목록은 좁게 잡았다. 맞는 문장을 거절하면 모델을 한 번 더 부르고, 또 걸리면 502다.
 * 일반어와 겹치는 말은 잡지 않는다: 상관(상관없이), 편인(~하는 편인 것), 연주(악기 연주), 인성(인성이 좋다),
 * 대운(풀어 쓰면 허용), 지지(지지하다), 간지. 합·충·형·파·해도 한 글자라 일반어(합격, 충분, 형편)와 겹쳐 잡지 않는다.
 * 궁합에서 두 사람 사이의 관계 이름(육합, 원진 등)은 근거 줄에만 쓴다. 장면이 구체적인지, 두루뭉술한지는 검사하지 않는다.
 */
const HAN = /\p{Script=Han}/u

/** 용어 뒤에 붙어도 용어가 그대로 한 낱말인 조사. 그 밖의 한글이 이어지면(일주일, 식상한, 비겁한, 관성대로) 다른 낱말이다. */
const PARTICLE = '(?:이라는|이라서|이라고|이라|이고|이며|에서|으로|에는|에도|이|가|은|는|의|을|를|과|와|도|에|로|인|만)?(?![가-힣])'
const JARGON: RegExp[] = [
  new RegExp(
    `(?<![가-힣])(비견|겁재|식신|편재|정재|편관|정관|정인|원국|월운|공망|십신|십성|월주|시주|오행|천간|재성|관성|비겁|식상|육합|원진|반합|방합|천간합|천간충)${PARTICLE}`,
  ),
  // '3일간', '일주일'은 다른 말이다.
  new RegExp(`(?<![0-9가-힣])(일간|일주)${PARTICLE}`),
  // '세운 계획', '세운 뒤'는 세우다의 꼴이다. 조사가 붙은 것만 본다.
  /(?<![가-힣])(세운)(?:이|은|의|과|에서|에는)(?![가-힣])/,
]

const STEMS = ['갑', '을', '병', '정', '무', '기', '경', '신', '임', '계']
const BRANCHES = ['자', '축', '인', '묘', '진', '사', '오', '미', '신', '유', '술', '해']
/** basis 한 줄에서 낱말로 서 있는 한글 두 글자. 육십갑자(천간과 지지의 음양이 같은 짝)만 간지로 읽는다. */
const KO_WORD = new RegExp(`(?<![가-힣])([${STEMS.join('')}][${BRANCHES.join('')}])(?![가-힣])`, 'g')

function isGanji(word: string): boolean {
  const stem = STEMS.indexOf(word[0] ?? '')
  const branch = BRANCHES.indexOf(word[1] ?? '')
  return stem >= 0 && branch >= 0 && stem % 2 === branch % 2
}

/**
 * 그 사람의 풀이에 나올 수 있는 간지(한글 읽기). 원국, 대운, 2027 세운과 월운, 입춘 전의 해와 달, 절입 경계의 전후 기둥이다.
 * 엔진의 allowedHanja와 같은 범위를 차트의 한글 읽기로 모은다(간지를 새로 만들지 않는다).
 */
function allowedKo(charts: Chart[]): Set<string> {
  const allowed = new Set<string>()
  for (const chart of charts) {
    for (const pillar of [chart.pillars.year, chart.pillars.month, chart.pillars.day, chart.pillars.hour]) {
      if (pillar) allowed.add(pillar.ko)
    }
    for (const item of chart.daeun.pillars) allowed.add(item.ko)
    allowed.add(chart.fortune2027.pillarKo)
    if (chart.boundary) {
      for (const side of [chart.boundary.before, chart.boundary.after]) {
        allowed.add(side.year.ko)
        allowed.add(side.month.ko)
      }
    }
    for (const segment of [chart.fortune2027.previousJeol, chart.fortune2027.beforeLichun, ...chart.fortune2027.months]) {
      allowed.add(segment.yearKo)
      allowed.add(segment.pillarKo)
    }
  }
  return allowed
}

export function checkPlain(reading: ReadingPart, charts: Chart[]): CheckResult {
  const sections = reading.sections ?? []
  const basis = sections.map((section) => section.basis ?? '')
  // 본문: 손님이 읽는 문장. 칸의 제목은 긴 본편에서 서버가 붙이고(대운의 흐름), 근거 줄은 용어를 적는 자리라 뺀다.
  const body = [
    reading.intro ?? '',
    ...(reading.keywords ?? []),
    reading.summary ?? '',
    ...sections.map((section) => section.body),
    ...(reading.scores ?? []).map((score) => score.note ?? ''),
    ...(reading.months ?? []).flatMap((month) => [month.keyword, month.body]),
    reading.lucky?.note ?? '',
    reading.outro ?? '',
  ]
  const written = [...body, ...basis, ...sections.map((section) => section.title), reading.lucky?.color ?? '', reading.lucky?.direction ?? '', reading.lucky?.item ?? '']
  for (const text of written) {
    const han = HAN.exec(text)
    if (han) {
      return {
        ok: false,
        reason: `factLine이 아닌 칸에 한자(${han[0]})가 있다. 한자는 쓰지 않는다. 간지는 basis 한 줄에만 한글 읽기로 적는다.`,
        logReason: 'factLine이 아닌 칸에 한자가 있다.',
      }
    }
  }
  for (const text of body) {
    for (const pattern of JARGON) {
      const found = pattern.exec(text)
      if (found) {
        return {
          ok: false,
          reason: `본문에 사주 용어('${found[1]}')가 있다. 용어와 간지는 basis 한 줄에만 적고, 본문은 그 뜻을 쉬운 말로 풀어 손님의 이야기로 쓴다.`,
        }
      }
    }
  }
  const allowed = allowedKo(charts)
  for (const line of basis) {
    for (const match of line.matchAll(KO_WORD)) {
      if (isGanji(match[1]) && !allowed.has(match[1])) {
        // 틀린 자리에 적힌 간지가 그 사람의 다른 기둥일 수 있다. 로그에는 간지를 적지 않는다.
        return { ok: false, reason: `basis의 간지 ${match[1]}가 [사실]에 없다. [사실]에 적힌 간지만 적는다.`, logReason: 'basis의 간지가 [사실]에 없다.' }
      }
    }
  }
  return { ok: true }
}
