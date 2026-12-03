import type { Chart } from '@byeolsamak/saju-engine'
import { checkMinorReading, readingIsMinor } from '../reading/age.js'
import { checkClaims, checkUncertain } from '../reading/claims.js'
import { finishDaily, validateDaily, type DailyFacts, type DailyReading } from '../reading/daily.js'
import { draftDaily } from '../reading/daily-sample.js'
import { guestFactLine, guestLabels, renderForGuests, wantsMonths, weakestElement } from '../reading/facts.js'
import { displayTitle, luckyFor, scoresFor } from '../reading/sample.js'
import { formatZodError, readingSchema, type Reading } from '../reading/schema.js'
import { personaChecks } from '../reading/persona-checks.js'
import { DEFAULT_PERSONA_ID, personaUsesNicknames, type PersonaId } from '../reading/personas.js'
import { draftSarakReading } from '../reading/sarak-sample.js'
import { checkTone } from '../reading/tone.js'
import type { ThemeId } from '../reading/themes.js'
import { pick, seedNumber } from './seed.js'
import {
  CORE,
  INTRO_FULL,
  INTRO_PREVIEW,
  MINOR_POOLS,
  MONTH_BODIES,
  MONTH_KEYWORDS,
  OUTRO_FULL,
  OUTRO_PREVIEW,
  PREVIEW_BODY,
  SANDBOX_MARKER,
  SCORE_NOTES,
  SUMMARY,
  THEME_POOLS,
  boundaryCaveat,
  type Facts,
  type PersonFacts,
} from './templates.js'

export type SandboxTheme = ThemeId | 'compatibility'

/** 문장 틀이 프로덕션 검사를 통과하지 못했다. 틀을 고쳐야 하는 버그다. */
export class SandboxRenderError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SandboxRenderError'
  }
}

/**
 * 차트와 시드로 예시 풀이를 만든다. 순수 함수다. 모델, 네트워크, 시계를 쓰지 않는다.
 * 프로덕션이 모델 출력에 하는 것과 같은 순서로 검사한다:
 * 손님 라벨 상태로 만들고 → zod 스키마 → 미성년·간지·절입·말투 검사 → 페르소나 전용 검사 → 닉네임으로 바꾼다.
 * 기본 페르소나(yeoul)는 templates.ts의 문장 틀을, 사락은 reading/sarak-sample.ts의 문장 틀을 쓴다.
 */
export function renderSandboxReading(
  charts: Chart[],
  theme: SandboxTheme,
  preview: boolean,
  seed: string,
  persona: PersonaId = DEFAULT_PERSONA_ID,
): Reading {
  const labels = guestLabels(charts.length)
  const guests = charts.map((chart, index) => ({ ...chart, nickname: labels[index] }))
  const draft =
    persona === 'sarak'
      ? draftSarakReading({ theme, preview, charts: guests }, (slot) => seedNumber(seed, slot))
      : draftReading(guests, theme, preview, seed)

  // 궁합은 12개월 표가 없는 주제와 같은 모양이다(프로덕션 service.ts와 같다).
  const schema = readingSchema(theme === 'compatibility' ? 'christmas-love' : theme, preview)
  const shaped = schema.safeParse(draft)
  if (!shaped.success) throw new SandboxRenderError(formatZodError(shaped.error))
  for (const check of [checkMinorReading, checkClaims, checkUncertain, checkTone, ...personaChecks(persona)]) {
    const result = check(shaped.data, charts)
    if (!result.ok) throw new SandboxRenderError(result.reason)
  }
  const named = renderForGuests(shaped.data, charts)
  // 읽는 사람을 부르지 않는 페르소나는 라벨을 닉네임으로 바꾸지 않는다(프로덕션 service.ts와 같다). factLine은 늘 서버가 만든 줄이다.
  return personaUsesNicknames(persona) ? named : { ...shaped.data, factLine: named.factLine }
}

/**
 * 일일 풀이의 예시. 순수 함수다. 프로덕션이 모델 출력에 하는 것과 같은 검사(validateDaily: 60자·200자, 금지 표현, 사락 규칙)를
 * 문장 틀에 그대로 건다. 넘거나 어기면 틀을 고쳐야 하는 버그다. 자르지 않는다.
 */
export function renderSandboxDaily(facts: DailyFacts, seed: string, persona: PersonaId = DEFAULT_PERSONA_ID): DailyReading {
  const checked = validateDaily(draftDaily(facts, persona, (slot) => seedNumber(seed, slot)), facts, persona)
  if (!checked.ok) throw new SandboxRenderError(checked.reason)
  return finishDaily(checked.draft, facts.chart)
}

function draftReading(charts: Chart[], theme: SandboxTheme, preview: boolean, seed: string): Reading {
  const primary = charts[0]
  const minor = readingIsMinor(charts)
  const facts = factsFor(charts, displayTitle(theme, minor))
  const pool = (minor && theme !== 'compatibility' ? MINOR_POOLS[theme] : undefined) ?? THEME_POOLS[theme]
  const caveat = charts
    .filter((chart) => chart.boundary && chart.uncertain.length > 0)
    .map((chart) => boundaryCaveat(chart.boundary?.term ?? ''))
    .join('')

  const sections = preview
    ? [{ id: 'preview', title: '짧은 미리보기', body: pick(PREVIEW_BODY, seed, 'preview')(facts) }]
    : [
        {
          id: 'core',
          title: '원국',
          body: [facts.first, ...(facts.second ? [facts.second] : [])]
            .map((person, index) => pick(CORE, seed, `core${index}`)(person))
            .join(' '),
        },
        { id: 'flow', title: pool.focusTitle, body: pick(pool.focus, seed, 'focus')(facts) },
        { id: 'advice', title: '참고', body: pick(pool.advice, seed, 'advice')(facts) },
      ]

  return {
    intro: pick(preview ? INTRO_PREVIEW : INTRO_FULL, seed, 'intro')(facts),
    summary: `${SANDBOX_MARKER}${pick(SUMMARY, seed, 'summary')(facts)}${caveat}`,
    sections,
    scores: scoresFor({ theme, preview, charts }, minor).map((score) => ({
      ...score,
      note: pick(SCORE_NOTES, seed, `note:${score.key}`)(facts),
    })),
    lucky: luckyFor(primary),
    months: wantsMonths({ theme, preview }) ? monthsFor(primary, seed) : undefined,
    outro: pick(preview ? OUTRO_PREVIEW : OUTRO_FULL, seed, 'outro')(facts),
    factLine: guestFactLine(charts),
  }
}

function monthsFor(chart: Chart, seed: string): NonNullable<Reading['months']> {
  return chart.fortune2027.calendarMonths.map((entry) => ({
    month: entry.month,
    keyword: pick(MONTH_KEYWORDS, seed, `month-keyword:${entry.month}`),
    body: pick(MONTH_BODIES, seed, `month-body:${entry.month}`),
    score: 40 + (seedNumber(seed, `month-score:${entry.month}`) % 51),
  }))
}

function factsFor(charts: Chart[], title: string): Facts {
  const primary = charts[0]
  const active = primary.daeun.activeIn2027.pillar
  const people = charts.map(personFacts)
  return {
    who: people.map((person) => person.name).join('과 '),
    title,
    first: people[0],
    second: people[1],
    seun: primary.fortune2027.pillarHanja,
    seunStem: primary.tenGods2027.seun.stem,
    seunBranch: primary.tenGods2027.seun.branch,
    daeun: active ? `${active.hanja} 대운(만 ${active.age}세부터)` : '첫 대운 전',
    daeunLabel: primary.daeun.label,
  }
}

function personFacts(chart: Chart): PersonFacts {
  const { year, month, day, hour } = chart.pillars
  const e = chart.elements
  return {
    name: chart.nickname,
    pillars: [`연주 ${year.hanja}`, `월주 ${month.hanja}`, `일주 ${day.hanja}`, ...(hour ? [`시주 ${hour.hanja}`] : [])].join(' · '),
    hourKnown: hour !== null,
    day: day.hanja,
    dayStem: day.stem.ko,
    dayElement: day.stem.element,
    elements: `오행 목 ${e.목} 화 ${e.화} 토 ${e.토} 금 ${e.금} 수 ${e.수}`,
    strongest: strongestElement(chart),
    weakest: weakestElement(chart),
  }
}

/** 표면 오행에서 가장 많은 것. 같으면 목·화·토·금·수 순서로 앞의 것. */
function strongestElement(chart: Chart): string {
  const order = ['목', '화', '토', '금', '수'] as const
  let strongest: (typeof order)[number] = order[0]
  for (const element of order) if (chart.elements[element] > chart.elements[strongest]) strongest = element
  return strongest
}
