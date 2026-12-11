import { TODAY_FORTUNE } from '@byeolsamak/contracts'
import { sampleToday, type TodayContext } from '../reading/today-fortune.js'
import { calculatePair, type Chart } from '@byeolsamak/saju-engine'
import { readingIsMinor } from '../reading/age.js'
import { DAILY_THEME } from '../reading/daily.js'
import type { DailyPromptContext } from '../reading/daily-prompts.js'
import { draftDaily } from '../reading/daily-sample.js'
import { pairRelationText, pickPairOthers, weakestElement } from '../reading/facts.js'
import type { PromptContext } from '../reading/prompts.js'
import { displayTitle, luckyFor, sampleSections, scoresFor } from '../reading/sample.js'
import { draftSarakReading } from '../reading/sarak-sample.js'
import type { AreaBlock, MonthsPart, OpeningPart, Reading } from '../reading/schema.js'
import { areasOf, areasOfPart, hasMonths, isAreasPart, type AreasPartId } from '../reading/themes.js'
import { TODAY_SCORE_THEME, draftTodayScore } from '../today-score/today-score.js'
import type { TodayScorePromptContext } from '../today-score/today-score-prompts.js'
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
    const context = request.context as PromptContext | DailyPromptContext | TodayContext | TodayScorePromptContext | undefined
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

function mockOutput(context: PromptContext | DailyPromptContext | TodayContext | TodayScorePromptContext | undefined): unknown {
  // 오늘의 운세 점수는 점수 띠로 고른 문장 틀이다(샌드박스와 같은 틀, 칸마다 첫 문장).
  if (context?.theme === TODAY_SCORE_THEME) return draftTodayScore(context.facts, () => 0)
  // 일일 풀이는 line·body만 낸다. 스테이징 샌드박스와 같은 문장 틀이고 칸마다 첫 문장을 고른다.
  if (context?.theme === TODAY_FORTUNE.id) return sampleToday(context)
  if (context?.theme === DAILY_THEME) return draftDaily({ chart: context.chart, today: context.today }, context.persona, () => 0)
  if (!context || !Array.isArray(context.charts)) throw new Error('mock provider: request.context가 없습니다.')
  return renderMockPart(context)
}

export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 2))
}

type Envelope = PromptContext

/** 조각에 맞는 JSON. whole이면 풀이 한 건, 긴 본편이면 그 조각의 모양이다(schema.ts의 partSchema). */
export function renderMockPart(input: Envelope): unknown {
  if (input.part === 'opening') return openingPart(input)
  if (isAreasPart(input.part)) return areasPart(input, input.part)
  if (input.part === 'months') return monthsPart(input)
  const reading = renderMockReading(input)
  return { ...reading, sections: sampleSections(input.theme, input.preview, reading.sections) }
}

const FILLERS = [
  '예시 풀이라 이 칸의 문장은 고정되어 있어요.',
  '실제 풀이에서는 계산된 값이 서로 어떻게 기대는지를 길게 읽어 드려요.',
  '오늘은 모래 위에 적힌 값만 차례로 옮겨 두었어요.',
  '천천히 읽고 마음에 남는 한 줄만 챙겨도 충분해요.',
]

/** 긴 본편의 칸은 길이의 아래쪽을 본다. 스텁 문장을 그 길이까지 잇는다. */
function pad(text: string, min: number): string {
  let out = text
  for (let i = 0; out.length < min; i++) out += ` ${FILLERS[i % FILLERS.length]}`
  return out
}

/** 근거 한 줄. 용어와 간지는 이 줄에만, 한글로 적는다. */
function basisOf(chart: Chart): string {
  return `일간 ${chart.pillars.day.stem.ko} · 세운 ${chart.fortune2027.pillarKo}`
}

/**
 * 궁합의 근거 줄. calculatePair()에서 실제로 계산된 관계 하나를 '○·○ 관계' 꼴로 인용한다(checkPairClaims).
 * 관계가 없으면 일간 줄만, 일주가 갈려 일간도 보지 않았으면 한 사람의 근거 줄로 돌아간다.
 */
function pairBasisOf(charts: Chart[]): string {
  const pair = calculatePair(charts[0], charts[1])
  const relation = pair.dayStem?.relation ?? pair.dayBranch?.[0] ?? pair.yearBranch?.[0] ?? pickPairOthers(pair.others)[0]
  const day = pair.dayStem ? `일간 ${pair.dayStem.ko[0]}·${pair.dayStem.ko[1]}` : basisOf(charts[0])
  return relation ? `${day} · ${pairRelationText(relation)}` : day
}

/** 절입 경계 차트의 안내. 본문이라 기둥 이름을 적지 않는다. 절의 이름은 적는다(checkUncertain). */
function caveatOf(chart: Chart): string {
  return chart.boundary && chart.uncertain.length > 0 ? ` 태어난 때가 ${chart.boundary.term} 무렵이라 사주의 기둥 하나가 달라질 수 있어요.` : ''
}

/** 긴 본편의 근거 줄. 궁합은 계산된 두 사람 사이의 관계를 인용한다. */
function longBasisOf(input: Envelope): string {
  return input.theme === 'compatibility' ? pairBasisOf(input.charts) : basisOf(input.charts[0])
}

function openingPart(input: Envelope): OpeningPart {
  const primary = input.charts[0]
  const names = input.charts.map((chart) => chart.nickname).join(', ')
  const weakest = weakestElement(primary)
  const title = displayTitle(input.theme, readingIsMinor(input.charts))
  // 궁합은 두 사람 모두의 절입 경계 안내가 있어야 한다(checkUncertain). 한 사람이면 예전과 같다.
  const caveat = input.charts.map(caveatOf).join('')
  return {
    intro: paidIntro(names, `${primary.pillars.day.ko}${primary.pillars.month.ko}`),
    keywords: ['숨 고르기', '등불', '다음 걸음'],
    summary: pad(`${names}의 ${title}을 계산된 사주만 보고 정리했어요.${caveat} ${flowBody(input)}`, 260),
    natal: { basis: longBasisOf(input), body: pad(coreBody(input), 230) },
    lucky: {
      ...luckyFor(primary),
      note: `타고난 글자에서 가장 적은 ${ELEMENT_WORD[weakest]}의 기운을 보태는 쪽이에요. 가까이 두고 자주 보면 마음이 가라앉아요.`,
    },
    outro: '내일 밤에도 같은 자리에서 귀를 열어 둘게요.',
    factLine: input.factLine,
  }
}

function areasPart(input: Envelope, part: AreasPartId): Record<string, AreaBlock> {
  const primary = input.charts[0]
  const minor = readingIsMinor(input.charts)
  const every = areasOf(input.theme, minor)
  const areas = areasOfPart(input.theme, minor, part)
  const base = 42 + primary.elements.화 * 6 + primary.elements.목 * 3
  return Object.fromEntries(
    areas.map((area) => [
      area.id,
      {
        basis: longBasisOf(input),
        body: pad(`${area.title} 칸은 위에 적은 근거 한 줄을 보고 읽어요.`, 230),
        score: Math.max(0, Math.min(100, base + every.indexOf(area) * 7 - 6)),
        note: `${area.title} 칸의 점수는 타고난 글자의 개수로 정한 예시예요.`,
      },
    ]),
  )
}

function monthsPart(input: Envelope): MonthsPart {
  const primary = input.charts[0]
  const months = monthsFor(primary).map((month) => ({
    ...month,
    body: pad(`${month.month}월은 ${month.body}`, 90),
  }))
  const ranked = [...months].sort((a, b) => b.score - a.score || a.month - b.month)
  const high = ranked.slice(0, 3).map((month) => `${month.month}월`).join(', ')
  const low = ranked.slice(-2).map((month) => `${month.month}월`).join(', ')
  return {
    months,
    timing: {
      basis: `세운 ${primary.fortune2027.pillarKo}`,
      body: pad(`별이 가장 많은 달은 ${high}이에요. 별이 적은 달은 ${low}이에요. 적은 달에는 일을 벌이기보다 하던 것을 갈무리해요.`, 170),
    },
  }
}

export function renderMockReading(input: Envelope): Reading {
  // 사락은 여울이 스텁과 문장 규칙이 달라 전용 문장 틀을 쓴다(스테이징 샌드박스와 같은 틀). 칸마다 첫 문장을 고른다.
  if (input.persona === 'sarak') return draftSarakReading(input, () => 0)
  const primary = input.charts[0]
  const minor = readingIsMinor(input.charts)
  const names = input.charts.map((chart) => chart.nickname).join(', ')
  const title = displayTitle(input.theme, minor)
  const intro = input.preview ? `${names}, 대추야자 없이 모래만 살짝 훑어 볼게요.` : paidIntro(names, `${primary.pillars.day.ko}${primary.pillars.month.ko}`)
  const caveat = input.charts.map(caveatOf).join('')
  const outro = input.preview
    ? '나머지는 대추야자 한 알을 주면 이어서 볼게요.'
    : '내일 밤에도 같은 자리에서 귀를 열어 둘게요.'
  const needsMonths = !input.preview && hasMonths(input.theme)
  const sections = input.preview
    ? [
        {
          id: 'preview',
          title: '짧은 미리보기',
          basis: input.theme === 'compatibility' ? pairBasisOf(input.charts) : basisOf(primary),
          body: `${names}의 ${title}은 태어난 날의 글자를 중심으로 봐요. 태어난 시간의 글자는 ${primary.pillars.hour ? '같이 읽었어요' : '아직 비어 있어요'}.`,
        },
      ]
    : [
        {
          id: 'core',
          title: '타고난 글자',
          basis: basisOf(primary),
          body: coreBody(input),
        },
        {
          id: 'flow',
          title: input.theme === 'compatibility' ? '두 사람' : '흐름',
          basis: input.theme === 'compatibility' ? pairBasisOf(input.charts) : `세운 ${primary.fortune2027.pillarKo}`,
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
      const hour = chart.pillars.hour ? '태어난 시간의 글자도 같이 읽었어요' : '태어난 시간의 글자는 비워 두었어요'
      return `${chart.nickname}의 타고난 글자를 계산된 대로 펼쳐 두었어요. ${hour}. ${elementsOf(chart)}`
    })
    .join(' ')
}

function flowBody(input: Envelope): string {
  const primary = input.charts[0]
  const daeun = primary.daeun.activeIn2027.pillar ? '십 년마다 바뀌는 큰 흐름' : '아직 시작하지 않은 큰 흐름'
  if (input.theme === 'compatibility') {
    const other = input.charts[1]
    return `${primary.nickname}은 ${ELEMENT_WORD[primary.pillars.day.stem.element]}의 사람이고, ${other.nickname}은 ${ELEMENT_WORD[other.pillars.day.stem.element]}의 사람이에요. 두 사람의 글자는 따로 읽고 나란히 두었어요.`
  }
  return `${primary.nickname}의 2027년은 그해의 글자와 ${daeun}이 같이 지나가요. ${elementsOf(primary)}`
}

/** 본문에는 오행을 우리말로 적는다(나무, 불, 흙, 쇠, 물). */
const ELEMENT_WORD = { 목: '나무', 화: '불', 토: '흙', 금: '쇠', 수: '물' } as const

function elementsOf(chart: Chart): string {
  const e = chart.elements
  return `타고난 글자에는 나무가 ${e.목}, 불이 ${e.화}, 흙이 ${e.토}, 쇠가 ${e.금}, 물이 ${e.수}만큼 있어요.`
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
