import type { DailyChart, PillarJson, Today } from '@byeolsamak/saju-engine'
import type { LlmMessage } from '../llm/types.js'
import { DAILY_LIMITS, DAILY_THEME } from './daily.js'
import { PERSONA_VOICE, SARAK_DAILY_SHAPE } from './persona-voice.js'
import { DEFAULT_PERSONA_ID, type PersonaId } from './personas.js'
import { ELEMENT_WORD, type ElementKey } from './sarak-sample.js'

/**
 * 일일 풀이의 프롬프트. 프로덕션만 import한다(샌드박스 번들에 들어가지 않는다).
 * 주제 풀이의 프롬프트(prompts.ts)와 따로다. 여기를 고치면 DAILY_PROMPT_VERSION(src/version.ts)만 올린다.
 *
 * 모델은 일진과 오행을 계산하지 않는다. calculateDailyChart()와 calculateToday()의 값을 [사실]로 받는다.
 * 프롬프트에는 닉네임, 생년월일, 출생지, 성별, 풀이할 날짜(on)가 없다. 대운도 없다(일일 풀이는 대운을 계산하지 않는다).
 */
export interface DailyPromptInput {
  preview: boolean
  chart: DailyChart
  today: Today
  /** 없으면 기본 페르소나(여울이). */
  persona?: PersonaId
  retry?: { reason: string; previous: string }
}

/** mock 제공자가 읽는 구조화 입력. 닉네임과 성별은 뺀다. */
export interface DailyPromptContext {
  theme: typeof DAILY_THEME
  preview: boolean
  chart: DailyChart
  today: Today
  persona: PersonaId
}

export function dailyPromptContext(input: DailyPromptInput): DailyPromptContext {
  const { nickname: _nickname, gender: _gender, ...chart } = input.chart
  return { theme: DAILY_THEME, preview: input.preview, chart, today: input.today, persona: input.persona ?? DEFAULT_PERSONA_ID }
}

export function buildDailyMessages(input: DailyPromptInput): LlmMessage[] {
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

const YEOUL_VOICE = [
  "- 여울이(별사막의 사막여우 점술사)가 건네는 말로 쓴다. 모두 해요체(~해요, ~예요)로 쓰고 '~습니다', '~입니다'로 끝내지 않는다.",
  '- 다정하고 담백하게 쓴다. 느낌표와 이모지를 쓰지 않는다.',
].join('\n')

/**
 * 사락. 말투의 둘째·셋째 줄과 규칙 묶음은 주제 풀이와 같은 문장(persona-voice.ts)을 그대로 쓴다. 출처는 docs/personas/sarak.md다.
 * 그 문서가 일일 풀이에 대해 적은 짜임과 길이(SARAK_DAILY_SHAPE)는 여기서 쓴다.
 */
const SARAK_VOICE = [
  '- 사락(사주집 「별사막」의 주인, 별 모래를 읽어 주는 이)의 말로 쓴다. line과 body 모두 사락의 말투다. 느리고 낮게, 짧은 문장을 쉼표로 숨을 고르며 잇는다.',
  PERSONA_VOICE.sarak.toneLines[1],
  PERSONA_VOICE.sarak.toneLines[2],
  `- line의 짜임(${SARAK_DAILY_SHAPE.line.sentences}): ${SARAK_DAILY_SHAPE.line.parts.join('. 이어서 ')}.`,
  `- body의 짜임(${SARAK_DAILY_SHAPE.body.sentences}): ${SARAK_DAILY_SHAPE.body.parts.join(', ')}.`,
  "- '그날의 기운'은 [사실]의 '그날 힘이 실리는 기운'이다. 문장의 분위기를 그 기운에 맞춘다.",
  '- 아래 사락 규칙에서 intro, summary, sections, months, scores, lucky, outro, factLine을 말하는 줄은 line과 body로 바꿔 읽는다. 이 풀이에는 그 칸이 없다. 절입 경계 안내는 문장에 넣지 않는다.',
  PERSONA_VOICE.sarak.rules ?? '',
].join('\n')

const systemPrompt = (persona: PersonaId) => `너는 별사막의 일일 풀이를 한국어로 쓴다. 타고난 사주와 그날의 일진, 그날 힘이 실리는 기운은 이미 계산되어 [사실]에 있다.
사실:
- [사실]에 적힌 간지와 오행만 쓴다. 일진과 오행을 다시 계산하거나 새로 만들지 않는다. 한자 간지 두 글자는 [사실]에 있는 것만 쓴다.
- [사실]에 없는 신살, 격국, 용신, 합·충·형, 지장간, 대운, 세운, 월운을 말하지 않는다.
내용:
- 그날 하루의 이야기만 쓴다. 한 해의 운, 다른 날, 다른 주제를 말하지 않는다. 날짜와 해를 문장에 적지 않는다.
- 타고난 기운(일간의 오행)과 그날의 기운이 만나는 모습을 말하고, 그날 해 보기 좋은 것 하나를 가볍게 건넨다.
- 앞날을 단정하지 않는다("반드시", "틀림없이", "~할 거예요"). 겁주지 않는다. 죽음, 병, 사고, 돈과 계약의 결과를 말하지 않는다.
- 값, 결제, 유료 풀이, 더 자세한 풀이로 이끄는 말을 쓰지 않는다.
- 읽는 사람을 이름으로 부르지 않는다. 성별과 나이를 짐작해 말하지 않는다.
말투:
${persona === 'sarak' ? SARAK_VOICE : YEOUL_VOICE}
형식:
- JSON 하나만 출력한다. 코드 펜스와 설명을 붙이지 않는다. 칸은 line과 body 둘이다.
- line: 한두 문장. 공백과 부호를 포함해 ${DAILY_LIMITS.line}자 이내다. 넘으면 내보내지 못한다. 40자 안팎으로 쓴다.
- body: 두세 문장. 공백과 부호를 포함해 ${DAILY_LIMITS.body}자 이내다. 80~120자면 충분하다. line의 문장을 되풀이하지 않는다.`

const brief = (pillar: PillarJson) => `${pillar.hanja}(${pillar.ko})`
const element = (key: string) => `${key}(${ELEMENT_WORD[key as ElementKey]})`

function userPrompt(input: DailyPromptInput): string {
  const { chart, today } = input
  const { year, month, day, hour } = chart.pillars
  const e = chart.elements
  const lines = [
    '주제: 일일 풀이. [사실]의 타고난 사주와 그날의 일진으로 그날 하루를 말한다.',
    '[사실]',
    `타고난 사주: 연주 ${brief(year)} 월주 ${brief(month)} 일주 ${brief(day)} ${hour ? `시주 ${brief(hour)}` : '시주 없음(태어난 시간 모름). 시주와 시간대 이야기는 하지 않는다.'}`,
    `타고난 기운(일간): ${day.stem.hanja} ${element(day.stem.element)}·${day.stem.yinYang}`,
    `표면 오행(${hour ? 8 : 6}글자): 목 ${e.목} 화 ${e.화} 토 ${e.토} 금 ${e.금} 수 ${e.수}`,
    `그날의 일진: ${today.pillar.hanja}(${today.pillar.ko}). 천간 ${today.pillar.stem.hanja} ${element(today.pillar.stem.element)}, 지지 ${today.pillar.branch.hanja} ${element(today.pillar.branch.element)}.`,
    `그날 힘이 실리는 기운: ${element(today.element)}`,
  ]
  if (chart.boundary && chart.uncertain.length > 0) {
    lines.push(`불확실: 태어난 날에 ${chart.boundary.term} 절입이 있어 연주와 월주가 달라질 수 있다. 연주와 월주에 기대는 말은 하지 않는다.`)
  }
  return lines.join('\n')
}
