import type { PillarJson } from '@byeolsamak/saju-engine'
import type { LlmMessage } from '../llm/types.js'
import { areaIdsOf, TODAY_SCORE_LIMITS, TODAY_SCORE_THEME, type TodayScoreFacts } from './today-score.js'

/**
 * 오늘의 운세 점수 프롬프트. 프로덕션만 import한다(샌드박스 번들에 들어가지 않는다). 고치면 TODAY_SCORE_PROMPT_VERSION(src/version.ts)만 올린다.
 * 점수와 원인, 시간대, 행운 항목은 엔진이 정했다. 모델은 그것을 해요체 문장으로 옮긴다. 점수 숫자는 문장에 쓰지 않는다(화면이 따로 그린다).
 * 프롬프트에는 닉네임, 생년월일, 출생지, 성별, 날짜(on)가 없다.
 */
export interface TodayScorePromptInput {
  facts: TodayScoreFacts
  retry?: { reason: string; previous: string }
}

/** mock 제공자가 읽는 구조화 입력. 닉네임과 성별은 뺀다. */
export interface TodayScorePromptContext {
  theme: typeof TODAY_SCORE_THEME
  facts: TodayScoreFacts
}

export function todayScorePromptContext(facts: TodayScoreFacts): TodayScorePromptContext {
  const { nickname: _nickname, gender: _gender, ...chart } = facts.chart
  return { theme: TODAY_SCORE_THEME, facts: { ...facts, chart } }
}

export function buildTodayScoreMessages(input: TodayScorePromptInput): LlmMessage[] {
  const messages: LlmMessage[] = [
    { role: 'system', content: systemPrompt(input.facts.minor) },
    { role: 'user', content: userPrompt(input.facts) },
  ]
  if (input.retry) {
    messages.push({
      role: 'user',
      content: [
        '이전 출력은 검증에 실패했다. 아래 이유를 고쳐 JSON 전체를 다시 출력한다.',
        `실패 이유: ${input.retry.reason}`,
        '이전 출력(참고):',
        input.retry.previous.slice(0, 1600),
      ].join('\n'),
    })
  }
  return messages
}

const L = TODAY_SCORE_LIMITS

const systemPrompt = (minor: boolean) => `너는 별사막의 오늘의 운세 점수를 한국어로 쓴다. 타고난 사주, 그날의 일진, 점수와 그 원인, 시간대, 행운 항목은 이미 계산되어 [사실]에 있다.
사실:
- [사실]에 적힌 간지와 오행, 십성 이름만 쓴다. 일진과 점수를 다시 계산하거나 새로 만들지 않는다. 한자 간지 두 글자는 [사실]에 있는 것만 쓴다.
- 점수는 문장의 분위기에만 쓴다. 점수 숫자('72점')를 문장에 적지 않는다. 75 이상은 밝게, 55~74는 고르게, 55 미만은 쉬어 가자는 말로 쓴다.
- 영역과 시간대의 문장은 그 칸의 '원인'에 기댄다. 원인을 그대로 옮겨 적지 말고 쉬운 말로 풀어 쓴다(예: '재성이 드는 날' → 돈의 흐름이 보이는 날).
내용:
- 그날 하루의 이야기만 쓴다. 한 해의 운, 대운, 다른 날을 말하지 않는다. 날짜와 해를 문장에 적지 않는다.
- 앞날을 단정하지 않는다("반드시", "틀림없이"). 겁주지 않는다. 죽음, 병, 사고, 돈과 계약의 결과를 말하지 않는다. 낮은 점수도 해 볼 일 하나로 맺는다.
- 값, 결제, 유료 풀이로 이끄는 말을 쓰지 않는다. 읽는 사람을 이름으로 부르지 않는다. 성별과 나이를 짐작해 말하지 않는다.
${minor ? '- 읽는 사람은 어린 손님이다. 연애, 이성, 투자, 계약, 취업을 말하지 않는다. 친구, 가족, 공부, 용돈으로 쓴다.\n' : ''}말투:
- 여울이(별사막의 사막여우 점술사)가 건네는 말로 쓴다. 모두 해요체(~해요, ~예요)로 쓰고 '~습니다', '~입니다'로 끝내지 않는다.
- 다정하고 담백하게 쓴다. 느낌표와 이모지를 쓰지 않는다.
형식:
- JSON 하나만 출력한다. 코드 펜스와 설명을 붙이지 않는다.
- line: 한 문장, ${L.line.max}자 이내(40자 안팎).
- total: 총운. 세 문장 안팎, ${L.total.min}~${L.total.max}자.
- areas: [사실]의 영역 순서 그대로 {id, body}. body는 두 문장, ${L.area.min}~${L.area.max}자.
- slots: morning, afternoon, night 순서로 {id, body}. body는 한두 문장, ${L.slot.min}~${L.slot.max}자.
- outfit: [사실]의 행운의 코디 조각과 색을 넣어 권하는 한두 문장, ${L.outfit.max}자 이내.`

const brief = (pillar: Pick<PillarJson, 'hanja' | 'ko'>) => `${pillar.hanja}(${pillar.ko})`

function userPrompt(facts: TodayScoreFacts): string {
  const { chart, fortune, lucky } = facts
  const { year, month, day, hour } = chart.pillars
  const cause = (factors: Array<{ label: string; delta: number }>) =>
    factors.length === 0 ? '두드러진 원인 없음' : factors.map((factor) => `${factor.label}(${factor.delta > 0 ? '+' : ''}${factor.delta})`).join('; ')
  const lines = [
    '주제: 오늘의 운세 점수. [사실]의 점수와 원인을 하루의 이야기로 옮긴다.',
    '[사실]',
    `타고난 사주: 연주 ${brief(year)} 월주 ${brief(month)} 일주 ${brief(day)} ${hour ? `시주 ${brief(hour)}` : '시주 없음(태어난 시간 모름)'}`,
    `일간: ${day.stem.hanja} ${day.stem.element}. 원국의 세기: ${fortune.strength.label}. 돕는 기운: ${fortune.strength.favorable.join('·')}. 덜어야 할 기운: ${fortune.strength.unfavorable.join('·')}.`,
    `그날의 일진: ${brief(fortune.pillar)}. 그달(절월)의 기둥: ${brief(fortune.month)}.`,
    `총운 점수 ${fortune.total}. 원인: ${cause(fortune.factors)}`,
    `영역(순서대로 ${areaIdsOf(facts.minor).join(', ')}):`,
    ...fortune.areas.map((area) => `- ${area.id} ${area.title} ${area.score}. 원인: ${cause(area.factors)}`),
    '시간대:',
    ...fortune.slots.map((slot) => `- ${slot.id} ${slot.title} ${slot.score}. 시진 ${slot.pillars.map(brief).join(' ')}`),
    `흐름(그제~모레 총운): ${fortune.trend.map((item) => `${item.offset > 0 ? '+' : ''}${item.offset}일 ${item.total}`).join(', ')}`,
    `행운의 오행: ${lucky.element} (${lucky.basis})`,
    `행운의 코디: 상의 ${lucky.outfit.top}, 하의 ${lucky.outfit.bottom}, 포인트 ${lucky.outfit.accessory}, 색 ${lucky.outfit.colors.join('·')}`,
  ]
  return lines.join('\n')
}
