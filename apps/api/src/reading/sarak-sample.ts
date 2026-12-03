import type { Chart } from '@byeolsamak/saju-engine'
import { readingIsMinor } from './age.js'
import { guestFactLine, wantsMonths, weakestElement } from './facts.js'
import { luckyFor, scoresFor, type SampleInput } from './sample.js'
import type { Reading } from './schema.js'

/**
 * 모델 없이 만드는 사락 풀이(스테이징 샌드박스, mock 제공자). 문장 틀에서 고른 예시이고 모델이 쓴 풀이가 아니다.
 * docs/personas/sarak.md의 규칙을 따른다. 프로덕션과 같은 검사(persona-checks.ts의 checkSarak)를 통과해야 한다.
 *
 * 쓸 때 지키는 것:
 * - 해요체, 마침표와 쉼표만. 읽는 사람을 부르지 않는다(이름, 손님, ~님 없음). 두 사람은 '두 사람, 한쪽, 다른 한쪽'.
 * - 다섯 기운은 나무, 불, 흙, 쇠, 물. 한자, 간지, 십신 같은 용어, 날짜와 해, 점수 이야기를 문장에 넣지 않는다.
 * - 모래의 비유는 풀이 하나에 한 번까지라 intro에만 둔다. '[샌드박스 예시]' 같은 표시를 문장에 넣지 않는다(sample·environment 칸이 맡는다).
 * - 기운은 차트에 이미 있는 값만 쓴다: 일간의 오행(타고난 기운), 표면 글자에서 가장 많은 것과 적은 것.
 */
export type ElementKey = '목' | '화' | '토' | '금' | '수'
export type ElementWord = '나무' | '불' | '흙' | '쇠' | '물'

/** 화면: 다섯 기운의 우리말. 차트와 응답의 키는 목·화·토·금·수 그대로다. */
export const ELEMENT_WORD: Record<ElementKey, ElementWord> = { 목: '나무', 화: '불', 토: '흙', 금: '쇠', 수: '물' }

/** 문서 4절의 표: 기운마다의 분위기. */
export const MOOD: Record<ElementWord, readonly [string, string, string]> = {
  나무: ['자라는', '새로 시작하는', '뻗는'],
  불: ['따뜻한', '밝히는', '드러나는'],
  흙: ['머무는', '다지는', '손에 익은'],
  쇠: ['맑은', '또렷한', '덜어 내는'],
  물: ['차분한', '흐르는', '스미는'],
}

/** 문서 4절·5절의 '어울리는 것'. 앞의 것은 좋은 한 줄의 둘째 마디 그대로다. */
export const SUITS: Record<ElementWord, readonly [string, string]> = {
  나무: ['새로 꺼낸 것 하나가 잘 어울려요', '가벼운 것, 풀빛에 마음이 가요'],
  불: ['오래 곁에 둔 것을 꺼내 보면 좋아요', '따뜻한 색에 마음이 가요'],
  흙: ['오래 입어 손에 익은 것이 편안해요', '도톰한 질감이 잘 어울려요'],
  쇠: ['반짝이는 것 하나가 잘 어울려요', '단정한 선이 잘 어울려요'],
  물: ['힘을 뺀 차림이 잘 어울려요', '부드러운 옷감이 잘 어울려요'],
}

const MONTH_KEYWORDS = ['숨 고르기', '시작', '정리', '쉼', '준비', '집중', '산책', '마무리', '배움', '나눔', '여유', '다짐']

const MONTH_BODIES = [
  '서두르지 않고 하루를 한 가지로 정리하면 좋아요.',
  '미뤄 둔 것 하나를 꺼내 보면 좋아요.',
  '가까운 자리부터 천천히 둘러보면 좋아요.',
  '빈칸을 하루 남겨 두면 편안해요.',
  '새로 꺼낸 것은 작게 나눠 보면 좋아요.',
  '손에 익은 것부터 차례로 마무리하면 좋아요.',
  '몸을 가볍게 움직이는 시간이 잘 어울려요.',
  '덜어 낼수록 또렷해져요.',
  '조용한 자리에 마음이 가요.',
  '힘을 빼고 천천히 가면 좋아요.',
]

interface Person {
  /** 타고난 기운(일간의 오행) */
  born: ElementWord
  /** 표면 글자에서 가장 많은 기운 */
  thick: ElementWord
  /** 표면 글자에서 가장 적은 기운 */
  thin: ElementWord
}

function personOf(chart: Chart): Person {
  const order: ElementKey[] = ['목', '화', '토', '금', '수']
  let thick = order[0]
  for (const element of order) if (chart.elements[element] > chart.elements[thick]) thick = element
  return {
    born: ELEMENT_WORD[chart.pillars.day.stem.element as ElementKey],
    thick: ELEMENT_WORD[thick],
    thin: ELEMENT_WORD[weakestElement(chart)],
  }
}

type One = (a: Person) => string
type Two = (a: Person, b: Person) => string

const bornAndThick: One = (a) =>
  a.born === a.thick ? `타고난 ${a.born}의 기운이 두텁게 놓여 있어요.` : `타고난 ${a.born}의 기운에 ${a.thick}의 기운이 두텁게 놓여 있어요.`

const SOLO = {
  introFull: [
    (a) => `타고난 ${a.born}의 기운을 천천히 읽어요.`,
    (a) => `별 모래를 천천히 읽어요, 타고난 기운은 ${a.born} 쪽이에요.`,
    (a) => `네 기둥을 차례로 읽어요, ${a.born}의 기운이 먼저 보여요.`,
  ] satisfies One[],
  introPreview: [
    (a) => `타고난 ${a.born}의 기운을 짧게 읽어요.`,
    (a) => `${a.born}의 기운이 먼저 보여요, 짧게만 읽어요.`,
  ] satisfies One[],
  summary: [
    (a) => `${bornAndThick(a)} ${MOOD[a.thick][0]} 쪽이 먼저 드러나요.`,
    (a) => `${a.thick}의 기운이 두텁고 ${a.thin}의 기운이 옅어요. ${MOOD[a.thick][1]} 쪽에 마음이 가요.`,
  ] satisfies One[],
  core: [
    (a) => `네 기둥에는 ${a.thick}의 기운이 가장 두텁고, ${a.thin}의 기운이 가장 옅어요. ${MOOD[a.thick][2]} 쪽으로 기울어 있어요.`,
    (a) => `네 기둥을 나란히 놓으면 ${a.thick}의 기운이 먼저 보여요. ${a.thin}의 기운은 옅게 깔려 있어요.`,
  ] satisfies One[],
  flow: [
    (a) => `타고난 ${a.born}의 기운은 ${MOOD[a.born][0]} 쪽에 가까워요. ${SUITS[a.born][0]}.`,
    (a) => `${a.born}의 기운은 ${MOOD[a.born][1]} 모습으로 드러나요. ${SUITS[a.born][1]}.`,
  ] satisfies One[],
  advice: [
    (a) => `${a.thin}의 기운이 옅은 편이라, ${MOOD[a.thin][0]} 것을 곁에 두면 좋아요. ${SUITS[a.thin][0]}.`,
    (a) => `옅은 ${a.thin}의 기운을 보태면 좋아요. ${SUITS[a.thin][1]}.`,
  ] satisfies One[],
  preview: [
    (a) => `${bornAndThick(a)} ${SUITS[a.thick][0]}.`,
    (a) => `${a.born}의 기운은 ${MOOD[a.born][0]} 쪽에 가까워요. ${SUITS[a.born][1]}.`,
  ] satisfies One[],
  outroFull: [
    (a) => `서두르지 않아도 좋아요, ${SUITS[a.born][0]}.`,
    (a) => `${MOOD[a.born][2]} 쪽으로 천천히 가면 좋아요.`,
  ] satisfies One[],
  outroPreview: [
    () => '짧게 읽은 기운은 여기까지예요.',
    (a) => `${a.born}의 기운을 짧게 읽었어요.`,
  ] satisfies One[],
}

/**
 * 두 사람(궁합). 문서는 한 사람의 일일 풀이만 다루고 두 사람을 가리키는 법을 적지 않았다.
 * 호칭도 2인칭도 아닌 '두 사람, 한쪽, 다른 한쪽'을 임시로 쓴다. 운영자 확인이 필요하다.
 */
const PAIR = {
  introFull: [
    () => '두 사람의 네 기둥을 천천히 읽어요.',
    () => '두 사람의 별 모래를 나란히 놓고 읽어요.',
  ] satisfies Two[],
  introPreview: [
    () => '두 사람의 기운을 짧게 읽어요.',
    (a, b) => `${a.born}의 기운과 ${b.born}의 기운이 먼저 보여요, 짧게만 읽어요.`,
  ] satisfies Two[],
  summary: [
    (a, b) => `두 사람의 기운을 섞지 않고 나란히 읽어요. 한쪽은 ${a.born}, 다른 한쪽은 ${b.born}의 기운을 타고났어요.`,
    (a, b) => `한쪽은 ${a.thick}의 기운이 두텁고, 다른 한쪽은 ${b.thick}의 기운이 두터워요. 서로 다른 속도가 나란히 놓여요.`,
  ] satisfies Two[],
  core: [
    (a, b) => `두 사람의 네 기둥을 나란히 놓고 읽어요. 한쪽은 ${a.thick}의 기운이 두텁고, 다른 한쪽은 ${b.thick}의 기운이 두터워요.`,
    (a, b) => `한쪽의 네 기둥에는 ${a.thick}의 기운이, 다른 한쪽에는 ${b.thick}의 기운이 먼저 보여요. 두 기운은 섞지 않고 따로 읽어요.`,
  ] satisfies Two[],
  flow: [
    (a, b) => `한쪽의 타고난 기운은 ${a.born} 쪽이고, 다른 한쪽은 ${b.born} 쪽이에요. ${MOOD[a.born][0]} 기운과 ${MOOD[b.born][0]} 기운이 나란히 놓여요.`,
    (a, b) => `${MOOD[a.born][1]} 기운과 ${MOOD[b.born][1]} 기운이 만나요. 한쪽이 먼저 건네고, 다른 한쪽이 천천히 받으면 좋아요.`,
  ] satisfies Two[],
  advice: [
    (a, b) => `옅은 기운은 한쪽이 ${a.thin}, 다른 한쪽이 ${b.thin} 쪽이에요. ${SUITS[a.thin][0]}.`,
    (a) => `두 사람이 같이 있는 자리에는 ${MOOD[a.thin][0]} 것이 잘 어울려요. ${SUITS[a.thin][1]}.`,
  ] satisfies Two[],
  preview: [
    (a, b) => `한쪽은 ${a.born}, 다른 한쪽은 ${b.born}의 기운을 타고났어요. ${SUITS[a.born][1]}.`,
    (a, b) => `한쪽은 ${a.thick}의 기운이 두텁고, 다른 한쪽은 ${b.thick}의 기운이 두터워요. ${SUITS[a.thick][0]}.`,
  ] satisfies Two[],
  outroFull: [
    () => '서두르지 않아도 좋아요, 두 사람의 속도가 다른 것이 잘 어울려요.',
    (a, b) => `${MOOD[a.born][2]} 쪽과 ${MOOD[b.born][2]} 쪽이 나란히 가면 좋아요.`,
  ] satisfies Two[],
  outroPreview: [
    () => '짧게 읽은 두 사람의 기운은 여기까지예요.',
    () => '두 사람의 기운을 짧게 읽었어요.',
  ] satisfies Two[],
}

/** 절입 경계 차트의 안내. 공통 검사(checkUncertain)가 절 이름을 요구한다. 연주·월주라는 말 대신 네 기둥이라고 한다. */
const boundaryNote = (term: string) => ` ${term} 무렵이라 네 기둥 가운데 하나가 달라질 수 있어요.`

/**
 * 손님 라벨 상태의 사락 풀이 초안. 순수 함수다. `number(slot)`은 칸마다 0 이상의 정수를 주는 함수이고,
 * 같은 입력과 같은 number면 늘 같은 글이 나온다(샌드박스는 시드, mock은 고정값을 넣는다).
 */
export function draftSarakReading(input: SampleInput, number: (slot: string) => number): Reading {
  const { theme, preview, charts } = input
  const people = charts.map(personOf)
  const [a, b] = people
  const choose = <T>(pool: readonly T[], slot: string): T => pool[number(slot) % pool.length]
  const say = (key: keyof typeof SOLO): string => (b ? choose(PAIR[key], key)(a, b) : choose(SOLO[key], key)(a))
  const caveat = charts
    .filter((chart) => chart.boundary && chart.uncertain.length > 0)
    .map((chart) => boundaryNote(chart.boundary?.term ?? ''))
    .join('')

  return {
    intro: say(preview ? 'introPreview' : 'introFull'),
    summary: `${say('summary')}${caveat}`,
    sections: preview
      ? [{ id: 'preview', title: '첫머리', body: say('preview') }]
      : [
          { id: 'core', title: '네 기둥', body: say('core') },
          { id: 'flow', title: '다섯 기운', body: say('flow') },
          { id: 'advice', title: '어울리는 것', body: say('advice') },
        ],
    // 점수와 행운 칸은 응답 모양이 요구하는 값이다. 사락은 그 값을 문장으로 말하지 않으므로 note를 붙이지 않는다.
    scores: scoresFor(input, readingIsMinor(charts)),
    lucky: luckyFor(charts[0]),
    months: wantsMonths({ theme, preview })
      ? charts[0].fortune2027.calendarMonths.map((entry) => ({
          month: entry.month,
          keyword: choose(MONTH_KEYWORDS, `month-keyword:${entry.month}`),
          body: choose(MONTH_BODIES, `month-body:${entry.month}`),
          score: 40 + (number(`month-score:${entry.month}`) % 51),
        }))
      : undefined,
    outro: say(preview ? 'outroPreview' : 'outroFull'),
    factLine: guestFactLine(charts),
  }
}
