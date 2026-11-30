import type { Chart } from '@byeolsamak/saju-engine'
import type { LlmMessage } from '../llm/types.js'
import { readingIsMinor } from './age.js'
import { CHILD_INSTRUCTIONS, THEMES, type ThemeId } from './themes.js'

export interface PromptInput {
  theme: ThemeId | 'compatibility'
  preview: boolean
  charts: Chart[]
  factLine: string
  retry?: { reason: string; previous: string }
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
        '이전 출력은 검증에 실패했다. JSON만 다시 출력한다.',
        `실패 이유: ${input.retry.reason}`,
        'factLine은 아래 문자열과 한 글자도 달라서는 안 된다.',
        input.factLine,
        '이전 출력(참고):',
        input.retry.previous.slice(0, 2000),
      ].join('\n'),
    })
  }
  return messages
}

const SYSTEM = `너는 별사막의 사주 풀이를 한국어로 쓴다. 기둥 계산은 이미 끝나 있다.
규칙:
- 연주·월주·일주·시주·오행 개수·십신·대운·2027 세운·월운은 입력 JSON에 있는 값만 쓴다. 다시 계산하지 않는다.
- 한자 간지 두 글자를 새로 만들지 않는다. JSON에 없는 간지는 쓰지 않는다.
- 원국의 연주·월주·일주·시주라는 라벨은 그 사람의 원국 기둥에만 붙인다. 2027년 월운 간지에는 그 라벨을 붙이지 않는다.
- 오행 개수는 천간과 지지 본기만 센 표면 오행이다. 지장간을 더하지 않는다.
- factLine은 제시된 문자열을 그대로 넣는다.
- 여울이(사막여우)의 말투는 intro와 outro에만 각 1~2문장 쓴다. summary, sections[].body, months[].body는 모두 해요체다.
- 여울이는 노란 털에 초록 옷을 입은 모습이 아니다. 모래색 사막여우이고, 귀가 크고, 밤사막의 별과 텐트 등불을 배경으로 한다. 등불은 텐트 등불이다. 테트라고 쓰지 않는다.
- intro는 매번 새로 쓴다. 모든 풀이를 같은 문장으로 열지 않는다. '달콤한 대추야자 고마워요'로 시작하지 않는다. 결만 빌린다. 모래가 식은 밤, 등불을 낮춘 텐트, 귀가 먼저 반응하는 바람.
- 유료 풀이의 intro에서만 대추야자를 받은 인사를 짧게 한다. preview면 대추야자 없이 짧게 본다고 말한다.
- 키 이름은 예시 JSON과 같다. sections[].body를 쓰고 content를 쓰지 않는다. lucky.direction과 lucky.item을 빠뜨리지 않는다. months는 keyword, score, body만 쓰고 summary, fortune, advice 키를 쓰지 않는다.
- JSON만 출력한다. 마크다운 코드 펜스를 쓰지 않는다.`

function userPrompt(input: PromptInput): string {
  const minor = readingIsMinor(input.charts)
  const previewNote = input.preview
    ? 'preview=true. sections는 1~2개, months는 생략한다. 유료 본편을 요약만 보여 준다.'
    : 'preview=false. 본편이다.'
  const themeNote = themeText(input.theme, minor)
  const withMonths = !input.preview && input.theme !== 'compatibility' && THEMES[input.theme].months
  const shape = input.preview
    ? '필드: intro, summary, sections(1~2), scores, lucky, outro, factLine. months는 넣지 않는다.'
    : withMonths
      ? '필드: intro, summary, sections(2~6), scores, lucky, months(1월부터 12월까지 각 하나), outro, factLine.'
      : '필드: intro, summary, sections(2~6), scores, lucky, outro, factLine. months는 넣지 않는다.'
  return [
    themeNote,
    minor ? '손님 중 2027년 세는나이가 15세 미만이다. 연애와 투자, 계약을 다루지 않는다.' : '',
    previewNote,
    shape,
    'scores[].score는 0부터 100까지의 정수다. lucky.number, lucky.direction, lucky.item, lucky.color가 모두 있어야 한다.',
    '아래 JSON은 키와 중첩의 예시다. intro와 본문 문장은 이 손님에 맞게 새로 쓴다. 예시 문장을 그대로 베끼지 않는다.',
    exampleJson(input.factLine, withMonths),
    'factLine 값:',
    input.factLine,
    '<theme>',
    input.theme,
    '</theme>',
    '<preview>',
    String(input.preview),
    '</preview>',
    '<fact-line>',
    input.factLine,
    '</fact-line>',
    '<chart-json>',
    JSON.stringify(input.charts),
    '</chart-json>',
  ]
    .filter(Boolean)
    .join('\n')
}

function themeText(theme: ThemeId | 'compatibility', minor: boolean): string {
  if (theme === 'compatibility') {
    return minor
      ? '주제: 궁합. 친구와 가족의 사이다. 기둥을 평균내거나 합치지 않는다. 연애, 썸, 데이트, 결혼은 쓰지 않는다. months는 생략한다.'
      : '주제: 궁합. 두 사람의 일간과 오행을 비교한다. 기둥을 평균내거나 합치지 않는다. 누구의 기둥인지 nickname으로 가리킨다. months는 생략한다.'
  }
  const child = minor ? CHILD_INSTRUCTIONS[theme] : undefined
  return `주제: ${THEMES[theme].title}. ${child ?? THEMES[theme].instruction}`
}

function exampleJson(factLine: string, withMonths: boolean): string {
  const example: Record<string, unknown> = {
    intro: '모래가 식은 밤, 등불을 조금 낮추고 귀를 기울여요.',
    summary: '올해는 속도를 늦추면 일이 더 또렷해져요.',
    sections: [
      { id: 'core', title: '원국', body: '일간의 결을 차트에 있는 값으로만 풀어요.' },
      { id: 'flow', title: '흐름', body: '세운과 대운은 입력에 적힌 간지만 말해요.' },
    ],
    scores: [{ key: 'overall', label: '한 해', score: 62 }],
    lucky: { color: '남색', direction: '북쪽', number: 4, item: '밤하늘' },
    outro: '내일 밤에도 같은 자리에서 들을게요.',
    factLine,
  }
  if (withMonths) {
    example.months = Array.from({ length: 12 }, (_, index) => ({
      month: index + 1,
      keyword: '숨 고르기',
      body: '서두르지 말고 하루를 한 가지로 정리해요.',
      score: 50 + index,
    }))
  }
  return exampleJsonBlock(example)
}

function exampleJsonBlock(value: Record<string, unknown>): string {
  return JSON.stringify(value)
}
