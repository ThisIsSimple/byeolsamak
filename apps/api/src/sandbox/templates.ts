import type { ThemeId } from '../reading/themes.js'

/**
 * 샌드박스 문장 묶음. 중립적인 예시 문장이고, 모델이 쓴 풀이가 아니다.
 * 칸마다 여러 문장을 두고 시드로 하나를 고른다. 문장을 고치면 SANDBOX_TEMPLATE_VERSION을 올린다.
 *
 * 쓸 때 지키는 것(프로덕션의 검사를 그대로 통과해야 한다):
 * - 해요체. '~니다'로 끝내지 않는다. 겁주는 말과 단정을 쓰지 않는다.
 * - 간지와 오행 숫자는 차트 값(아래 Facts)만 끼워 넣는다. 문장에 직접 적지 않는다.
 * - 미성년 묶음(MINOR_POOLS)과 모든 주제가 같이 쓰는 묶음에는 연애·투자·계약 낱말을 넣지 않는다.
 * - 한자·숫자 바로 뒤에 받침에 따라 달라지는 조사(을/를, 예요/이에요)를 붙이지 않는다.
 */
export interface PersonFacts {
  /** 손님 라벨. 응답을 내보낼 때 닉네임으로 바뀐다. */
  name: string
  /** "연주 乙亥 · 월주 己卯 · 일주 乙巳 · 시주 癸未" 또는 시주 없는 꼴. */
  pillars: string
  hourKnown: boolean
  day: string
  /** 일간 한글(을) */
  dayStem: string
  /** 일간 오행(목) */
  dayElement: string
  /** "오행 목 3 화 1 토 2 금 0 수 2" */
  elements: string
  strongest: string
  weakest: string
}

export interface Facts {
  /** 한 사람이면 '손님', 궁합이면 '첫째 손님과 둘째 손님'. */
  who: string
  title: string
  first: PersonFacts
  second?: PersonFacts
  /** 2027 세운 한자(丁未) */
  seun: string
  /** 첫째 차트의 일간에서 본 세운 십신(천간, 지지) */
  seunStem: string
  seunBranch: string
  /** "丙子 대운(만 30세부터)" 또는 "첫 대운 전" */
  daeun: string
  daeunLabel: string
}

export type Template = (facts: Facts) => string
export type PersonTemplate = (person: PersonFacts) => string

export const SANDBOX_MARKER = '[샌드박스 예시] '

export const INTRO_FULL: Template[] = [
  (f) => `${f.who}의 ${f.title} 예시 풀이예요. 실제 만세력 계산 결과 위에 미리 정해 둔 문장을 얹었어요.`,
  (f) => `${f.title} 예시 풀이를 열어요. ${f.who}의 기둥과 오행 숫자는 실제 계산값이에요.`,
  (f) => `${f.who}에게 보여 주는 ${f.title} 예시예요. 간지와 오행 숫자는 계산된 값 그대로이고, 문장은 틀에서 골랐어요.`,
  (f) => `연동 확인용 ${f.title} 예시 풀이예요. ${f.who}의 사주 계산은 프로덕션과 같은 엔진을 썼어요.`,
]

export const INTRO_PREVIEW: Template[] = [
  (f) => `${f.who}의 ${f.title} 미리보기 예시예요. 앞부분만 짧게 보여 줘요.`,
  (f) => `${f.title} 미리보기 예시를 열어요. ${f.who}의 일주와 오행만 짧게 짚어요.`,
  (f) => `연동 확인용 ${f.title} 미리보기예요. ${f.who}의 계산값 위에 짧은 예시 문장을 얹었어요.`,
]

export const SUMMARY: Template[] = [
  (f) => `${f.who}의 ${f.title} 예시예요. ${f.first.name}의 일주 ${f.first.day}, 2027 세운 ${f.seun} 기준으로 문장을 골랐어요.`,
  (f) => `${f.title} 예시 요약이에요. ${f.first.name}의 ${f.first.elements} 분포와 2027 세운 ${f.seun} 흐름을 같이 봤어요.`,
  (f) => `계산된 사주만 보고 고른 ${f.title} 예시 문장이에요. ${f.first.name}의 일간은 ${f.first.dayStem}, 오행으로는 ${f.first.dayElement} 쪽이에요.`,
  (f) => `${f.who}의 ${f.title} 모양을 확인하는 예시예요. ${f.first.name}의 일주 ${f.first.day} 중심으로 짧게 정리했어요.`,
]

export const CORE: PersonTemplate[] = [
  (p) =>
    `${p.name}의 원국은 ${p.pillars} 순서로 놓여요.${p.hourKnown ? '' : ' 시주는 태어난 시간을 몰라 비워 두었어요.'} 표면 글자로 세면 ${p.elements} 분포예요. 가장 많은 쪽은 ${p.strongest}, 가장 적은 쪽은 ${p.weakest} 기운이에요.`,
  (p) =>
    `${p.name}의 네 기둥을 차례로 적으면 ${p.pillars} 차례예요.${p.hourKnown ? '' : ' 태어난 시간이 없어 시주 자리는 비어 있어요.'} 일간은 ${p.dayStem}, 오행으로는 ${p.dayElement} 쪽이에요. 글자 수로 본 ${p.elements} 분포도 같이 참고해요.`,
  (p) =>
    `${p.name}의 사주는 ${p.pillars} 구성이에요.${p.hourKnown ? '' : ' 시간을 모르면 시주 없이 여섯 글자로만 봐요.'} ${p.elements} 가운데 ${p.strongest} 기운이 가장 두텁고 ${p.weakest} 기운이 가장 얇아요.`,
]

export const PREVIEW_BODY: Template[] = [
  (f) =>
    `${f.first.name}의 ${f.title} 예시는 일주 ${f.first.day} 중심으로 봐요. 표면 글자로 세면 ${f.first.elements} 분포예요. 2027 세운 ${f.seun} 흐름은 전체 풀이에서 이어져요.`,
  (f) =>
    `${f.first.name}의 일간은 ${f.first.dayStem}, 오행으로는 ${f.first.dayElement} 쪽이에요. ${f.first.elements} 가운데 ${f.first.weakest} 기운이 가장 얇아요. 나머지 내용은 전체 풀이 예시에 있어요.`,
  (f) =>
    `${f.first.name}의 원국은 ${f.first.pillars} 순서예요. 미리보기에서는 여기까지만 보여 주고, 2027 세운 ${f.seun} 이야기는 전체 풀이 예시에 담겨요.`,
]

export interface ThemePool {
  focusTitle: string
  focus: Template[]
  advice: Template[]
}

const YEAR_ADVICE: Template[] = [
  () => '한 달에 한 가지씩만 정해서 해 보면 흐름을 읽기 쉬워요. 달별 칸의 점수는 예시 값이니 순서만 참고해요.',
  () => '바쁜 달과 한가한 달을 미리 나눠 두면 좋아요. 무리한 달 다음에는 쉬는 날을 하루 넣어 봐요.',
  () => '계획은 크게 세 덩어리로 나누고, 분기마다 한 번씩 돌아보면 충분해요. 달별 칸은 그때 다시 펴 봐요.',
]

export const THEME_POOLS: Record<ThemeId | 'compatibility', ThemePool> = {
  'new-year-2027': {
    focusTitle: '2027년 흐름',
    focus: [
      (f) => `2027년은 세운 ${f.seun} 흐름이에요. ${f.first.name}의 일간에서 보면 천간은 ${f.seunStem}, 지지는 ${f.seunBranch} 자리예요. 여기에 ${f.daeun} 구간이 겹쳐요.`,
      (f) => `한 해의 바탕은 세운 ${f.seun} 흐름이고, ${f.first.name}에게는 ${f.seunStem} 기운이 먼저 보여요. 대운은 ${f.daeunLabel} 방향이고 2027년은 ${f.daeun} 구간이에요.`,
      (f) => `${f.first.name}의 2027년은 ${f.daeun} 위로 세운 ${f.seun} 흐름이 지나가요. 일간 기준으로 ${f.seunStem}, ${f.seunBranch} 기운이 차례로 드러나는 해예요.`,
    ],
    advice: YEAR_ADVICE,
  },
  'santa-gift': {
    focusTitle: '산타의 명단',
    focus: [
      (f) => `올해의 기운은 세운 ${f.seun} 흐름이에요. ${f.first.name}의 일간에서 보면 ${f.seunStem} 기운이 마음을 쓰는 쪽으로 먼저 닿아요. 산타의 명단에는 어김없이 이름이 올라 있어요.`,
      (f) => `${f.first.name}의 일주 ${f.first.day} 성향에 올해의 세운 ${f.seun} 흐름이 얹혀요. ${f.first.strongest} 기운이 두터워 곁의 사람을 챙기는 모습으로 드러나기 쉬운 해예요.`,
      (f) => `선물 꾸러미에는 ${f.first.weakest} 기운을 보태 주는 작은 습관이 들어 있어요. ${f.first.name}에게는 ${f.seunBranch} 기운처럼 차분히 이어지는 것이 어울려요.`,
    ],
    advice: [
      () => '올해 고마웠던 사람에게 짧은 인사를 하나 건네 보세요. 길지 않아도 충분히 닿아요.',
      () => '연말에 하루는 아무것도 안 하는 날로 비워 두면 좋아요. 새해 소원은 그날 한 줄만 적어 봐요.',
      () => '올해 스스로 잘한 일을 세 가지만 적어 봐요. 산타의 명단에도 그대로 올라가요.',
    ],
  },
  natal: {
    focusTitle: '타고난 결',
    focus: [
      (f) => `${f.first.name}의 일간은 ${f.first.dayStem}, 오행으로는 ${f.first.dayElement} 쪽이에요. ${f.first.strongest} 기운이 두터워 그쪽 성향이 먼저 드러나고, ${f.first.weakest} 기운은 의식해서 채우면 좋아요. 대운은 ${f.daeunLabel} 방향으로 흘러요.`,
      (f) => `타고난 바탕은 일주 ${f.first.day} 자리에서 읽어요. ${f.first.name}은 ${f.first.strongest} 기운을 쓰는 일에 익숙하고, ${f.first.weakest} 기운이 필요한 일은 천천히 익히는 편이에요. 2027년은 세운 ${f.seun} 흐름으로 한 줄만 덧붙여요.`,
      (f) => `${f.first.name}의 원국에서 가장 눈에 띄는 것은 ${f.first.strongest} 기운이에요. 일간 ${f.first.dayStem} 쪽 성향과 어울려 꾸준함으로 나타나기 쉬워요. 대운은 ${f.daeunLabel}이고 지금은 ${f.daeun} 구간이에요.`,
    ],
    advice: [
      (f) => `${f.first.weakest} 기운을 보태는 작은 습관 하나를 정해 보면 좋아요. 행운 칸의 색과 방향이 그 기준을 따라요.`,
      () => '잘하는 것을 더 쓰는 날과 서툰 것을 연습하는 날을 나눠 보면 좋아요. 한 번에 다 바꾸려 하지 않아도 돼요.',
      (f) => `${f.first.strongest} 기운이 넘칠 때는 속도를 반만 줄여 봐요. 그만큼 주변을 볼 여유가 생겨요.`,
    ],
  },
  'money-work-2027': {
    focusTitle: '돈과 일',
    focus: [
      (f) => `2027년의 돈과 일은 세운 ${f.seun} 흐름에서 읽어요. ${f.first.name}의 일간에서 보면 ${f.seunStem}, ${f.seunBranch} 기운이 차례로 들어와요. ${f.daeun} 구간이라 하던 일을 다듬는 쪽이 어울려요.`,
      (f) => `${f.first.name}에게 2027년은 ${f.seunStem} 기운이 일하는 방식에 먼저 닿는 해예요. 세운 ${f.seun} 흐름과 ${f.daeun} 구간이 겹치니, 들어오는 것과 나가는 것을 따로 적어 두면 좋아요.`,
      (f) => `일은 ${f.first.strongest} 기운을 쓰는 쪽에서 속도가 나요. 돈은 세운 ${f.seun} 흐름의 ${f.seunBranch} 기운을 보며 천천히 모으는 편이 맞아요.`,
    ],
    advice: [
      () => '큰 결정은 한 달에 하나만 잡고, 나머지는 기록부터 해 봐요. 달별 칸은 그 순서를 정할 때 참고해요.',
      () => '지출을 세 갈래로만 나눠 적어도 흐름이 보여요. 일정은 분기마다 한 번 고쳐 쓰면 충분해요.',
      () => '새로 벌이는 일보다 하던 일의 마무리를 먼저 챙겨 봐요. 여유가 생긴 달에 다음 일을 꺼내면 돼요.',
    ],
  },
  'love-2027': {
    focusTitle: '마음의 흐름',
    focus: [
      (f) => `2027년 연애운은 세운 ${f.seun} 흐름에서 읽어요. ${f.first.name}의 일간에서 보면 ${f.seunStem}, ${f.seunBranch} 기운이 들어오는 해예요. ${f.daeun} 구간이라 서두르기보다 대화가 먼저예요.`,
      (f) => `${f.first.name}의 연애는 일주 ${f.first.day} 자리의 성향을 따라가요. 2027년에는 세운 ${f.seun} 흐름의 ${f.seunStem} 기운이 더해져 표현이 조금 더 쉬워져요.`,
      (f) => `마음이 움직이는 속도는 ${f.first.strongest} 기운을 닮아 있어요. 세운 ${f.seun} 흐름에서는 ${f.seunBranch} 기운이 관계의 온도를 맞춰 줘요.`,
    ],
    advice: [
      () => '하고 싶은 말을 한 문장으로 줄여서 먼저 건네 봐요. 달별 칸은 약속을 잡을 때 참고해요.',
      () => '상대의 속도를 한 번 물어보고 맞춰 가면 좋아요. 답을 재촉하지 않아도 돼요.',
      () => '혼자 정리하는 시간과 같이 보내는 시간을 번갈아 두면 편해요.',
    ],
  },
  'christmas-love': {
    focusTitle: '이브 예보',
    focus: [
      (f) => `12월 24일과 25일의 공기는 대체로 맑은 쪽이에요. ${f.first.name}의 일주 ${f.first.day} 성향에 세운 ${f.seun} 흐름의 ${f.seunStem} 기운이 얹혀요. 저녁에는 바람이 조금 불 수 있어요.`,
      (f) => `이브의 연애 예보는 구름 조금이에요. ${f.first.name}의 일간 ${f.first.dayStem} 쪽 기운과 세운 ${f.seun} 흐름이 만나 따뜻한 말 한마디가 잘 전해져요.`,
      (f) => `크리스마스 이틀은 눈 소식처럼 조용히 지나가요. ${f.first.name}에게는 ${f.seunBranch} 기운이 차분함을 보태고, ${f.first.strongest} 기운이 분위기를 이끌어요.`,
    ],
    advice: [
      () => '약속은 하나만 잡고 시간을 넉넉히 두면 좋아요. 준비한 말은 짧을수록 잘 닿아요.',
      () => '따뜻한 음료 한 잔을 먼저 건네 봐요. 길게 계획하지 않아도 충분해요.',
      () => '24일은 가볍게, 25일은 천천히 보내는 쪽이 어울려요.',
    ],
  },
  compatibility: {
    focusTitle: '두 사람',
    focus: [
      (f) => `${f.first.name}의 일간은 ${f.first.dayStem}, 오행으로는 ${f.first.dayElement} 쪽이에요. ${f.second?.name}의 일간은 ${f.second?.dayStem}, 오행으로는 ${f.second?.dayElement} 쪽이에요. 두 차트는 섞지 않고 나란히 놓고 봐요. 2027 세운은 ${f.seun} 흐름이에요.`,
      (f) => `${f.first.name}은 ${f.first.strongest} 기운이 두텁고 ${f.second?.name}은 ${f.second?.strongest} 기운이 두터워요. 서로 얇은 쪽은 ${f.first.weakest}, ${f.second?.weakest} 기운이라 그 부분을 나눠 맡으면 편해요.`,
      (f) => `일주로 보면 ${f.first.name}은 ${f.first.day}, ${f.second?.name}은 ${f.second?.day} 자리예요. 속도가 다른 날에는 한쪽이 먼저 묻고 다른 쪽이 답하는 순서를 정해 두면 좋아요.`,
    ],
    advice: [
      () => '부딪힘 점수는 예시 값이에요. 의견이 갈릴 때는 하루 묵혀 두고 다시 이야기해 봐요.',
      () => '서로 잘하는 일을 하나씩 맡고, 서툰 일은 같이 해 보면 좋아요.',
      () => '고마운 일을 그날 안에 말로 전하면 사이가 한결 부드러워져요.',
    ],
  },
}

/** 2027 세는나이 15세 미만. 연애·돈 주제를 친구·가족·공부·용돈으로 바꾼 묶음. */
export const MINOR_POOLS: Partial<Record<ThemeId, ThemePool>> = {
  'love-2027': {
    focusTitle: '친구와 가족',
    focus: [
      (f) => `2027년의 마음은 세운 ${f.seun} 흐름에서 읽어요. ${f.first.name}의 일간에서 보면 ${f.seunStem} 기운이 들어와 친구에게 먼저 말을 걸기 쉬운 해예요.`,
      (f) => `${f.first.name}은 ${f.first.strongest} 기운이 두터워 친구들 사이에서 그 성향이 먼저 보여요. 가족과는 ${f.seunBranch} 기운처럼 차분한 시간이 어울려요.`,
      (f) => `친구와 가족을 대하는 마음은 일주 ${f.first.day} 자리의 성향을 따라가요. 2027년에는 세운 ${f.seun} 흐름이 더해져 표현이 조금 더 쉬워져요.`,
    ],
    advice: [
      () => '고마운 친구에게 짧은 쪽지를 써 봐요. 가족과는 일주일에 한 번 같이 밥을 먹으면 좋아요.',
      () => '친구와 생각이 다를 때는 먼저 들어 보고 내 이야기를 해요.',
      () => '새 친구를 사귀고 싶은 달에는 먼저 인사부터 건네 봐요.',
    ],
  },
  'christmas-love': {
    focusTitle: '이브 예보',
    focus: [
      (f) => `12월 24일과 25일의 공기는 대체로 맑은 쪽이에요. ${f.first.name}의 일주 ${f.first.day} 성향에 세운 ${f.seun} 흐름이 얹혀 가족과 보내는 저녁이 따뜻해요.`,
      (f) => `이브 예보는 구름 조금이에요. ${f.first.name}에게는 ${f.seunStem} 기운이 더해져 친구에게 건네는 인사가 잘 전해져요.`,
      (f) => `크리스마스 이틀은 눈 소식처럼 조용히 지나가요. ${f.first.name}의 ${f.first.strongest} 기운이 가족 사이의 분위기를 밝게 해 줘요.`,
    ],
    advice: [
      () => '가족에게 줄 작은 카드를 미리 써 두면 좋아요.',
      () => '친구와 따뜻한 간식을 나눠 먹어 봐요. 길게 준비하지 않아도 충분해요.',
      () => '24일은 친구와, 25일은 가족과 보내는 쪽이 어울려요.',
    ],
  },
  'money-work-2027': {
    focusTitle: '공부와 용돈',
    focus: [
      (f) => `2027년의 공부와 용돈은 세운 ${f.seun} 흐름에서 읽어요. ${f.first.name}의 일간에서 보면 ${f.seunStem} 기운이 들어와 새로 배우는 것이 재미있는 해예요.`,
      (f) => `공부는 ${f.first.strongest} 기운을 쓰는 과목에서 속도가 나요. 용돈은 ${f.seunBranch} 기운처럼 조금씩 모으는 편이 맞아요.`,
      (f) => `${f.first.name}의 공부 습관은 일주 ${f.first.day} 자리의 성향을 닮아요. 2027년에는 세운 ${f.seun} 흐름이 더해져 꾸준함이 힘이 돼요.`,
    ],
    advice: [
      () => '용돈은 쓰기 전에 한 줄씩 적어 봐요. 공부는 하루에 한 가지만 끝내도 충분해요.',
      () => '어려운 과목은 20분만 먼저 해 보고 쉬어요. 달별 칸은 계획을 세울 때 참고해요.',
      () => '모으고 싶은 것을 하나 정하고 매주 조금씩 넣어 봐요.',
    ],
  },
}

export const SCORE_NOTES: Template[] = [
  () => '차트의 오행 숫자로 만든 예시 점수예요.',
  () => '연동 확인용 값이에요. 같은 입력이면 늘 같은 점수가 나와요.',
  (f) => `${f.first.name}의 표면 오행 분포에서 계산한 예시 값이에요.`,
  () => '실제 풀이의 점수가 아니라 자리만 채운 숫자예요.',
]

export const MONTH_KEYWORDS: string[] = [
  '숨 고르기', '시작', '정리', '기록', '쉼', '준비', '대화', '집중',
  '산책', '마무리', '배움', '나눔', '점검', '여유', '약속', '다짐',
]

export const MONTH_BODIES: string[] = [
  '서두르지 말고 하루를 한 가지로 정리해요.',
  '미뤄 둔 일을 하나만 골라 끝내 봐요.',
  '가까운 사람에게 안부를 먼저 물어봐요.',
  '일정에 빈칸을 하루 남겨 두면 좋아요.',
  '새로 시작한 일은 작게 나눠서 해 봐요.',
  '잠드는 시간을 일정하게 맞춰 봐요.',
  '할 일을 세 가지로 줄이고 순서를 정해요.',
  '지난달에 적어 둔 것을 한 번 읽어 봐요.',
  '몸을 가볍게 움직이는 시간을 넣어 봐요.',
  '부탁할 일은 미리 말해 두면 편해요.',
  '익숙한 일부터 차례로 마무리해요.',
  '고마운 마음을 그날 안에 전해 봐요.',
  '책상과 가방을 한 번 비워 봐요.',
  '계획을 절반으로 줄이고 천천히 가요.',
]

export const OUTRO_FULL: Template[] = [
  () => '여기까지가 샌드박스 예시 풀이예요. 같은 입력으로 다시 부르면 같은 글이 나와요.',
  (f) => `${f.who}의 예시 풀이는 여기까지예요. 실제 풀이 문장은 프로덕션에서만 만들어요.`,
  () => '이 글은 연동 확인용 예시예요. 기둥과 오행 숫자만 실제 계산값이에요.',
]

export const OUTRO_PREVIEW: Template[] = [
  () => '미리보기 예시는 여기까지예요. preview를 빼고 부르면 전체 예시가 나와요.',
  (f) => `${f.who}의 미리보기 예시예요. 같은 입력이면 늘 같은 글이 나와요.`,
  () => '짧은 예시는 여기까지예요. 전체 풀이 예시에는 구간과 점수가 더 들어 있어요.',
]

// 사락(persona: sarak)의 샌드박스 문장 틀은 여기 없다. reading/sarak-sample.ts에 있고 mock 제공자와 같이 쓴다.

/** 절입 경계 차트에 붙는 안내. 프로덕션 검사(checkUncertain)가 절 이름을 요구한다. */
export function boundaryCaveat(term: string): string {
  return ` ${term} 전후로 연주나 월주가 달라질 수 있어요.`
}
