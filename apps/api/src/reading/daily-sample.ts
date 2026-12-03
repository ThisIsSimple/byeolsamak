import type { DailyDraft, DailyFacts } from './daily.js'
import type { PersonaId } from './personas.js'
import { ELEMENT_WORD, MOOD, SUITS, type ElementKey, type ElementWord } from './sarak-sample.js'

/**
 * 모델 없이 만드는 일일 풀이(스테이징 샌드박스, mock 제공자). 문장 틀에서 고른 예시이고 모델이 쓴 풀이가 아니다.
 * 프로덕션과 같은 검사(daily.ts의 validateDaily)를 통과해야 한다: line 60자, body 200자, 금지 표현, 사락은 checkSarakText.
 *
 * 쓸 때 지키는 것:
 * - 기운은 계산된 값만 쓴다: 타고난 기운(일간의 오행)과 그날의 기운(today.element).
 * - '[샌드박스 예시]' 같은 표시를 문장에 넣지 않는다. 예시라는 표시는 응답의 sample·environment 칸이 맡는다.
 * - 읽는 사람을 부르지 않는다. 날짜, 값, 대운, 성별을 말하지 않는다.
 * - 여울이 문장은 한자·오행 글자 바로 뒤에 받침에 따라 달라지는 조사를 붙이지 않는다.
 * - 사락 문장은 docs/personas/sarak.md를 따른다. 모래의 비유는 한 번까지라 여기서는 쓰지 않는다.
 */
const SARAK_PICTURE: Record<ElementWord, string> = {
  나무: '마른 가지에 새순이 돋듯, 작은 것부터 천천히 움직여요.',
  불: '볕이 드는 자리처럼, 천천히 데워져요.',
  흙: '잘 다져진 길처럼, 익숙한 것이 편안하게 받쳐 줘요.',
  쇠: '가지를 다듬듯, 덜어 낼수록 모양이 또렷해져요.',
  물: '고인 물이 맑아지듯, 서두르지 않은 것이 오래 남아요.',
}

function sarakDaily(born: ElementWord, day: ElementWord, number: (slot: string) => number): DailyDraft {
  // line과 body가 '어울리는 것'을 하나씩 나눠 갖는다. 같은 말을 되풀이하지 않는다.
  const variant = number('line') % 2
  const line =
    variant === 0 ? `${day}의 기운이 드는 날이에요. ${SUITS[day][0]}.` : `${MOOD[day][0]} 기운이 드는 날이에요. ${SUITS[day][1]}.`
  const meet = born === day ? `타고난 ${born}의 기운에 같은 기운이 겹치는 날이에요.` : `타고난 ${born}의 기운에 ${day}의 기운이 닿는 날이에요.`
  return { line, body: `${meet} ${SARAK_PICTURE[day]} ${SUITS[day][1 - variant]}.` }
}

const YEOUL_TIP: Record<ElementKey, readonly [string, string]> = {
  목: ['새로운 일을 작게 시작해 보기 좋아요.', '미뤄 둔 계획을 한 줄 적어 보면 좋아요.'],
  화: ['마음을 밝게 꺼내 보이기 좋아요.', '고마운 사람에게 먼저 말을 건네 보면 좋아요.'],
  토: ['하던 일을 차분히 다지기 좋아요.', '자리를 정돈하고 천천히 가면 좋아요.'],
  금: ['미뤄 둔 것을 정리하기 좋아요.', '할 일을 하나로 줄이면 또렷해져요.'],
  수: ['서두르지 않고 쉬어 가기 좋아요.', '생각을 조용히 흘려보내기 좋아요.'],
}

const YEOUL_BODY: Record<ElementKey, string> = {
  목: '큰 결심보다 작은 시작 하나가 잘 어울려요. 몸을 가볍게 움직이면 하루가 부드럽게 풀려요.',
  화: '속에 둔 말을 한마디 꺼내 보기 좋아요. 밝은 자리에서 사람들과 나누면 힘이 나요.',
  토: '새 일을 벌이기보다 하던 일을 마무리하기 좋아요. 익숙한 자리에서 천천히 가면 편안해요.',
  금: '필요한 것과 아닌 것을 가려 보기 좋아요. 하나를 덜어 내면 남은 것이 또렷해져요.',
  수: '서두르지 않고 한 박자 쉬어 가기 좋아요. 조용한 시간을 조금 두면 생각이 맑아져요.',
}

function yeoulDaily(born: ElementKey, facts: DailyFacts, number: (slot: string) => number): DailyDraft {
  const day = facts.today.element
  const hanja = facts.today.pillar.hanja
  const variant = number('line') % 2
  const line =
    variant === 0
      ? `일진 ${hanja}, ${day} 기운이 실리는 날이에요. ${YEOUL_TIP[day][0]}`
      : `이날의 일진 ${hanja}, ${day} 기운이 먼저 보여요. ${YEOUL_TIP[day][1]}`
  const meet = born === day ? `타고난 일간과 이날의 일진이 같은 ${day} 기운이에요.` : `타고난 일간은 ${born} 기운이고, 이날의 일진은 ${day} 기운이에요.`
  return { line, body: `${meet} ${YEOUL_BODY[day]}` }
}

/**
 * 일일 풀이 초안. 순수 함수다. `number(slot)`은 칸마다 0 이상의 정수를 주는 함수이고,
 * 같은 입력과 같은 number면 늘 같은 글이 나온다(샌드박스는 시드, mock은 고정값을 넣는다).
 */
export function draftDaily(facts: DailyFacts, persona: PersonaId, number: (slot: string) => number): DailyDraft {
  const born = facts.chart.pillars.day.stem.element as ElementKey
  if (persona === 'sarak') return sarakDaily(ELEMENT_WORD[born], ELEMENT_WORD[facts.today.element], number)
  return yeoulDaily(born, facts, number)
}
