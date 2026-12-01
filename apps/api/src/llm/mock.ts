import type { Chart } from '@byeolsamak/saju-engine'
import { readingIsMinor } from '../reading/age.js'
import type { Reading } from '../reading/schema.js'
import { THEMES, type ThemeId } from '../reading/themes.js'
import type { LlmProvider, LlmRequest, LlmResponse } from './types.js'

const STEM_INDEX: Record<string, number> = {
  갑: 0, 을: 1, 병: 2, 정: 3, 무: 4, 기: 5, 경: 6, 신: 7, 임: 8, 계: 9,
}

const LUCKY: Record<string, { color: string; direction: string; item: string }> = {
  목: { color: '초록', direction: '동쪽', item: '새싹' },
  화: { color: '붉은빛', direction: '남쪽', item: '등불' },
  토: { color: '모래색', direction: '중앙', item: '따뜻한 돌' },
  금: { color: '흰색', direction: '서쪽', item: '작은 고리' },
  수: { color: '남색', direction: '북쪽', item: '밤하늘' },
}

const MONTH_KEYWORDS = [
  '숨 고르기', '바람', '불씨', '모래', '별', '등불',
  '귀 기울임', '오아시스', '밤길', '따뜻한 말', '정리', '다음 걸음',
]

/**
 * Deterministic stand-in used in tests and whenever GEMINI_API_KEY is absent.
 * The prose is a stub. It is not a sample of model quality.
 */
export class MockProvider implements LlmProvider {
  readonly id = 'mock' as const
  readonly model = 'mock'

  async complete(request: LlmRequest): Promise<LlmResponse> {
    const reading = renderMockReading(parseEnvelope(request))
    const text = JSON.stringify(reading)
    const inputText = request.messages.map((message) => message.content).join('\n')
    return {
      text,
      estimatedTokens: true,
      usage: {
        inputTokens: estimateTokens(inputText),
        outputTokens: estimateTokens(text),
        thoughtsTokens: 0,
      },
    }
  }
}

export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 2))
}

interface Envelope {
  theme: ThemeId | 'compatibility'
  preview: boolean
  charts: Chart[]
  factLine: string
}

function parseEnvelope(request: LlmRequest): Envelope {
  const source = request.messages.map((message) => message.content).join('\n')
  const theme = tag(source, 'theme')
  const preview = tag(source, 'preview') === 'true'
  const fact = tag(source, 'fact-line')
  const chartJson = tag(source, 'chart-json')
  if (!theme || !fact || !chartJson) throw new Error('mock provider: prompt envelope is missing')
  return {
    theme: theme as Envelope['theme'],
    preview,
    factLine: fact,
    charts: JSON.parse(chartJson) as Chart[],
  }
}

function tag(source: string, name: string): string | null {
  const match = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(source)
  return match ? match[1].trim() : null
}

export function renderMockReading(input: Envelope): Reading {
  const primary = input.charts[0]
  const minor = readingIsMinor(input.charts)
  const lucky = LUCKY[primary.pillars.day.stem.element] ?? LUCKY.토
  const names = input.charts.map((chart) => chart.nickname).join(', ')
  const title = displayTitle(input.theme, minor)
  const intro = input.preview
    ? `${names}님, 대추야자 없이 모래만 살짝 훑어 볼게요.`
    : paidIntro(names)
  const outro = input.preview
    ? '나머지는 대추야자 한 알을 주면 이어서 볼게요.'
    : '내일 밤에도 같은 자리에서 귀를 열어 둘게요.'
  const needsMonths = !input.preview && input.theme !== 'compatibility' && THEMES[input.theme].months
  const sections = input.preview
    ? [
        {
          id: 'preview',
          title: '짧은 미리보기',
          body: `${names}님의 ${title}은 일주 ${primary.pillars.day.hanja}를 중심으로 봅니다. 시주는 ${primary.pillars.hour ? primary.pillars.hour.hanja : '아직 비어 있습니다'}.`,
        },
      ]
    : [
        {
          id: 'core',
          title: '원국',
          body: coreBody(input),
        },
        {
          id: 'flow',
          title: input.theme === 'compatibility' ? '두 사람' : '흐름',
          body: flowBody(input),
        },
      ]
  return {
    intro,
    summary: `${names}님의 ${title}을 계산된 사주만 보고 짧게 정리했어요.`,
    sections,
    scores: scoresFor(input, minor),
    lucky: {
      ...lucky,
      number: (STEM_INDEX[primary.pillars.day.stem.ko] ?? 0) + 1,
    },
    months: needsMonths ? monthsFor(primary) : undefined,
    outro,
    factLine: input.factLine,
  }
}

function paidIntro(names: string): string {
  const openings = [
    `${names}님, 모래가 식어서 별이 더 선명해요.`,
    `${names}님, 등불을 조금 낮출게요. 귀가 먼저 반응해요.`,
    `${names}님, 야자 한 알이 손바닥에 남아요. 오늘 밤은 바람이 낮아요.`,
  ]
  const index = [...names].reduce((sum, char) => sum + char.charCodeAt(0), 0) % openings.length
  return openings[index] ?? openings[0]
}

function displayTitle(theme: Envelope['theme'], minor: boolean): string {
  if (!minor) return theme === 'compatibility' ? '궁합' : THEMES[theme].title
  if (theme === 'love-2027') return '2027년의 마음'
  if (theme === 'christmas-love') return '이브의 따뜻한 공기'
  if (theme === 'money-work-2027') return '2027년의 공부와 용돈'
  if (theme === 'compatibility') return '궁합'
  return THEMES[theme].title
}

function coreBody(input: Envelope): string {
  return input.charts
    .map((chart) => {
      const hour = chart.pillars.hour ? `시주는 ${chart.pillars.hour.hanja}` : '시주는 비워 두었어요'
      return `${chart.nickname}님의 연주는 ${chart.pillars.year.hanja}, 월주는 ${chart.pillars.month.hanja}, 일주는 ${chart.pillars.day.hanja}예요. ${hour}. 오행은 목 ${chart.elements.목}, 화 ${chart.elements.화}, 토 ${chart.elements.토}, 금 ${chart.elements.금}, 수 ${chart.elements.수}예요.`
    })
    .join(' ')
}

function flowBody(input: Envelope): string {
  const primary = input.charts[0]
  const active = primary.daeun.activeIn2027.pillar
  const daeun = active ? `${active.hanja} 대운(만 ${primary.daeun.activeIn2027.age}세)` : '대운 전'
  if (input.theme === 'compatibility') {
    const other = input.charts[1]
    return `${primary.nickname}의 일간은 ${primary.pillars.day.stem.ko}이고, ${other.nickname}의 일간은 ${other.pillars.day.stem.ko}예요. 2027 세운은 ${primary.fortune2027.pillarHanja}예요.`
  }
  return `${primary.nickname}님의 2027년은 세운 ${primary.fortune2027.pillarHanja}와 ${daeun}이 같이 지나가요. 표면 오행은 목 ${primary.elements.목}, 화 ${primary.elements.화}, 토 ${primary.elements.토}, 금 ${primary.elements.금}, 수 ${primary.elements.수}예요.`
}

function scoresFor(input: Envelope, minor: boolean): Reading['scores'] {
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

function monthsFor(chart: Chart): NonNullable<Reading['months']> {
  return chart.fortune2027.calendarMonths.map((entry) => {
    return {
      month: entry.month,
      keyword: MONTH_KEYWORDS[entry.month - 1] ?? '흐름',
      body: '서두르지 말고 하루를 한 가지로 정리해요.',
      score: 40 + ((entry.month * 5) % 40),
    }
  })
}
