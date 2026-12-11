import type { Chart } from '@byeolsamak/saju-engine'
import { weakestElement } from './facts.js'
import type { Reading } from './schema.js'
import { THEMES, configuredSections, type ThemeId } from './themes.js'

/**
 * 모델 없이 풀이 모양을 채우는 쪽(mock 제공자, 스테이징 샌드박스)이 같이 쓰는 값.
 * 점수와 행운 칸은 차트에서만 나온다. 문장은 여기 없다.
 */
export interface SampleInput {
  theme: ThemeId | 'compatibility'
  preview: boolean
  charts: Chart[]
}

const LUCKY: Record<string, { color: string; direction: string; item: string }> = {
  목: { color: '초록', direction: '동쪽', item: '새싹' },
  화: { color: '붉은빛', direction: '남쪽', item: '등불' },
  토: { color: '모래색', direction: '중앙', item: '따뜻한 돌' },
  금: { color: '흰색', direction: '서쪽', item: '작은 고리' },
  수: { color: '남색', direction: '북쪽', item: '밤하늘' },
}

const LUCKY_NUMBER = { 목: 3, 화: 7, 토: 5, 금: 9, 수: 1 } as const

export function luckyFor(chart: Chart): Reading['lucky'] {
  const weakest = weakestElement(chart)
  return { ...LUCKY[weakest], number: LUCKY_NUMBER[weakest] }
}

/** 2027 세는나이 15세 미만이면 연애·돈 주제의 제목을 바꿔 부른다. */
export function displayTitle(theme: SampleInput['theme'], minor: boolean): string {
  if (!minor) return theme === 'compatibility' ? '궁합' : THEMES[theme].title
  if (theme === 'love-2027') return '2027년의 마음'
  if (theme === 'christmas-love') return '이브의 따뜻한 공기'
  if (theme === 'money-work-2027') return '2027년의 공부와 용돈'
  if (theme === 'compatibility') return '궁합'
  return THEMES[theme].title
}

export function scoresFor(input: SampleInput, minor: boolean): Reading['scores'] {
  const chart = input.charts[0]
  const base = 42 + chart.elements.화 * 6 + chart.elements.목 * 3
  const clamp = (value: number) => Math.max(0, Math.min(100, value))
  if (input.theme === 'compatibility') {
    return [
      { key: 'overall', label: '전체', score: clamp(base) },
      { key: 'friction', label: '부딪힘', score: clamp(70 - chart.elements.금 * 5) },
    ]
  }
  if (input.theme === 'money-work-2027') {
    return minor
      ? [
          { key: 'pocket', label: '용돈', score: clamp(base) },
          { key: 'study', label: '공부', score: clamp(base + 4) },
        ]
      : [
          { key: 'money', label: '돈', score: clamp(base + chart.elements.토 * 4) },
          { key: 'work', label: '일', score: clamp(base + 4) },
        ]
  }
  if (input.theme === 'love-2027' || input.theme === 'christmas-love') {
    return minor
      ? [
          { key: 'friendship', label: '친구', score: clamp(base + 5) },
          { key: 'family', label: '가족', score: clamp(base - 3) },
        ]
      : [
          { key: 'romance', label: '연애', score: clamp(base + 5) },
          { key: 'timing', label: '타이밍', score: clamp(base - 3) },
        ]
  }
  if (input.theme === 'santa-gift') {
    return [
      { key: 'deeds', label: '착한 일', score: clamp(base + 6) },
      { key: 'gift', label: '선물', score: clamp(base + chart.elements.수 * 3) },
    ]
  }
  if (input.theme === 'natal') {
    return [
      { key: 'self', label: '기질', score: clamp(base) },
      { key: 'talent', label: '재능', score: clamp(base + chart.elements.수 * 4) },
    ]
  }
  return [
    { key: 'overall', label: '한 해', score: clamp(base) },
    { key: 'caution', label: '조심', score: clamp(55 + chart.elements.수 * 3) },
  ]
}

/** 모델 없는 예시도 운영 스키마가 요구하는 섹션과 같은 id·제목·순서를 낸다. */
export function sampleSections(theme: SampleInput['theme'], preview: boolean, fallback: Reading['sections']): Reading['sections'] {
  const fields = configuredSections(theme, preview)
  if (!fields) return fallback
  return fields.map(({ id, title }, index) => ({ id, title, body: fallback[index % fallback.length].body }))
}
