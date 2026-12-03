import type { Chart } from '@byeolsamak/saju-engine'
import type { LlmMessage } from '../llm/types.js'
import { readingIsMinor } from './age.js'
import { chartFacts, guestFactLine, guestLabels, wantsMonths } from './facts.js'
import {
  CHILD_INSTRUCTIONS,
  NATAL_SECTION,
  THEMES,
  TIMING_SECTION,
  areasOf,
  areasOfPart,
  configuredSections,
  hasChristmas,
  isAreasPart,
  longWording,
  partsOf,
  type Area,
  type PartId,
  type ThemeId,
} from './themes.js'
import { PERSONA_VOICE, type PersonaVoice } from './persona-voice.js'
import { DEFAULT_PERSONA_ID, type PersonaId } from './personas.js'

export interface PromptInput {
  theme: ThemeId | 'compatibility'
  preview: boolean
  charts: Chart[]
  /** 긴 본편의 조각. 없으면 whole(한 번에 받는 풀이). */
  part?: PartId
  /** intro·outro의 목소리. 없으면 기본 페르소나(여울이)이고, 프롬프트는 persona를 받기 전과 한 글자도 다르지 않다. */
  persona?: PersonaId
  retry?: { reason: string; previous: string }
}

/** mock 제공자가 읽는 구조화 입력. 차트의 닉네임은 손님 라벨로 바뀌어 있다. */
export interface PromptContext {
  theme: ThemeId | 'compatibility'
  preview: boolean
  charts: Chart[]
  factLine: string
  part: PartId
  /** 기본 페르소나가 아닐 때만 있다. */
  persona?: PersonaId
}

export function promptContext(input: PromptInput): PromptContext {
  const labels = guestLabels(input.charts.length)
  return {
    theme: input.theme,
    preview: input.preview,
    charts: input.charts.map((chart, index) => ({ ...chart, nickname: labels[index] })),
    factLine: guestFactLine(input.charts),
    part: input.part ?? 'whole',
    ...(input.persona && input.persona !== DEFAULT_PERSONA_ID ? { persona: input.persona } : {}),
  }
}

export function buildMessages(input: PromptInput): LlmMessage[] {
  const messages: LlmMessage[] = [
    { role: 'system', content: systemPrompt(input.persona ?? DEFAULT_PERSONA_ID) },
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

/**
 * '말투:'의 앞 세 줄과, '형식:' 앞의 전용 규칙 묶음(있을 때만)을 페르소나가 정한다. 나머지 줄은 모든 페르소나가 같다.
 * 기본 페르소나(yeoul)의 결과는 persona를 받기 전의 SYSTEM과 한 글자도 다르지 않다(test/personas.test.ts의 해시).
 */
const systemPrompt = (persona: PersonaId) => `너는 별사막의 사주 풀이를 한국어로 쓴다. 기둥, 오행 개수, 십신, 대운, 세운, 월운은 이미 계산되어 [사실]에 있다.
사실:
- [사실]에 적힌 간지, 십신, 오행 개수, 나이만 쓴다. 다시 계산하거나 새로 만들지 않는다. 한자 간지 두 글자는 [사실]에 있는 것만 쓴다.
- [사실]에 없는 신살, 격국, 용신, 합·충·형, 지장간을 있는 것처럼 단정하지 않는다.
- 연주·월주·일주·시주라는 말은 원국 기둥에만 붙인다. 오행 개수는 표면 글자만 센 값이다.
- factLine에는 [factLine]의 문자열을 한 글자도 바꾸지 않고 넣는다.
말투:
${PERSONA_VOICE[persona].toneLines.join('\n')}
- 같은 말을 되풀이하지 않는다. 좋은 말만 늘어놓지 말고 무엇을 언제 어떻게 하면 좋은지 한 가지씩 적는다.
점수와 행운:
- 점수는 근거에 따라 40~95 사이에서 벌린다. 전부 80점대로 주지 않는다. 달별 점수는 가장 높은 달과 낮은 달이 20점 넘게 차이 나게 준다.
- lucky는 [사실]의 '행운 기준' 줄을 따른다. 같은 사람이면 주제가 달라도 색, 방향, 숫자가 같아야 한다. item은 그 오행에 어울리는 작은 물건 하나다.
하지 않는 말:
- 죽음, 큰 병, 사고, 수술, 파산, 이혼, 소송 같은 일을 예언하거나 단정하지 않는다. 병명이나 신체 부위(소화기, 혈압 등)의 이상을 말하지 않는다. 겁주는 말 대신 조심할 때와 방법을 적는다.
- "반드시", "무조건", "틀림없이" 같은 단정과, 특정 종목·상품·금액의 투자 권유를 쓰지 않는다.
${PERSONA_VOICE[persona].rules ? `${PERSONA_VOICE[persona].rules}\n` : ''}형식:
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
  // 조각은 seed에 넣지 않는다. 장면은 intro를 쓰는 조각만 받는다.
  const seed = `${input.theme}${input.preview}${input.charts.map((chart) => chart.pillars.day.hanja + chart.pillars.month.hanja).join('')}`
  const index = [...seed].reduce((sum, char) => (sum * 31 + (char.codePointAt(0) ?? 0)) % 9973, 7) % SCENES.length
  return SCENES[index]
}

function userPrompt(input: PromptInput): string {
  const minor = readingIsMinor(input.charts)
  const labels = guestLabels(input.charts.length)
  const part = input.part ?? 'whole'
  const options = { theme: input.theme, preview: input.preview, part }
  const writesIntro = part === 'whole' || part === 'opening'
  const voice = PERSONA_VOICE[input.persona ?? DEFAULT_PERSONA_ID]
  return [
    themeText(input.theme, minor, input.preview),
    minor ? '손님 중 2027년 세는나이가 15세 미만인 사람이 있다. 연애, 투자, 계약, 취업을 다루지 않고 친구, 가족, 공부, 용돈으로 쓴다.' : '',
    part === 'whole' ? wholeShape(input, voice) : partShape(input, part, minor, voice),
    ...(writesIntro && voice.scene ? ['[장면]', sceneFor(input)] : []),
    '[사실]',
    ...input.charts.map((chart, index) => chartFacts(chart, labels[index], options)),
    ...(writesIntro ? ['[factLine]', guestFactLine(input.charts)] : []),
  ]
    .filter(Boolean)
    .join('\n')
}

/** 한 번에 받는 풀이의 모양. intro·outro 칸 옆의 안내는 페르소나가 정한다(없으면 괄호를 붙이지 않는다). */
function wholeShape(input: PromptInput, voice: PersonaVoice): string {
  const hint = (text: string) => (text ? `(${text})` : '')
  const sections = configuredSections(input.theme, input.preview)
  const sectionRule = sections
    ? `sections ${sections.length}개. 이 순서와 id·제목을 그대로 쓴다: ${sections.map(s => `${s.id} '${s.title}' (${s.focus})`).join(', ')}`
    : input.preview ? 'sections 1~2개(각 2~3문장)' : 'sections 3개(각 3~4문장)'
  if (input.preview) {
    return `미리보기다(preview). intro 1문장${hint(voice.previewIntroHint)}, summary 1~2문장, ${sectionRule}, scores 1~2개, lucky, outro 1문장${hint(voice.previewOutroHint)}. months는 넣지 않는다.`
  }
  return wantsMonths(input)
    ? `본편이다. intro 1~2문장${hint(voice.fullIntroHint)}, summary 2문장, ${sectionRule}, scores 3개(note 한 문장), lucky, months 12개(1월~12월, 각 keyword 한 낱말과 body 한 문장, 절기 이름과 간지를 적지 않는다), outro 1~2문장.`
    : `본편이다. intro 1~2문장${hint(voice.fullIntroHint)}, summary 2문장, ${sectionRule}, scores 2~3개(note 한 문장), lucky, outro 1~2문장. months는 넣지 않는다.`
}

/** 모델에게 말하는 부분의 이름. 영역 칸은 두 조각으로 받지만 풀이에서는 한 부분이라 이름이 같다. */
const PART_NAMES: Record<Exclude<PartId, 'whole'>, string> = {
  opening: '여는 부분(여는 말, 총평, 타고난 결, 행운)',
  'areas-a': '영역별 풀이',
  'areas-b': '영역별 풀이',
  months: '열두 달',
}

/** 단정하는 낱말은 tone.ts가 거절한다. 실측에서 조각 재시도의 대부분이 이 두 낱말이라 조각마다 한 번 더 적는다. */
const SOFT_ADVICE = '권하는 말은 "~해 보세요", "~하면 좋아요"로 쓰고 "반드시", "무조건"을 쓰지 않는다.'

const basisRule = (example: string) =>
  `basis는 그 칸이 기대는 [사실]의 값을 2~3개 골라 쉼표로 이은 한 줄이다. '${example}' 같은 꼴이고 ○ 자리에는 [사실]에 적힌 글자를 그대로 넣는다. 문장으로 쓰지 않고 60자를 넘기지 않는다.`

/**
 * 긴 본편의 조각. 한 사람의 풀이를 여러 번에 나눠 동시에 받으므로, 조각마다 자기 몫만 쓰게 한다.
 * 길이는 문장 수와 글자 수를 같이 적는다. 스키마가 아래쪽 길이를 본다(schema.ts).
 */
function partShape(input: PromptInput, part: Exclude<PartId, 'whole'>, minor: boolean, voice: PersonaVoice): string {
  const theme = input.theme as ThemeId
  const all = [...new Set(partsOf(theme, false).flatMap((id) => (id === 'whole' ? [] : [PART_NAMES[id]])))]
  const words = longWording(theme)
  const basis = basisRule(words.basis)
  const head = `본편이다. 긴 풀이라 ${all.length}부분(${all.join(' / ')})으로 나눠 쓰고, 지금은 그중 '${PART_NAMES[part]}'만 쓴다. 다른 부분의 몫을 여기서 길게 쓰지 않는다. 길게 쓰되 같은 뜻의 문장을 늘이지 말고, 문장마다 새 근거나 새 할 일을 담는다.`
  if (part === 'opening') {
    return [
      head,
      `- intro: 1~2문장.${voice.fullIntroHint ? ` ${voice.fullIntroHint}.` : ''}`,
      `- keywords: ${words.keywords} 3개. 각각 2~6자의 낱말.`,
      `- summary: 총평. 6~8문장, 400~500자. ${words.summary}, 열쇠말 셋이 각각 어디서 나왔는지를 차례로 쓴다.`,
      `- natal: '${NATAL_SECTION.title}' 칸. basis 한 줄과 body 6~7문장(400자 이상). ${words.natal}를 쓴다.`,
      "- lucky: [사실]의 '행운 기준'을 따른다. note는 2~3문장으로 왜 그 오행을 보태는지와 그 물건을 어떻게 곁에 두면 좋은지.",
      '- outro: 1~2문장.',
      SOFT_ADVICE,
      basis,
    ].join('\n')
  }
  if (isAreasPart(part)) {
    const areas = areasOfPart(theme, minor, part)
    const titles = (list: Area[]) => list.map((area) => area.title).join(', ')
    const everyArea = areasOf(theme, minor)
    const others = everyArea.filter((area) => !areas.includes(area))
    return [
      head,
      `영역별 풀이는 모두 ${everyArea.length}칸(${titles(everyArea)})이고, 여기서는 그중 아래 ${areas.length}칸만 그 키 이름으로 쓴다. 나머지 칸(${titles(others)})은 다른 곳에서 쓰니 그 칸이 다룰 이야기를 여기서 풀지 않는다.`,
      ...areas.map((area) => `- ${area.id}: '${area.title}' 칸. ${area.focus}.`),
      '칸마다 basis 한 줄, body 7~8문장(400자 이상), score(0~100), note 한 문장(점수의 이유).',
      `body는 근거(어느 기둥·십신·대운·세운인지) 2문장 → 풀이 3~4문장 → ${words.todo} 한 가지 2문장의 순서로 쓴다. 그 칸이 보는 십신이 [사실]에 없으면 없다고 밝히고, 있는 것으로 풀이한다.`,
      '칸마다 다른 근거를 앞세워 칸끼리 같은 말을 되풀이하지 않게 한다. 점수는 칸끼리 차이가 나게 준다.',
      SOFT_ADVICE,
      basis,
    ].join('\n')
  }
  return [
    head,
    '- months: 12개(1월~12월). 달마다 keyword 한 낱말, score, body 4문장(160~200자). body는 그 달 월운의 십신이 무엇을 건드리는지 흐름 2문장, 그 달에 해 볼 일 2문장이다. 어느 달도 3문장 아래로 줄이지 않는다. 십신 이름은 쓰되 절기 이름과 간지는 적지 않는다. 달마다 문장의 꼴과 해 볼 일이 달라야 한다. 해 볼 일은 "~해 보세요", "~하면 좋아요"로 권하고 "반드시", "무조건"을 쓰지 않는다.',
    `- timing: '${TIMING_SECTION.title}' 칸. basis 한 줄과 body 5~6문장(약 300자). months에 적은 score를 다시 보고, 숫자가 가장 큰 석 달과 가장 작은 두 달을 몇 월인지 짚는다. 왜 그런지와 그때 할 일을 쓴다.`,
    basis,
  ].join('\n')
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
