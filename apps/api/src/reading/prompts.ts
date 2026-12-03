import type { Chart } from '@byeolsamak/saju-engine'
import type { LlmMessage } from '../llm/types.js'
import { readingIsMinor } from './age.js'
import { chartFacts, guestFactLine, guestLabels, wantsMonths } from './facts.js'
import { CHILD_INSTRUCTIONS, THEMES, hasChristmas, type ThemeId } from './themes.js'

export interface PromptInput {
  theme: ThemeId | 'compatibility'
  preview: boolean
  charts: Chart[]
  retry?: { reason: string; previous: string }
}

/** mock 제공자가 읽는 구조화 입력. 차트의 닉네임은 손님 라벨로 바뀌어 있다. */
export interface PromptContext {
  theme: ThemeId | 'compatibility'
  preview: boolean
  charts: Chart[]
  factLine: string
}

export function promptContext(input: PromptInput): PromptContext {
  const labels = guestLabels(input.charts.length)
  return {
    theme: input.theme,
    preview: input.preview,
    charts: input.charts.map((chart, index) => ({ ...chart, nickname: labels[index] })),
    factLine: guestFactLine(input.charts),
  }
}

export function buildMessages(input: PromptInput): LlmMessage[] {
  const messages: LlmMessage[] = [
    { role: 'system', content: SYSTEM },
    { role: 'user', content: userPrompt(input) },
  ]
  if (input.retry) {
    messages.push({
      role: 'user',
      content: [
        '이전 출력은 검증에 실패했다. 아래 이유를 고쳐 JSON 전체를 다시 출력한다.',
        `실패 이유: ${input.retry.reason}`,
        '이전 출력(참고):',
        input.retry.previous.slice(0, 1200),
      ].join('\n'),
    })
  }
  return messages
}

const SYSTEM = `너는 별사막의 사주 풀이를 한국어로 쓴다. 기둥, 오행 개수, 십신, 대운, 세운, 월운은 이미 계산되어 [사실]에 있다.
사실:
- [사실]에 적힌 간지, 십신, 오행 개수, 나이만 쓴다. 다시 계산하거나 새로 만들지 않는다. 한자 간지 두 글자는 [사실]에 있는 것만 쓴다.
- [사실]에 없는 신살, 격국, 용신, 합·충·형, 지장간을 있는 것처럼 단정하지 않는다.
- 연주·월주·일주·시주라는 말은 원국 기둥에만 붙인다. 오행 개수는 표면 글자만 센 값이다.
- factLine에는 [factLine]의 문자열을 한 글자도 바꾸지 않고 넣는다.
말투:
- 여울이(모래색 털, 큰 귀의 사막여우 점술사)의 말은 intro와 outro에만 쓴다. intro는 [장면]에 적힌 소재 하나로 연다. '텐트 등불', '귀를 쫑긋', '달콤한 대추야자'를 풀이마다 되풀이하지 않는다. outro는 풀이에서 가장 중요한 한 가지를 여울이의 말로 다시 건네고, '응원할게요'로 끝내지 않는다.
- summary, sections, months, scores의 note는 여울이 대사가 아니라 풀이다. 모두 해요체(~해요, ~예요, ~돼요)로 쓰고 '~습니다', '~입니다'로 끝내지 않는다. 문장마다 근거(어느 기둥·십신·오행·대운·세운인지)가 보이게 쓴다.
- 손님은 [사실]의 라벨(손님, 궁합이면 첫째 손님·둘째 손님)로만 부르고 '님'을 덧붙이지 않는다. 당신, 그대라고 부르지 않는다. 이름을 지어내지 않는다. '손님'이라는 낱말은 이 사람을 부를 때만 쓴다. 가게에 오는 사람 같은 다른 뜻으로는 '고객', '사람들'이라고 쓴다.
- 같은 말을 되풀이하지 않는다. 좋은 말만 늘어놓지 말고 무엇을 언제 어떻게 하면 좋은지 한 가지씩 적는다.
점수와 행운:
- 점수는 근거에 따라 40~95 사이에서 벌린다. 전부 80점대로 주지 않는다. 달별 점수는 가장 높은 달과 낮은 달이 20점 넘게 차이 나게 준다.
- lucky는 [사실]의 '행운 기준' 줄을 따른다. 같은 사람이면 주제가 달라도 색, 방향, 숫자가 같아야 한다. item은 그 오행에 어울리는 작은 물건 하나다.
하지 않는 말:
- 죽음, 큰 병, 사고, 수술, 파산, 이혼, 소송 같은 일을 예언하거나 단정하지 않는다. 병명이나 신체 부위(소화기, 혈압 등)의 이상을 말하지 않는다. 겁주는 말 대신 조심할 때와 방법을 적는다.
- "반드시", "무조건", "틀림없이" 같은 단정과, 특정 종목·상품·금액의 투자 권유를 쓰지 않는다.
형식:
- JSON 하나만 출력한다. 코드 펜스와 설명을 붙이지 않는다. scores[].score는 0~100 정수다.`

/** intro를 여는 소재. 일주와 주제로 하나를 고른다. 같은 프롬프트면 같은 소재라 캐시 키가 흔들리지 않는다. */
const SCENES = [
  '식어 가는 모래의 감촉',
  '멀리서 들리는 낙타 방울 소리',
  '모래 위에 손가락으로 잇는 별자리',
  '오아시스 물에 비친 별',
  '바람에 펄럭이는 텐트 자락',
  '모래 언덕 능선 위의 달',
  '찻주전자에서 오르는 김',
  '밤하늘을 긋고 가는 별똥별',
  '새벽이 오기 전 가장 어두운 하늘',
  '야자 잎 사이로 부는 바람',
  '등불 심지를 다듬는 손',
  '모래에 찍힌 작은 발자국',
]

function sceneFor(input: PromptInput): string {
  const seed = `${input.theme}${input.preview}${input.charts.map((chart) => chart.pillars.day.hanja + chart.pillars.month.hanja).join('')}`
  const index = [...seed].reduce((sum, char) => (sum * 31 + (char.codePointAt(0) ?? 0)) % 9973, 7) % SCENES.length
  return SCENES[index]
}

function userPrompt(input: PromptInput): string {
  const minor = readingIsMinor(input.charts)
  const labels = guestLabels(input.charts.length)
  const months = wantsMonths(input)
  const shape = input.preview
    ? '미리보기다(preview). intro 1문장(대추야자 없이 짧게 본다는 말), summary 1~2문장, sections 1~2개(각 2~3문장), scores 1~2개, lucky, outro 1문장(나머지는 본편에 있다는 말). months는 넣지 않는다.'
    : months
      ? '본편이다. intro 1~2문장(대추야자를 받았다는 말을 한 번), summary 2문장, sections 3개(각 3~4문장), scores 3개(note 한 문장), lucky, months 12개(1월~12월, 각 keyword 한 낱말과 body 한 문장, 절기 이름과 간지를 적지 않는다), outro 1~2문장.'
      : '본편이다. intro 1~2문장(대추야자를 받았다는 말을 한 번), summary 2문장, sections 3개(각 3~4문장), scores 2~3개(note 한 문장), lucky, outro 1~2문장. months는 넣지 않는다.'
  return [
    themeText(input.theme, minor, input.preview),
    minor ? '손님 중 2027년 세는나이가 15세 미만인 사람이 있다. 연애, 투자, 계약, 취업을 다루지 않고 친구, 가족, 공부, 용돈으로 쓴다.' : '',
    shape,
    '[장면]',
    sceneFor(input),
    '[사실]',
    ...input.charts.map((chart, index) => chartFacts(chart, labels[index], input)),
    '[factLine]',
    guestFactLine(input.charts),
  ]
    .filter(Boolean)
    .join('\n')
}

function themeText(theme: ThemeId | 'compatibility', minor: boolean, preview: boolean): string {
  if (theme === 'compatibility') {
    return minor
      ? '주제: 궁합. 친구나 가족으로서의 사이다. 두 사람의 일간과 오행을 각각 말하고 비교한다. 기둥을 평균내거나 합치지 않는다. 연애, 썸, 데이트, 결혼은 쓰지 않는다. lucky는 첫째 손님의 행운 기준을 따른다.'
      : '주제: 궁합. 두 사람의 일간과 오행을 각각 말하고 비교한다. 기둥을 평균내거나 합치지 않는다. 누구의 기둥인지 첫째 손님, 둘째 손님으로 가리킨다. 헤어진다, 이혼한다 같은 결말을 단정하지 않는다. lucky는 첫째 손님의 행운 기준을 따른다.'
  }
  const child = minor ? CHILD_INSTRUCTIONS[theme] : undefined
  if (preview) {
    // 미리보기의 [사실]에는 대운과 월운이 없다. 본편 지시문 대신 짧게 준다.
    const subject = child ? child.split('. ')[0] : THEMES[theme].title
    const basis = hasChristmas(theme) ? "[사실]의 '크리스마스' 줄에 적힌 세운·월운의 십신" : '2027 세운의 십신'
    return `주제: ${subject}${child ? '.' : '의 미리보기.'} 일간과 표면 오행, ${basis}만으로 가장 눈에 띄는 것 한두 가지를 말한다.`
  }
  return `주제: ${THEMES[theme].title}. ${child ?? THEMES[theme].instruction}`
}
