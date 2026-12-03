import type { ReadingPart } from './schema.js'

/**
 * 풀이 본문: 열쇠말, summary, sections(근거 줄 포함), 점수 설명, 달별 칸, 행운의 설명.
 * 여울이의 말(intro, outro)과 lucky의 낱말, factLine은 들어 있지 않다. 조각이면 있는 칸만 모은다.
 */
export function bodyParts(reading: ReadingPart): string[] {
  return [
    ...(reading.keywords ?? []),
    reading.summary ?? '',
    ...(reading.sections ?? []).flatMap((section) => [section.title, section.basis ?? '', section.body]),
    ...(reading.scores ?? []).flatMap((score) => [score.label, score.note ?? '']),
    ...(reading.months ?? []).flatMap((month) => [month.keyword, month.body]),
    reading.lucky?.note ?? '',
  ]
}

/** 손님이 읽는 글자 전부. 검증기들이 같은 범위를 보게 여기 한 곳에서 모은다. */
export function collectText(reading: ReadingPart): string {
  return [
    reading.intro ?? '',
    ...bodyParts(reading),
    reading.outro ?? '',
    reading.factLine ?? '',
    reading.lucky?.color ?? '',
    reading.lucky?.direction ?? '',
    reading.lucky?.item ?? '',
  ].join('\n')
}

/** 손님이 읽는 풀이의 글자 수. factLine과 행운 타일의 낱말은 세지 않는다. */
export function readingLength(reading: ReadingPart): number {
  return [reading.intro ?? '', ...bodyParts(reading), reading.outro ?? ''].join('').length
}
