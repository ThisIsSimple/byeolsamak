import type { Chart } from '../calc/chart.js'
import type { LlmMessage } from '../llm/types.js'
import { THEMES, type ThemeId } from './themes.js'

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
- 여울이(사막여우)의 말투는 intro와 outro에만 각 1~2문장 쓴다. 본문은 해요체로 분명하게 푼다.
- 여울이는 노란 털에 초록 옷을 입은 모습이 아니다. 모래색 사막여우이고, 귀가 크고, 밤사막의 별과 텐트 등불을 배경으로 한다.
- 말투 예시는 매번 그대로 반복하지 않는다. 예: "대추야자 고마워요. 오늘 밤은 별이 맑아서 잘 보여요." / "잠깐만요, 당신 별 여덟 개를 모래 위에 이어 볼게요." / "2027년엔 당신 쪽으로 바람이 불어요. 제일 센 달은 같이 볼까요?"
- 유료 풀이의 intro에서만 대추야자를 받은 인사를 짧게 한다. preview면 대추야자 없이 짧게 본다고 말한다.
- JSON만 출력한다. 마크다운 코드 펜스를 쓰지 않는다.`

function userPrompt(input: PromptInput): string {
  const previewNote = input.preview
    ? 'preview=true. sections는 1~2개, months는 생략한다. 유료 본편을 요약만 보여 준다.'
    : 'preview=false. 본편이다.'
  const themeNote =
    input.theme === 'compatibility'
      ? '주제: 궁합. 두 사람의 일간과 오행을 비교한다. 기둥을 평균내거나 합치지 않는다. 누구의 기둥인지 nickname으로 가리킨다. months는 생략한다.'
      : `주제: ${THEMES[input.theme].title}. ${THEMES[input.theme].instruction}`
  const shape = input.preview
    ? '필드: intro, summary, sections(1~2), scores, lucky, outro, factLine. months는 넣지 않는다.'
    : input.theme !== 'compatibility' && THEMES[input.theme].months
      ? '필드: intro, summary, sections(2~6), scores, lucky, months(1월부터 12월까지 각 하나), outro, factLine.'
      : '필드: intro, summary, sections(2~6), scores, lucky, outro, factLine. months는 넣지 않는다.'
  return [
    themeNote,
    previewNote,
    shape,
    'scores[].score는 0부터 100까지의 정수다. lucky.number도 정수다.',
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
  ].join('\n')
}
