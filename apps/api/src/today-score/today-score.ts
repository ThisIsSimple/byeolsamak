import type { DailyPersonInput } from '@byeolsamak/contracts'
import {
  AREA_IDS,
  MINOR_AREA_IDS,
  SLOT_IDS,
  calculateTodayScore,
  dailyFactLine,
  type AreaId,
  type DailyChart,
  type SlotId,
  type TodayScore,
} from '@byeolsamak/saju-engine'
import { z } from 'zod'
import { MINOR_MAX_AGE } from '../reading/age.js'
import { findFear } from '../reading/tone.js'
import { luckyOf, type TodayLucky } from './lucky.js'

/**
 * 오늘의 운세 점수(POST /v1/readings/today-score)의 모양과 검사. 프로덕션(today-score-service.ts)과 스테이징 샌드박스가 같이 쓴다.
 * 이 파일은 샌드박스 번들에 들어간다. 모델 코드와 프롬프트를 import하지 않는다.
 *
 * 점수, 시간대, 흐름 그래프, 행운 항목은 엔진(calculateTodayScore)과 lucky.ts가 정한다. 모델은 그 값을 문장으로 옮기기만 한다.
 * 일일 풀이(daily)와 다른 경로다: daily는 한 줄과 짧은 본문이고 점수가 없다.
 */
export const TODAY_SCORE_THEME = 'today-score'
export const TODAY_SCORE_TITLE = '오늘의 운세 점수'

export const TODAY_SCORE_LIMITS = {
  line: { min: 8, max: 60 },
  total: { min: 80, max: 260 },
  area: { min: 25, max: 130 },
  slot: { min: 20, max: 100 },
  outfit: { min: 15, max: 100 },
} as const

const text = (name: string, limit: { min: number; max: number }, describe: string) =>
  z
    .string()
    .trim()
    .min(limit.min, `${name}은 ${limit.min}자 이상이어야 한다.`)
    .max(limit.max, `${name}은 공백과 부호를 포함해 ${limit.max}자 이내여야 한다. 더 짧게 다시 쓴다.`)
    .describe(describe)

const ALL_AREA_IDS = [...new Set<AreaId>([...AREA_IDS, ...MINOR_AREA_IDS])] as [AreaId, ...AreaId[]]

/** 모델이 내는 칸. factLine은 서버가 붙인다. 영역과 시간대의 id와 순서는 서버가 정한 것과 같아야 한다(checkTodayScore). */
export const todayScoreDraftSchema = z.object({
  line: text('line', TODAY_SCORE_LIMITS.line, '오늘의 한 줄. 한 문장, 40자 안팎.'),
  total: text('total', TODAY_SCORE_LIMITS.total, '총운. 세 문장 안팎, 120~200자.'),
  areas: z
    .array(
      z.object({
        id: z.enum(ALL_AREA_IDS),
        body: text('areas.body', TODAY_SCORE_LIMITS.area, '그 영역의 오늘. 두 문장, 50~90자.'),
      }),
    )
    .length(AREA_IDS.length),
  slots: z
    .array(
      z.object({
        id: z.enum(SLOT_IDS),
        body: text('slots.body', TODAY_SCORE_LIMITS.slot, '그 시간대의 오늘. 한두 문장, 40~70자.'),
      }),
    )
    .length(SLOT_IDS.length),
  outfit: text('outfit', TODAY_SCORE_LIMITS.outfit, '행운의 코디를 권하는 한두 문장.'),
})

export type TodayScoreDraft = z.infer<typeof todayScoreDraftSchema>

/** 응답의 reading. 미리보기에는 없다. */
export interface TodayScoreReading extends TodayScoreDraft {
  factLine: string
}

export interface TodayScoreFacts {
  chart: DailyChart
  fortune: TodayScore
  lucky: TodayLucky
  minor: boolean
}

/** `on`이 든 해의 세는나이가 15세 미만이면 어린 손님이다. 생일의 양력 해로 센다(음력 생일도 양력으로 바꾼 해). */
export function isMinorOn(chart: Pick<DailyChart, 'solarDate'>, on: string): boolean {
  return Number(on.slice(0, 4)) - Number(chart.solarDate.slice(0, 4)) + 1 < MINOR_MAX_AGE
}

/** 원국과 날짜 → 점수, 행운 항목, 어린 손님 여부. 프로덕션과 샌드박스가 같은 함수를 쓴다. */
export function todayScoreFactsOf(chart: DailyChart, on: string): TodayScoreFacts {
  const minor = isMinorOn(chart, on)
  const fortune = calculateTodayScore(chart, on, { ...(chart.gender ? { gender: chart.gender } : {}), minor })
  return { chart, fortune, lucky: luckyOf(fortune, chart, minor), minor }
}

export function areaIdsOf(minor: boolean): readonly AreaId[] {
  return minor ? MINOR_AREA_IDS : AREA_IDS
}

/** 요청의 사람은 일일 풀이와 같은 모양이다(dailyPersonSchema). */
export type TodayPersonInput = DailyPersonInput

const HANJA_GANJI = /[甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥]/g
const ADULT_WORD = /연애|연인|썸|데이트|고백|이별|결혼|배우자|애인|투자|계약|주식|부동산|대출|취업|이성/

const TODAY_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /대추\s?야자|결제|가격|유료|요금|구매|본편|전체 풀이|\d[\d,]*\s?원(?:[으은이을에의도만,.\s]|$)/m, label: '값·결제·유료 풀이' },
  { pattern: /세운|대운|(?<!\d)(?:19|20)\d\d(?!\d)/, label: '그날 밖의 이야기(대운, 해의 운, 연도)' },
  { pattern: /남성|여성|남자|여자/, label: '성별' },
  { pattern: /니다(?=[.!?…"'\s]|$)|십시오/m, label: '합쇼체' },
  { pattern: /\d+\s?점/, label: '점수 숫자(점수는 화면이 따로 보여 준다)' },
]

/** 모든 문장을 한 줄씩. 검사가 같은 범위를 본다. */
export function todayScoreTexts(draft: TodayScoreDraft): string[] {
  return [draft.line, draft.total, ...draft.areas.map((area) => area.body), ...draft.slots.map((slot) => slot.body), draft.outfit]
}

/**
 * 스키마를 통과한 초안을 본다. 순서: 칸의 id와 순서 → 간지(원국, 일진, 월운, 시간대·흐름의 기둥만) → 겁주는 말과 단정
 * → 오늘의 운세 점수 전용 금지 → 어린 손님의 어른 낱말. 어기면 이유를 돌려주고 부르는 쪽이 한 번 다시 쓰게 한다.
 */
export function checkTodayScore(draft: TodayScoreDraft, facts: TodayScoreFacts): { ok: true } | { ok: false; reason: string } {
  const areaIds = areaIdsOf(facts.minor)
  const gotAreas = draft.areas.map((area) => area.id)
  if (gotAreas.join(',') !== areaIds.join(',')) {
    return { ok: false, reason: `areas의 id와 순서는 ${areaIds.join(', ')}여야 한다. 받은 것: ${gotAreas.join(', ')}` }
  }
  const gotSlots = draft.slots.map((slot) => slot.id)
  if (gotSlots.join(',') !== SLOT_IDS.join(',')) {
    return { ok: false, reason: `slots의 id와 순서는 ${SLOT_IDS.join(', ')}여야 한다.` }
  }
  const texts = todayScoreTexts(draft)
  const all = texts.join('\n')

  const { year, month, day, hour } = facts.chart.pillars
  const allowed = new Set([
    year.hanja,
    month.hanja,
    day.hanja,
    ...(hour ? [hour.hanja] : []),
    facts.fortune.pillar.hanja,
    facts.fortune.month.hanja,
    ...facts.fortune.slots.flatMap((slot) => slot.pillars.map((pillar) => pillar.hanja)),
    ...facts.fortune.trend.map((item) => item.pillar.hanja),
  ])
  const unknown = [...all.matchAll(HANJA_GANJI)].map((match) => match[0]).filter((ganji) => !allowed.has(ganji))
  if (unknown.length > 0) return { ok: false, reason: `[사실]에 없는 간지: ${[...new Set(unknown)].join(', ')}` }

  const fear = findFear(all)
  if (fear) {
    return { ok: false, reason: `'${fear.found}'(${fear.label})처럼 겁주거나 단정하는 표현이 있다. 그 표현 없이 그날의 기운만 가볍게 쓴다.` }
  }
  for (const { pattern, label } of TODAY_PATTERNS) {
    const found = pattern.exec(all)
    if (found) return { ok: false, reason: `오늘의 운세 점수에 쓰지 않는 표현이 있다: '${found[0].trim()}'(${label}). 그 표현 없이 다시 쓴다.` }
  }
  if (facts.minor) {
    const found = all.match(ADULT_WORD)
    if (found) {
      return { ok: false, reason: `세는나이 ${MINOR_MAX_AGE}세 미만이다. '${found[0]}'처럼 연애·투자·계약 표현을 빼고 친구, 가족, 공부, 용돈으로 다시 쓴다.` }
    }
  }
  return { ok: true }
}

/** JSON 값 → 검사를 통과한 초안. 프로덕션은 모델 출력에, 샌드박스와 mock은 문장 틀에 같은 함수를 쓴다. */
export function validateTodayScore(value: unknown, facts: TodayScoreFacts): { ok: true; draft: TodayScoreDraft } | { ok: false; reason: string } {
  const shaped = todayScoreDraftSchema.safeParse(value)
  if (!shaped.success) {
    const reason = shaped.error.issues
      .slice(0, 6)
      .map((issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`)
      .join('; ')
    return { ok: false, reason }
  }
  const checked = checkTodayScore(shaped.data, facts)
  return checked.ok ? { ok: true, draft: shaped.data } : checked
}

/** 서버의 사실 줄: 원국(일일 풀이와 같은 줄)과 그날의 일진. */
export function todayScoreFactLine(chart: DailyChart, fortune: TodayScore): string {
  return `${dailyFactLine(chart)} · 일진 ${fortune.pillar.hanja}(${fortune.pillar.ko})`
}

export function finishTodayScore(draft: TodayScoreDraft, facts: Pick<TodayScoreFacts, 'chart' | 'fortune'>): TodayScoreReading {
  return { ...draft, factLine: todayScoreFactLine(facts.chart, facts.fortune) }
}

/* ── 문장 틀 ─────────────────────────────────────────
 * mock 제공자와 스테이징 샌드박스가 쓴다. 점수 띠와 원인(factors)만 보고 고른다. 품질 표본이 아니다.
 */

type Band = 'high' | 'mid' | 'low'
const bandOf = (score: number): Band => (score >= 75 ? 'high' : score >= 55 ? 'mid' : 'low')

const LINE: Record<Band, string[]> = {
  high: ['바람이 등을 밀어 주는 하루예요. 미뤄 둔 일을 꺼내 보세요.', '별이 또렷한 날이에요. 마음먹은 일을 시작하기 좋아요.'],
  mid: ['잔잔한 모래길 같은 하루예요. 하던 일을 차분히 이어 가요.', '크게 흔들리지 않는 날이에요. 작은 일부터 정리해 봐요.'],
  low: ['바람이 조금 거센 날이에요. 속도를 늦추면 편해져요.', '숨을 고르기 좋은 날이에요. 무리하지 않고 쉬어 가요.'],
}

const TOTAL: Record<Band, string> = {
  high: '오늘은 타고난 기운과 하루의 기운이 잘 맞물려요. 사람을 만나도, 혼자 일을 해도 흐름이 부드럽게 이어져요. 마음에 두었던 일을 하나 골라 먼저 손을 대 보면 좋아요.',
  mid: '오늘은 큰 굴곡 없이 고르게 흘러가는 날이에요. 새로 벌이기보다 하던 일을 다듬을 때 손이 잘 가요. 저녁에는 하루를 짧게 돌아보며 내일 할 일을 적어 두면 좋아요.',
  low: '오늘은 하루의 기운이 타고난 결과 조금 엇갈려요. 서두르면 작은 실수가 생기기 쉬우니 한 번 더 확인해요. 쉬는 시간을 일부러 챙기면 오후부터 마음이 가벼워져요.',
}

const AREA_BODY: Record<AreaId, Record<Band, string>> = {
  wealth: {
    high: '돈의 흐름이 밝은 날이에요. 미뤄 둔 정산이나 가계부 정리를 하면 손에 남는 것이 보여요.',
    mid: '들어오고 나가는 돈이 고른 날이에요. 꼭 필요한 것만 사면 마음이 편해요.',
    low: '지갑을 여는 손이 가벼워지기 쉬운 날이에요. 큰 지출은 하루 미뤄 두어요.',
  },
  love: {
    high: '마음이 잘 전해지는 날이에요. 고마운 사람에게 먼저 말을 건네 보세요.',
    mid: '잔잔하게 이어지는 날이에요. 짧은 안부 한 줄이 관계를 따뜻하게 해요.',
    low: '말이 엇갈리기 쉬운 날이에요. 서운한 마음은 하루 묵혀 두고 천천히 말해요.',
  },
  work: {
    high: '맡은 일에 힘이 붙는 날이에요. 발표나 제안처럼 앞에 서는 일을 해 보세요.',
    mid: '하던 일을 차근차근 이어 가기 좋은 날이에요. 순서를 적어 두면 빨라져요.',
    low: '일의 순서가 꼬이기 쉬운 날이에요. 중요한 것 하나만 끝내도 충분해요.',
  },
  health: {
    high: '몸이 가볍게 움직이는 날이에요. 가벼운 산책이나 스트레칭이 잘 맞아요.',
    mid: '몸의 리듬이 고른 날이에요. 물을 자주 마시고 제때 식사를 챙겨요.',
    low: '쉽게 지치는 날이에요. 일찍 잠자리에 들고 따뜻한 음식을 챙겨요.',
  },
  study: {
    high: '머리에 잘 들어오는 날이에요. 어려웠던 부분을 다시 펼쳐 보세요.',
    mid: '꾸준히 하기 좋은 날이에요. 짧게 나눠 여러 번 보면 오래 남아요.',
    low: '집중이 흩어지기 쉬운 날이에요. 짧게 하고 자주 쉬어 가요.',
  },
  friends: {
    high: '친구와 마음이 잘 맞는 날이에요. 같이 할 놀이나 공부를 먼저 제안해 보세요.',
    mid: '친구와 무난하게 지내는 날이에요. 고마운 친구에게 한마디 건네 봐요.',
    low: '친구와 말이 엇갈리기 쉬운 날이에요. 서운해도 한 번 더 들어 줘요.',
  },
  family: {
    high: '집 안이 따뜻한 날이에요. 가족에게 오늘 있었던 일을 이야기해 보세요.',
    mid: '가족과 고르게 지내는 날이에요. 작은 심부름 하나가 칭찬으로 돌아와요.',
    low: '집에서 말이 짧아지기 쉬운 날이에요. 먼저 웃으며 인사해 봐요.',
  },
}

const SLOT_BODY: Record<SlotId, Record<Band, string>> = {
  morning: {
    high: '아침 기운이 맑아요. 중요한 일을 오전에 먼저 해 두세요.',
    mid: '오전은 몸을 푸는 시간이에요. 가벼운 일부터 시작해요.',
    low: '오전에는 서두르지 않는 편이 좋아요. 천천히 하루를 열어요.',
  },
  afternoon: {
    high: '오후에 흐름이 가장 좋아요. 사람을 만나거나 일을 마무리해 보세요.',
    mid: '오후는 고르게 흘러가요. 하던 일을 이어 가면 충분해요.',
    low: '오후에는 집중이 흩어지기 쉬워요. 짧게 쉬고 다시 시작해요.',
  },
  night: {
    high: '밤에도 기운이 남아 있어요. 내일을 위한 준비를 해 두면 좋아요.',
    mid: '밤은 하루를 정리하기 좋아요. 짧은 메모로 마무리해요.',
    low: '밤에는 일찍 쉬는 것이 좋아요. 따뜻한 차 한 잔이 잘 맞아요.',
  },
}

/** 점수 띠로 문장을 고른다. pick(slot)은 같은 띠 안에서 몇 번째 문장을 쓸지다(샌드박스는 시드, mock은 0). */
export function draftTodayScore(facts: Pick<TodayScoreFacts, 'fortune' | 'lucky' | 'minor'>, pick: (slot: string) => number): TodayScoreDraft {
  const { fortune, lucky } = facts
  const band = bandOf(fortune.total)
  const lines = LINE[band]
  return {
    line: lines[pick('line') % lines.length],
    total: TOTAL[band],
    areas: fortune.areas.map((area) => ({ id: area.id, body: AREA_BODY[area.id][bandOf(area.score)] })),
    slots: fortune.slots.map((slot) => ({ id: slot.id, body: SLOT_BODY[slot.id][bandOf(slot.score)] })),
    outfit: `상의는 ${lucky.outfit.top}, 하의는 ${lucky.outfit.bottom}, 포인트는 ${lucky.outfit.accessory}. ${lucky.outfit.colors[0]} 빛이 ${lucky.element} 기운을 더해 줘요.`,
  }
}
