import type { Chart } from '@byeolsamak/saju-engine'
import type { Reading } from './schema.js'
import type { ThemeId } from './themes.js'

/** 2027 세는나이. 만 나이가 아니다. */
export const MINOR_MAX_AGE = 15

const ADULT_THEMES = new Set<ThemeId>(['love-2027', 'christmas-love', 'money-work-2027'])

const ADULT_WORD = /연애|연인|썸|데이트|고백|이별|결혼|배우자|애인|투자|계약|주식|부동산|대출|취업/

export function isMinorIn2027(chart: Chart): boolean {
  return chart.daeun.activeIn2027.koreanAge < MINOR_MAX_AGE
}

export function readingIsMinor(charts: Chart[]): boolean {
  return charts.some(isMinorIn2027)
}

export function isAdultTheme(theme: ThemeId | 'compatibility'): boolean {
  return theme !== 'compatibility' && ADULT_THEMES.has(theme)
}

export function checkMinorReading(
  reading: Reading,
  charts: Chart[],
): { ok: true } | { ok: false; reason: string } {
  if (!readingIsMinor(charts)) return { ok: true }
  const text = [
    reading.intro,
    reading.summary,
    reading.outro,
    ...reading.sections.flatMap((section) => [section.title, section.body]),
    ...reading.scores.flatMap((score) => [score.label, score.note ?? '']),
    reading.lucky.item,
    ...(reading.months ?? []).flatMap((month) => [month.keyword, month.body]),
  ].join('\n')
  const found = text.match(ADULT_WORD)
  if (!found) return { ok: true }
  return {
    ok: false,
    reason: `2027년 세는나이 ${MINOR_MAX_AGE}세 미만이다. '${found[0]}'처럼 연애·투자·계약 표현을 빼고 친구, 가족, 공부, 용돈으로 다시 쓴다.`,
  }
}
