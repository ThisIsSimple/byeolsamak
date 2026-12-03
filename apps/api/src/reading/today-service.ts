import { todayModelSchema } from './schema.js'
import { todaySections } from './themes.js'
import { SCHEDULE_LABELS, TODAY_FORTUNE, type TodayFortuneBody } from '@byeolsamak/contracts'
import { readingCacheKey } from '../cache/key.js'
import type { LlmMessage } from '../llm/types.js'
import { TODAY_FORTUNE_PROMPT_VERSION } from '../version.js'
import { toGeminiSchema } from './gemini-schema.js'
import { PERSONA_VOICE } from './persona-voice.js'
import type { PersonaId } from './personas.js'
import type { GenerateArgs } from './service.js'
import { generateShort, type ShortInflight } from './short-service.js'
import { finishToday, todayContext, todayFortuneFacts, validateToday, type TodayDraft } from './today-fortune.js'

export type TodayInflight = ShortInflight<TodayDraft>
type Dependencies = Pick<GenerateArgs, 'provider' | 'cache' | 'ttlSeconds' | 'rates' | 'deadlineMs' | 'log'>

export async function generateTodayFortune(input: TodayFortuneBody, persona: PersonaId, deps: Dependencies, inflight: TodayInflight) {
  const started = Date.now()
  const facts = todayFortuneFacts(input, started)
  const preview = input.preview === true
  const context = todayContext(facts, input.schedule, preview, persona)
  const elements = facts.chart.elements
  const surface = `표면 오행(${facts.chart.pillars.hour ? 8 : 6}글자): 목 ${elements.목} 화 ${elements.화} 토 ${elements.토} 금 ${elements.금} 수 ${elements.수}`
  const messages: LlmMessage[] = [
    { role: 'system', content: [
      '별사막의 오늘의 운세를 한국어 해요체로 써요. 계산은 끝났어요. 일간과 일진의 오행이 만나는 모습을 일상의 말로 풀어요. 원국의 표면 오행 분포는 보조 근거예요. 근거 줄은 서버가 붙여요.',
      '일정은 손님이 고른 범위예요. 그 안의 구체적인 장면은 조건으로 제안하고, 직업과 감정을 짐작하지 마세요. 일정이 없으면 누구나 할 수 있는 일을 골라요.',
      '하루의 조언만 써요. 대운·세운·월운, 추가 사주 이론, 연애·투자·계약·합격과 건강 결과는 다루지 마세요.',
      PERSONA_VOICE[persona].today,
      'JSON의 line은 60자 이내 한 줄, body는 일정에 맞춘 풀이, action은 지금 혼자 할 수 있는 구체적인 행동 한 문장(100자 이내)이에요.',
      ...todaySections(preview).map(({ id, title, focus }) =>
        id === 'body' || id === 'action'
          ? `${id} (${title}): ${focus}.`
          : `sections 배열에 id "${id}", title "${title}", body(해요체)를 이 순서로 쓴다. 내용: ${focus}.`),
      preview ? '미리보기 본문은 한두 문장으로 써요.' : '본편은 그 기운을 일정에 살리는 방법, 걸리기 쉬운 점, 조절하는 방법을 네다섯 문장(600자 이내)으로 써요.',
    ].join('\n') },
    { role: 'user', content: [context.basis, surface, `선택한 일정: ${input.schedule === 'none' ? '없음' : SCHEDULE_LABELS[input.schedule]}`].join('\n') },
  ]
  const key = await readingCacheKey({ theme: TODAY_FORTUNE.id, version: TODAY_FORTUNE_PROMPT_VERSION, on: facts.on, preview, persona, schedule: input.schedule, messages, provider: deps.provider.id, model: deps.provider.model })
  const { draft, ...meta } = await generateShort({
    ...deps, started, key, inflight,
    tags: { theme: TODAY_FORTUNE.id, preview },
    validate: value => validateToday(value, facts, persona, preview),
    call: (retry, timeoutMs) => deps.provider.complete({
      messages: retry ? [...messages, { role: 'user', content: `이유를 고쳐 JSON 전체를 다시 써요. ${retry.reason}` }] : messages,
      responseSchema: toGeminiSchema(todayModelSchema(preview)), temperature: 0.7,
      maxOutputTokens: preview ? 1024 : 2048, context, timeoutMs,
    }),
  })
  return { ...meta, facts, reading: finishToday(draft, context.basis, preview) }
}
