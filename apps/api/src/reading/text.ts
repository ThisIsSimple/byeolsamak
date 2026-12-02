import type { Reading } from './schema.js'

/** 풀이 본문: summary, sections, 점수 설명, 달별 칸. 여울이의 말(intro, outro)과 lucky, factLine은 들어 있지 않다. */
export function bodyParts(reading: Reading): string[] {
  return [
    reading.summary,
    ...reading.sections.flatMap((section) => [section.title, section.body]),
    ...reading.scores.flatMap((score) => [score.label, score.note ?? '']),
    ...(reading.months ?? []).flatMap((month) => [month.keyword, month.body]),
  ]
}

/** 손님이 읽는 글자 전부. 검증기들이 같은 범위를 보게 여기 한 곳에서 모은다. */
export function collectText(reading: Reading): string {
  return [
    reading.intro,
    ...bodyParts(reading),
    reading.outro,
    reading.factLine,
    reading.lucky.color,
    reading.lucky.direction,
    reading.lucky.item,
  ].join('\n')
}
