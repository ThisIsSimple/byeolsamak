import type { z } from 'zod'
import { partSchema, type AreaBlock, type MonthsPart, type OpeningPart, type Reading, type ReadingPart } from './schema.js'
import {
  TIMING_SECTION,
  areasOfPart,
  openingSectionOf,
  outputTokenLimit,
  partsOf,
  type PartId,
  type ThemeId,
} from './themes.js'

/** 모델을 한 번 부르는 단위. 스키마로 받은 값을 풀이의 칸(ReadingPart)으로 옮긴다. */
export interface PartPlan {
  id: PartId
  schema: z.ZodTypeAny
  maxOutputTokens: number
  /** schema를 통과한 값 → 풀이의 칸. 칸의 id와 제목은 여기서 서버가 붙인다. */
  lift: (value: unknown) => ReadingPart
}

/** long이 false면 긴 본편이 있는 주제도 한 번에 받는다(personaWritesLong). */
export function planParts(theme: ThemeId | 'compatibility', preview: boolean, minor: boolean, long = true): PartPlan[] {
  return partsOf(theme, preview, long).map((id) => ({
    id,
    schema: partSchema(theme, preview, id, minor),
    maxOutputTokens: outputTokenLimit(theme, preview, id),
    lift: lifter(theme, id, minor),
  }))
}

function lifter(theme: ThemeId | 'compatibility', part: PartId, minor: boolean): PartPlan['lift'] {
  if (part === 'whole') return (value) => value as Reading
  if (part === 'opening') {
    // 모델은 첫 칸을 늘 natal 키로 쓴다. 칸의 id와 제목은 주제가 정한다(다섯 주제는 '타고난 결', 궁합은 '두 사람의 결').
    const section = openingSectionOf(theme)
    return (value) => {
      const { natal, ...rest } = value as OpeningPart
      return { ...rest, sections: [{ ...section, ...natal }] }
    }
  }
  if (part === 'months') {
    return (value) => {
      const { months, timing } = value as MonthsPart
      return { months, sections: [{ ...TIMING_SECTION, ...timing }] }
    }
  }
  const areas = areasOfPart(theme, minor, part)
  return (value) => {
    const blocks = value as Record<string, AreaBlock>
    return {
      sections: areas.map((area) => ({ id: area.id, title: area.title, basis: blocks[area.id].basis, body: blocks[area.id].body })),
      scores: areas.map((area) => ({ key: area.id, label: area.title, score: blocks[area.id].score, note: blocks[area.id].note })),
    }
  }
}

/** 조각을 계획한 순서대로 이어 붙인다. 칸(sections)과 점수(scores)는 순서대로 잇고 나머지는 그 조각의 값을 쓴다. */
export function mergeParts(parts: ReadingPart[]): Reading {
  const merged: ReadingPart = {}
  for (const part of parts) {
    const sections = [...(merged.sections ?? []), ...(part.sections ?? [])]
    const scores = [...(merged.scores ?? []), ...(part.scores ?? [])]
    Object.assign(merged, part, { sections }, scores.length > 0 ? { scores } : {})
  }
  return merged as Reading
}
