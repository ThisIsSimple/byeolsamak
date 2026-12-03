import type { Chart } from '@byeolsamak/saju-engine'
import { readingIsMinor } from '../reading/age.js'
import { DAILY_THEME } from '../reading/daily.js'
import type { DailyPromptContext } from '../reading/daily-prompts.js'
import { draftDaily } from '../reading/daily-sample.js'
import type { PromptContext } from '../reading/prompts.js'
import { displayTitle, luckyFor, scoresFor } from '../reading/sample.js'
import { draftSarakReading } from '../reading/sarak-sample.js'
import type { Reading } from '../reading/schema.js'
import { THEMES } from '../reading/themes.js'
import type { LlmProvider, LlmRequest, LlmResponse } from './types.js'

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
    const context = request.context as PromptContext | DailyPromptContext | undefined
    const text = JSON.stringify(mockOutput(context))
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

function mockOutput(context: PromptContext | DailyPromptContext | undefined): unknown {
  // 일일 풀이는 line·body만 낸다. 스테이징 샌드박스와 같은 문장 틀이고 칸마다 첫 문장을 고른다.
  if (context?.theme === DAILY_THEME) return draftDaily({ chart: context.chart, today: context.today }, context.persona, () => 0)
  if (!context || !Array.isArray(context.charts)) throw new Error('mock provider: request.context가 없습니다.')
  return renderMockReading(context)
}

export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 2))
}

type Envelope = PromptContext

export function renderMockReading(input: Envelope): Reading {
  // 사락은 여울이 스텁과 문장 규칙이 달라 전용 문장 틀을 쓴다(스테이징 샌드박스와 같은 틀). 칸마다 첫 문장을 고른다.
  if (input.persona === 'sarak') return draftSarakReading(input, () => 0)
  const primary = input.charts[0]
  const minor = readingIsMinor(input.charts)
  const names = input.charts.map((chart) => chart.nickname).join(', ')
  const title = displayTitle(input.theme, minor)
  const intro = input.preview ? `${names}, 대추야자 없이 모래만 살짝 훑어 볼게요.` : paidIntro(names, `${primary.pillars.day.ko}${primary.pillars.month.ko}`)
  const caveat = input.charts
    .filter((chart) => chart.boundary && chart.uncertain.length > 0)
    .map((chart) => ` ${chart.boundary?.term} 전후로 연주나 월주가 달라질 수 있어요.`)
    .join('')
  const outro = input.preview
    ? '나머지는 대추야자 한 알을 주면 이어서 볼게요.'
    : '내일 밤에도 같은 자리에서 귀를 열어 둘게요.'
  const needsMonths = !input.preview && input.theme !== 'compatibility' && THEMES[input.theme].months
  const sections = input.preview
    ? [
        {
          id: 'preview',
          title: '짧은 미리보기',
          body: `${names}의 ${title}은 일주 ${primary.pillars.day.hanja}를 중심으로 봐요. 시주는 ${primary.pillars.hour ? `${primary.pillars.hour.hanja}예요` : '아직 비어 있어요'}.`,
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
    summary: `${names}의 ${title}을 계산된 사주만 보고 짧게 정리했어요.${caveat}`,
    sections,
    scores: scoresFor(input, minor),
    lucky: luckyFor(primary),
    months: needsMonths ? monthsFor(primary) : undefined,
    outro,
    factLine: input.factLine,
  }
}

function paidIntro(names: string, seed: string): string {
  const openings = [
    `${names}, 모래가 식어서 별이 더 선명해요.`,
    `${names}, 등불을 조금 낮출게요. 귀가 먼저 반응해요.`,
    `${names}, 야자 한 알이 손바닥에 남아요. 오늘 밤은 바람이 낮아요.`,
  ]
  const index = [...seed].reduce((sum, char) => sum + char.charCodeAt(0), 0) % openings.length
  return openings[index] ?? openings[0]
}

function coreBody(input: Envelope): string {
  return input.charts
    .map((chart) => {
      const hour = chart.pillars.hour ? `시주는 ${chart.pillars.hour.hanja}` : '시주는 비워 두었어요'
      return `${chart.nickname}의 연주는 ${chart.pillars.year.hanja}, 월주는 ${chart.pillars.month.hanja}, 일주는 ${chart.pillars.day.hanja}예요. ${hour}. 오행은 목 ${chart.elements.목}, 화 ${chart.elements.화}, 토 ${chart.elements.토}, 금 ${chart.elements.금}, 수 ${chart.elements.수}예요.`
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
  return `${primary.nickname}의 2027년은 세운 ${primary.fortune2027.pillarHanja}와 ${daeun}이 같이 지나가요. 표면 오행은 목 ${primary.elements.목}, 화 ${primary.elements.화}, 토 ${primary.elements.토}, 금 ${primary.elements.금}, 수 ${primary.elements.수}예요.`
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
