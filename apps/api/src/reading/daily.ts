import type { DailyPersonInput } from '@byeolsamak/contracts'
import { dailyFactLine, type DailyBirthRequest, type DailyChart, type Today } from '@byeolsamak/saju-engine'
import { z } from 'zod'
import { checkSarakText } from './persona-checks.js'
import type { PersonaId } from './personas.js'
import { findFear } from './tone.js'

/**
 * 일일 풀이(POST /v1/readings/daily)의 모양과 검사. 프로덕션(daily-service.ts)과 스테이징 샌드박스(sandbox/app.ts)가 같이 쓴다.
 * 이 파일은 샌드박스 번들에 들어간다. 프롬프트 문장은 daily-prompts.ts에 둔다.
 *
 * 주제가 아니다: THEME_IDS에 없고 GET /v1/themes에 나오지 않는다. 응답에는 summary, sections, scores, lucky, months가 없다.
 */
export const DAILY_THEME = 'daily'
export const DAILY_TITLE = '일일 풀이'

/** 글자 수 상한(공백과 부호 포함). docs/personas/sarak.md 5절의 값이고 모든 페르소나에 같다. */
export const DAILY_LIMITS = { line: 60, body: 200 } as const

/**
 * 모델(또는 문장 틀)이 내는 칸. factLine은 모델이 쓰지 않고 서버가 붙인다.
 * 길이를 넘으면 스키마 실패다. 자르지 않는다: 한 번 다시 쓰게 하고, 또 넘으면 502 invalid_model_output이다.
 */
export const dailyDraftSchema = z.object({
  line: z
    .string()
    .trim()
    .min(1)
    .max(DAILY_LIMITS.line, `line은 공백과 부호를 포함해 ${DAILY_LIMITS.line}자 이내여야 한다. 더 짧게 다시 쓴다.`)
    .regex(/^[^\r\n]+$/, 'line에 줄바꿈을 넣지 않는다.')
    .describe(`그날의 한 줄. 한두 문장, 공백 포함 ${DAILY_LIMITS.line}자 이내.`),
  body: z
    .string()
    .trim()
    .min(1)
    .max(DAILY_LIMITS.body, `body는 공백과 부호를 포함해 ${DAILY_LIMITS.body}자 이내여야 한다. 더 짧게 다시 쓴다.`)
    .describe(`그날의 본문. 두세 문장, 공백 포함 ${DAILY_LIMITS.body}자 이내.`)
    .optional(),
})

export type DailyDraft = z.infer<typeof dailyDraftSchema>

/** 응답의 reading. line, (있으면) body, 서버가 만든 factLine. */
export interface DailyReading {
  line: string
  body?: string
  factLine: string
}

export interface DailyFacts {
  chart: DailyChart
  today: Today
}

/**
 * 요청의 사람 → 엔진 입력. hourBranch 칸이 있으면(null 포함) time보다 먼저다: 시진이면 시진으로, null이면 시각 모름으로 읽는다.
 * 둘 다 없으면 시각 모름이다(주제 풀이의 time: null과 같다).
 */
export function dailyBirthRequest(person: DailyPersonInput): DailyBirthRequest {
  const { hourBranch, time, ...rest } = person
  if (hourBranch === undefined) return { ...rest, time: time ?? null }
  return hourBranch === null ? { ...rest, time: null } : { ...rest, time: null, hourBranch }
}

const HANJA_GANJI =/[甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥]/g

/** 일일 풀이에만 있는 금지: 값과 결제, 그날 밖의 이야기, 성별, 합쇼체. 낱말 목록은 좁게 잡는다(넓히면 재시도가 는다). */
const DAILY_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /대추\s?야자|결제|가격|유료|요금|구매|본편|전체 풀이|\d[\d,]*\s?원(?:[으은이을에의도만,.\s]|$)/m, label: '값·결제·유료 풀이' },
  { pattern: /세운|대운|월운|신년운|(?<!\d)(?:19|20)\d\d(?!\d)/, label: '그날 밖의 이야기(대운, 해의 운, 연도)' },
  { pattern: /남성|여성|남자|여자/, label: '성별' },
  { pattern: /니다(?=[.!?…"'\s]|$)|십시오/m, label: '합쇼체' },
]

/**
 * 스키마를 통과한 line·body를 본다. 순서: 간지(원국과 그날 일진에 있는 것만) → 겁주는 말과 단정(주제 풀이와 같은 목록)
 * → 일일 전용 금지 → 페르소나 전용 검사(사락). 어기면 이유를 돌려주고, 부르는 쪽이 한 번 다시 쓰게 한다. 문장을 고치지 않는다.
 */
export function checkDaily(draft: DailyDraft, facts: DailyFacts, persona: PersonaId): { ok: true } | { ok: false; reason: string } {
  const texts = [draft.line, ...(draft.body === undefined ? [] : [draft.body])]
  const text = texts.join('\n')

  const { year, month, day, hour } = facts.chart.pillars
  const allowed = new Set([year.hanja, month.hanja, day.hanja, ...(hour ? [hour.hanja] : []), facts.today.pillar.hanja])
  const unknown = [...text.matchAll(HANJA_GANJI)].map((match) => match[0]).filter((ganji) => !allowed.has(ganji))
  if (unknown.length > 0) return { ok: false, reason: `[사실]에 없는 간지: ${[...new Set(unknown)].join(', ')}` }

  const fear = findFear(text)
  if (fear) {
    return { ok: false, reason: `'${fear.found}'(${fear.label})처럼 겁주거나 단정하는 표현이 있다. 그 표현 없이 그날의 기운만 가볍게 쓴다.` }
  }
  for (const { pattern, label } of DAILY_PATTERNS) {
    const found = pattern.exec(text)
    if (found) return { ok: false, reason: `일일 풀이에 쓰지 않는 표현이 있다: '${found[0].trim()}'(${label}). 그 표현 없이 다시 쓴다.` }
  }
  if (persona === 'sarak') return checkSarakText(texts, texts)
  return { ok: true }
}

/** JSON 값 → 검사를 통과한 초안. 프로덕션은 모델 출력에, 샌드박스는 문장 틀에 같은 함수를 쓴다. */
export function validateDaily(
  value: unknown,
  facts: DailyFacts,
  persona: PersonaId,
): { ok: true; draft: DailyDraft } | { ok: false; reason: string } {
  const shaped = dailyDraftSchema.safeParse(value)
  if (!shaped.success) {
    const reason = shaped.error.issues
      .slice(0, 6)
      .map((issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`)
      .join('; ')
    return { ok: false, reason }
  }
  const checked = checkDaily(shaped.data, facts, persona)
  return checked.ok ? { ok: true, draft: shaped.data } : checked
}

/** 초안에 서버의 사실 줄을 붙인다. 문장은 건드리지 않는다(이름으로 바꾸지 않는다. 일일 풀이는 읽는 사람을 부르지 않는다). */
export function finishDaily(draft: DailyDraft, chart: DailyChart): DailyReading {
  return {
    line: draft.line,
    ...(draft.body === undefined ? {} : { body: draft.body }),
    factLine: dailyFactLine(chart),
  }
}
