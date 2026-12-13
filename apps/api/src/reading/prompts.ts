import type { PairRelationship } from '@byeolsamak/contracts'
import { calculatePair, type Chart } from '@byeolsamak/saju-engine'
import type { LlmMessage } from '../llm/types.js'
import { readingIsMinor } from './age.js'
import { chartFacts, guestFactLine, guestLabels, pairFacts, wantsMonths } from './facts.js'
import {
  CHILD_INSTRUCTIONS,
  NATAL_SECTION,
  PAIR_RELATIONSHIP_LINES,
  THEMES,
  TIMING_SECTION,
  areasOf,
  areasOfPart,
  configuredSections,
  hasChristmas,
  isAreasPart,
  longThemeOf,
  longWording,
  openingSectionOf,
  pairRelationshipOf,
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
  /** 궁합에서 손님이 고른 두 사람의 사이. 없으면 프롬프트는 이 값을 받기 전과 한 글자도 다르지 않다. */
  relationship?: PairRelationship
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
- [사실]에 적힌 간지, 십신, 오행 개수, 나이만 쓴다. 다시 계산하거나 새로 만들지 않는다. 간지는 [사실]에 있는 것만 한글로 쓴다. 한자는 factLine에만 있다.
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

/**
 * 칸의 첫 문장을 여는 일상의 자리. 규칙에 보기를 적어 두면 모델이 그 보기로만 연다
 * (실측: 보기 여덟 개 중 '여럿이 모였을 때'가 풀이 90건 중 67건에 나왔다). 그래서 손님마다 다른 묶음을 건넨다.
 * 직업, 결혼, 가족을 단정하지 않고 어린 손님에게도 맞는 자리만 둔다.
 */
const MOMENTS = [
  '아침에 눈을 떴을 때',
  '메시지에 답장을 쓸 때',
  '물건을 고를 때',
  '새 일을 맡았을 때',
  '계획이 틀어졌을 때',
  '서운한 말을 들었을 때',
  '여럿이 모인 자리에서',
  '혼자 있는 밤에',
  '약속을 잡을 때',
  '처음 가 보는 곳에서',
  '칭찬을 들었을 때',
  '부탁을 받았을 때',
  '기한이 코앞일 때',
  '쉬는 날 오후에',
  '누가 도와 달라고 할 때',
  '줄을 서서 기다릴 때',
  '모르는 것을 물어봐야 할 때',
  '실수를 알아챘을 때',
  '선물을 고를 때',
  '짐을 쌀 때',
  '방을 치울 때',
  '길을 헤맬 때',
  '의견이 갈렸을 때',
  '처음 보는 사람과 인사할 때',
  '하고 싶은 말이 목까지 찼을 때',
  '잠들기 직전에',
  '메뉴를 고를 때',
  '돈을 쓸지 말지 망설일 때',
  '오래 미룬 일을 마주할 때',
  '상대가 약속에 늦을 때',
  '일이 한꺼번에 몰릴 때',
  '좋은 소식을 들었을 때',
  '곁의 사람이 울적해 보일 때',
  '처음 해 보는 것을 배울 때',
  '차례를 양보해야 할 때',
  '누가 물건을 빌려 달라고 할 때',
  '혼자 밥을 먹을 때',
  '사진을 찍히는 자리에서',
  '결과를 기다리는 동안',
  '누가 내 편을 들어 줬을 때',
]

/** 조각마다 건네는 자리의 수. 달별 조각은 장면으로 열지 않아 받지 않는다. 한 풀이의 조각끼리는 겹치지 않는다. */
const MOMENT_SLICES: Partial<Record<PartId, [number, number]>> = {
  whole: [0, 4],
  opening: [0, 4],
  'areas-a': [4, 9],
  'areas-b': [9, 14],
}

/**
 * 손님의 기둥과 주제로 MOMENTS를 섞어, 조각마다 서로 다른 구간을 건넨다.
 * 같은 요청이면 같은 묶음이라 프롬프트가 흔들리지 않는다. 손님이 다르거나 주제가 다르면 묶음이 달라진다.
 */
function momentsFor(input: PromptInput, part: PartId): string[] {
  const slice = MOMENT_SLICES[part]
  if (!slice) return []
  const seed = `${input.theme}${input.charts
    .map((chart) => [chart.pillars.year, chart.pillars.month, chart.pillars.day, chart.pillars.hour].map((pillar) => pillar?.hanja ?? '').join(''))
    .join('/')}`
  let state = [...seed].reduce((sum, char) => (sum * 31 + (char.codePointAt(0) ?? 0)) % 2147483647, 7) || 1
  const next = () => (state = (state * 48271) % 2147483647)
  const deck = [...MOMENTS]
  for (let index = deck.length - 1; index > 0; index -= 1) {
    const pick = next() % (index + 1)
    ;[deck[index], deck[pick]] = [deck[pick], deck[index]]
  }
  return deck.slice(slice[0], slice[1])
}

function userPrompt(input: PromptInput): string {
  const minor = readingIsMinor(input.charts)
  const labels = guestLabels(input.charts.length)
  const part = input.part ?? 'whole'
  const options = { theme: input.theme, preview: input.preview, part }
  const writesIntro = part === 'whole' || part === 'opening'
  const voice = PERSONA_VOICE[input.persona ?? DEFAULT_PERSONA_ID]
  const moments = momentsFor(input, part)
  return [
    themeText(input.theme, minor, input.preview),
    relationshipText(input),
    minor ? '손님 중 2027년 세는나이가 15세 미만인 사람이 있다. 연애, 투자, 계약, 취업을 다루지 않고 친구, 가족, 공부, 용돈으로 쓴다.' : '',
    part === 'whole' ? wholeShape(input, voice) : partShape(input, part, minor, voice),
    ...(writesIntro && voice.scene ? ['[장면]', sceneFor(input)] : []),
    ...(voice.moments && moments.length > 0 ? ['[자리]', moments.join(' / ')] : []),
    '[사실]',
    ...input.charts.map((chart, index) => chartFacts(chart, labels[index], { ...options, lucky: index === 0 })),
    ...(input.theme === 'compatibility' ? [pairFacts(calculatePair(input.charts[0], input.charts[1]), input.preview)] : []),
    ...(writesIntro ? ['[factLine]', guestFactLine(input.charts)] : []),
  ]
    .filter(Boolean)
    .join('\n')
}

/** 궁합의 주제 문장 바로 뒤에 붙는 관계 줄. 미리보기, 한 번에 받는 본편, 긴 본편의 모든 조각이 같이 받는다. */
function relationshipText(input: PromptInput): string {
  if (input.theme !== 'compatibility') return ''
  const relationship = pairRelationshipOf(input.relationship, input.charts)
  return relationship ? PAIR_RELATIONSHIP_LINES[relationship] : ''
}

/** 한 번에 받는 풀이의 모양. intro·outro 칸 옆의 안내는 페르소나가 정한다(없으면 괄호를 붙이지 않는다). */
function wholeShape(input: PromptInput, voice: PersonaVoice): string {
  const hint = (text: string) => (text ? `(${text})` : '')
  // 근거 한 줄을 받는 페르소나에게만 칸의 basis를 청한다. 받지 않는 페르소나의 문장은 이 줄을 더하기 전과 같다.
  const basis = voice.basis ? `basis 한 줄과 body ` : ''
  const tail = voice.basis ? `\n${input.theme === 'compatibility' ? PAIR_BASIS : WHOLE_BASIS}` : ''
  const sections = configuredSections(input.theme, input.preview)
  const sectionRule = sections
    ? `sections ${sections.length}개. 이 순서와 id·제목을 그대로 쓴다: ${sections.map(s => `${s.id} '${s.title}' (${s.focus})`).join(', ')}`
    : input.preview ? `sections 1~2개(각 ${basis}2~3문장)` : `sections 3개(각 ${basis}3~4문장)`
  if (input.preview) {
    return `미리보기다(preview). intro 1문장${hint(voice.previewIntroHint)}, summary 1~2문장, ${sectionRule}, scores 1~2개, lucky, outro 1문장${hint(voice.previewOutroHint)}. months는 넣지 않는다.${tail}`
  }
  return wantsMonths(input)
    ? `본편이다. intro 1~2문장${hint(voice.fullIntroHint)}, summary 2문장, ${sectionRule}, scores 3개(note 한 문장), lucky, months 12개(1월~12월, 각 keyword 한 낱말과 body 한 문장, 절기 이름과 간지를 적지 않는다), outro 1~2문장.${tail}`
    : `본편이다. intro 1~2문장${hint(voice.fullIntroHint)}, summary 2문장, ${sectionRule}, scores 2~3개(note 한 문장), lucky, outro 1~2문장. months는 넣지 않는다.${tail}`
}

/** 모델에게 말하는 부분의 이름. 영역 칸은 두 조각으로 받지만 풀이에서는 한 부분이라 이름이 같다. 여는 부분에는 그 주제의 여는 칸 제목(타고난 결, 궁합은 두 사람의 결)이 든다. */
function partName(theme: ThemeId | 'compatibility', part: Exclude<PartId, 'whole'>): string {
  if (part === 'opening') return `여는 부분(여는 말, 총평, ${openingSectionOf(theme).title}, 행운)`
  return part === 'months' ? '열두 달' : '영역별 풀이'
}

/** 여는 조각의 '타고난 결' 칸의 길이와 쓸 것. 정의에 opening이 없는 주제(다섯 주제)가 쓴다. */
const NATAL_SHAPE = '6~7문장(400자 이상). 남들이 보는 손님과 손님의 속마음, 힘이 나는 때와 지치는 때를 쓴다.'

/** 단정하는 낱말은 tone.ts가 거절한다. 실측에서 조각 재시도의 대부분이 이 두 낱말이라 조각마다 한 번 더 적는다. */
const SOFT_ADVICE = '권하는 말은 "~해 보세요", "~하면 좋아요"로 쓰고 "반드시", "무조건"을 쓰지 않는다.'

const basisRule = (example: string) =>
  `basis는 그 칸이 기대는 [사실]의 값을 2~3개 골라 ' · '로 이은 한 줄이다. '${example}' 같은 꼴이고 ○ 자리에는 [사실]에 적힌 한글을 그대로 넣는다. 한글로만 쓰고, 문장으로 쓰지 않으며, 40자를 넘기지 않는다. 용어와 간지는 이 줄에만 적는다.`

/** 한 번에 받는 풀이(미리보기와 사락의 본편)의 칸에 붙는 근거 줄. 미리보기의 [사실]에는 대운과 월운이 없어 보기를 짧게 든다. */
const WHOLE_BASIS = basisRule('일간 ○○ · 세운 ○○ 식신')

/** 궁합의 근거 줄. [두 사람 사이]의 값을 고른다. 두 글자는 붙여 쓰지 않고 '·'로 띄운다(붙이면 간지로 읽힌다). */
const PAIR_BASIS = `${basisRule('일간 ○·○ · 일지 ○·○ 육합')} 두 사람 사이의 글자는 [두 사람 사이]에 적힌 대로 '○·○ 관계' 꼴로 띄워 쓰고, 거기 없는 관계를 적지 않는다.`

/**
 * 긴 본편의 조각. 한 사람의 풀이를 여러 번에 나눠 동시에 받으므로, 조각마다 자기 몫만 쓰게 한다.
 * 길이는 문장 수와 글자 수를 같이 적는다. 스키마가 아래쪽 길이를 본다(schema.ts).
 */
function partShape(input: PromptInput, part: Exclude<PartId, 'whole'>, minor: boolean, voice: PersonaVoice): string {
  const theme = input.theme
  const all = [...new Set(partsOf(theme, false).flatMap((id) => (id === 'whole' ? [] : [partName(theme, id)])))]
  const words = longWording(theme)
  // 궁합의 근거 줄은 [두 사람 사이]의 관계를 '○·○ 관계' 꼴로 띄워 쓰게 한다(한 번에 받는 궁합과 같은 줄).
  const basis = theme === 'compatibility' ? PAIR_BASIS : basisRule(words.basis)
  const opening = longThemeOf(theme)?.opening
  const head = `본편이다. 긴 풀이라 ${all.length}부분(${all.join(' / ')})으로 나눠 쓰고, 지금은 그중 '${partName(theme, part)}'만 쓴다. 다른 부분의 몫을 여기서 길게 쓰지 않는다. 길게 쓰되 같은 뜻의 문장을 늘이지 말고, 문장마다 새 모습이나 새 할 일을 담는다.`
  if (part === 'opening') {
    return [
      head,
      `- intro: 1~2문장.${voice.fullIntroHint ? ` ${voice.fullIntroHint}.` : ''}`,
      `- keywords: ${words.keywords} 3개. 각각 2~6자의 쉬운 말이다. 한 낱말이거나, 꾸미는 말 하나를 앞에 둔 두 낱말이다. 띄어 쓸 말을 붙여 써서 새 낱말을 만들지 않는다. 용어를 쓰지 않는다.`,
      `- summary: 총평. 6~8문장, 400~500자. ${words.about}를 쓴다. 첫 두 문장은 ${words.scene}으로 열고, 열쇠말 셋을 글 안에 한 번씩 녹이며, 끝은 가장 먼저 해 볼 일 한 가지다. 읽는 재료는 ${words.summary}다.`,
      `- natal: '${opening?.title ?? NATAL_SECTION.title}' 칸. basis 한 줄과 body ${opening?.shape ?? NATAL_SHAPE} 읽는 재료는 ${words.natal}다.`,
      `- lucky: [사실]의 '행운 기준'을 따른다. note는 2~3문장으로 왜 그 색과 물건이 ${words.luckyWho}에게 어울리는지(모자란 것을 보탠다는 뜻을 쉬운 말로)와 그 물건을 어떻게 곁에 두면 좋은지.`,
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
      '칸마다 basis 한 줄, body 7~8문장(400자 이상), score(0~100), note 한 문장(점수의 이유를 쉬운 말로).',
      `body는 ${words.scene} 2문장 → ${words.why} 2문장 → ${words.happens} 2문장 → ${words.todo} 한 가지를 구체적으로 2문장의 순서로 쓴다. 칸 옆에 적힌 십신은 읽는 재료다. 그 십신이 [사실]에 없으면 없다는 것이 생활에서 어떻게 드러나는지로 풀이한다.`,
      '칸마다 다른 모습을 앞세워 칸끼리 같은 말을 되풀이하지 않게 한다. 점수는 칸끼리 차이가 나게 준다.',
      SOFT_ADVICE,
      basis,
    ].join('\n')
  }
  return [
    head,
    '- months: 12개(1월~12월). 달마다 keyword 한 낱말, score, body 4문장(160~200자). body는 그 달에 손님에게 생기기 쉬운 일과 마음의 움직임 2문장, 그 달에 해 볼 일 2문장이다. 어느 달도 3문장 아래로 줄이지 않는다. 그 달 월운의 십신은 읽는 재료다. 십신 이름, 절기 이름, 간지를 적지 않는다. 달마다 문장의 꼴과 해 볼 일이 달라야 한다. 해 볼 일은 "~해 보세요", "~하면 좋아요"로 권하고 "반드시", "무조건"을 쓰지 않는다.',
    `- timing: '${TIMING_SECTION.title}' 칸. basis 한 줄과 body 5~6문장(약 300자). months에 적은 score를 다시 보고, 숫자가 가장 큰 석 달과 가장 작은 두 달을 몇 월인지 짚는다. 왜 그런지를 쉬운 말로, 그리고 그때 할 일을 쓴다.`,
    basis,
  ].join('\n')
}

/** 궁합의 비교는 [두 사람 사이]에 기댄다. 같은 관계도 좋다·나쁘다로 가르지 않고 둘이 맞춰 갈 방법으로 쓴다. */
const PAIR_RULE =
  "잘 맞는 자리와 부딪히는 자리는 [두 사람 사이]의 값(일간끼리, 일지끼리, 채움 등)을 근거로 쓰고, 거기 없는 합·충·형을 만들지 않는다. 합이라서 좋다, 충이라서 나쁘다로 단정하지 않고 그 맞물림이 생활에서 어떻게 드러나는지와 둘이 어떻게 맞춰 가면 좋은지를 쓴다."

function themeText(theme: ThemeId | 'compatibility', minor: boolean, preview: boolean): string {
  if (theme === 'compatibility') {
    return minor
      ? `주제: 궁합. 친구나 가족으로서의 사이다. 두 사람이 각각 어떤 사람인지(일간과 오행을 재료로) 말하고, 둘이 만났을 때 잘 맞는 자리와 부딪히는 자리를 비교한다. 기둥을 평균내거나 합치지 않는다. 연애, 썸, 데이트, 결혼은 쓰지 않는다. ${PAIR_RULE} lucky는 첫째 손님의 행운 기준을 따른다.`
      : `주제: 궁합. 두 사람이 각각 어떤 사람인지(일간과 오행을 재료로) 말하고, 둘이 만났을 때 잘 맞는 자리와 부딪히는 자리를 비교한다. 기둥을 평균내거나 합치지 않는다. 누구 이야기인지 첫째 손님, 둘째 손님으로 가리킨다. 헤어진다, 이혼한다 같은 결말을 단정하지 않는다. ${PAIR_RULE} lucky는 첫째 손님의 행운 기준을 따른다.`
  }
  const child = minor ? CHILD_INSTRUCTIONS[theme] : undefined
  if (preview) {
    // 미리보기의 [사실]에는 대운과 월운이 없다. 본편 지시문 대신 짧게 준다.
    const subject = child ? child.split('. ')[0] : THEMES[theme].title
    const basis = hasChristmas(theme) ? "[사실]의 '크리스마스' 줄에 적힌 세운·월운의 십신" : '2027 세운의 십신'
    return `주제: ${subject}${child ? '.' : '의 미리보기.'} 일간과 표면 오행, 십신 분포, ${basis}만으로 가장 눈에 띄는 것 한두 가지를 말한다.`
  }
  return `주제: ${THEMES[theme].title}. ${child ?? THEMES[theme].instruction}`
}
