import { BRANCH_ANIMAL, groupOf, type DailyChart, type TenGodGroup, type TodayScore } from '@byeolsamak/saju-engine'

/**
 * 오늘의 운세 점수의 행운 항목. 점수 함수(calculateTodayScore)가 고른 행운의 오행(luckyElement) 하나에서 모두 나온다.
 * 오행마다 색, 방향, 하도(河圖) 수, 음식, 물건, 코디 조각의 표가 있고, 그날의 일진과 일간으로 표 안의 하나를 고른다.
 * 같은 원국·같은 날이면 늘 같은 값이다. 모델은 이 값을 고르지 않는다(코디 한 줄의 문장만 쓴다).
 */
type Element = TodayScore['luckyElement']

interface ElementTable {
  colors: string[]
  direction: string
  /** 하도의 생수·성수. 수 1·6, 화 2·7, 목 3·8, 금 4·9, 토 5·10. */
  numbers: [number, number]
  foods: string[]
  items: string[]
  places: string[]
  tops: string[]
  bottoms: string[]
  accessories: string[]
}

export const LUCKY_TABLE: Record<Element, ElementTable> = {
  목: {
    colors: ['초록', '연두', '청록'],
    direction: '동쪽',
    numbers: [3, 8],
    foods: ['나물 비빔밥', '샐러드', '녹차', '쑥떡'],
    items: ['작은 화분', '나무 연필', '종이책', '나무 빗'],
    places: ['공원 산책길', '나무가 많은 카페', '서점'],
    tops: ['연두 셔츠', '초록 니트', '청록 맨투맨'],
    bottoms: ['카키 팬츠', '베이지 면바지', '올리브 스커트'],
    accessories: ['나무 비즈 팔찌', '초록 머리끈', '캔버스 에코백'],
  },
  화: {
    colors: ['빨강', '주홍', '자주'],
    direction: '남쪽',
    numbers: [2, 7],
    foods: ['토마토', '떡볶이', '홍차', '구운 고기'],
    items: ['향초', '빨간 펜', '손거울', '따뜻한 조명'],
    places: ['햇볕 드는 창가', '사람 많은 거리', '전시장'],
    tops: ['주홍 니트', '버건디 셔츠', '빨간 줄무늬 티'],
    bottoms: ['밝은 데님', '와인 스커트', '크림 슬랙스'],
    accessories: ['빨간 립밤', '금빛 귀걸이', '주홍 양말'],
  },
  토: {
    colors: ['노랑', '베이지', '황토'],
    direction: '집 가까운 곳',
    numbers: [5, 10],
    foods: ['고구마', '호박죽', '곡물빵', '된장국'],
    items: ['도자기 컵', '가죽 지갑', '작은 돌 장식', '쿠션'],
    places: ['단골 가게', '집 근처 동네', '도자기 공방'],
    tops: ['베이지 니트', '머스터드 셔츠', '카멜 카디건'],
    bottoms: ['브라운 팬츠', '황토 코듀로이', '아이보리 스커트'],
    accessories: ['가죽 시계', '노란 손수건', '스웨이드 신발'],
  },
  금: {
    colors: ['흰색', '은색', '연회색'],
    direction: '서쪽',
    numbers: [4, 9],
    foods: ['배', '두부', '무국', '흰 쌀밥'],
    items: ['은 반지', '금속 시계', '열쇠고리', '흰 노트'],
    places: ['정돈된 사무실', '조용한 도서관', '은행이나 관공서'],
    tops: ['흰 셔츠', '연회색 니트', '아이보리 블라우스'],
    bottoms: ['회색 슬랙스', '흰 데님', '차콜 스커트'],
    accessories: ['은 목걸이', '메탈 안경테', '흰 운동화'],
  },
  수: {
    colors: ['검정', '남색', '파랑'],
    direction: '북쪽',
    numbers: [1, 6],
    foods: ['미역국', '생선구이', '검은콩', '따뜻한 물'],
    items: ['물병', '유리컵', '만년필', '검은 수첩'],
    places: ['물가 산책길', '수영장', '조용한 밤 카페'],
    tops: ['남색 셔츠', '검정 니트', '파란 스트라이프 티'],
    bottoms: ['진청 데님', '검정 슬랙스', '네이비 스커트'],
    accessories: ['진주 귀걸이', '검정 가죽 벨트', '파란 우산'],
  },
}

/** 행운의 오행이 일간에게 무엇인지에 따라 오늘 도움이 되는 사람. */
const PERSON_OF_GROUP: Record<TenGodGroup, string> = {
  비겁: '마음이 맞는 친구',
  식상: '잘 웃고 말이 통하는 후배',
  재성: '계산이 밝고 꼼꼼한 사람',
  관성: '믿음직한 윗사람',
  인성: '조언을 아끼지 않는 선배나 선생님',
}
const MINOR_PERSON_OF_GROUP: Record<TenGodGroup, string> = {
  ...PERSON_OF_GROUP,
  재성: '꼼꼼한 짝꿍',
  관성: '믿음직한 선생님',
}

/** 육합의 짝. 행운의 띠는 원국 일지와 육합하는 지지의 띠다. */
const SIX_PARTNER: Record<string, string> = {
  子: '丑', 丑: '子', 寅: '亥', 亥: '寅', 卯: '戌', 戌: '卯', 辰: '酉', 酉: '辰', 巳: '申', 申: '巳', 午: '未', 未: '午',
}

const STEMS = '甲乙丙丁戊己庚辛壬癸'
const BRANCHES = '子丑寅卯辰巳午未申酉戌亥'

export interface TodayLucky {
  element: Element
  /** 왜 이 오행인지. 신강신약과 그 오행이 일간에게 무엇인지. */
  basis: string
  colors: string[]
  direction: string
  numbers: number[]
  foods: string[]
  items: string[]
  place: string
  zodiac: { branch: string; animal: string; basis: string }
  person: string
  outfit: { colors: string[]; top: string; bottom: string; accessory: string }
}

const pick = <T>(list: T[], seed: number, shift = 0): T => list[(seed + shift) % list.length]
const pickTwo = <T>(list: T[], seed: number): T[] => [pick(list, seed), pick(list, seed, 1)]

/** 행운 항목. fortune은 같은 chart로 calculateTodayScore()이 낸 값이어야 한다. */
export function luckyOf(fortune: TodayScore, chart: Pick<DailyChart, 'pillars'>, minor = false): TodayLucky {
  const element = fortune.luckyElement
  const table = LUCKY_TABLE[element]
  const dayStem = chart.pillars.day.stem.hanja
  const dayElement = chart.pillars.day.stem.element as Element
  const group = groupOf(dayElement, element)
  // 그날의 일진(60갑자 자리)과 일간으로 표 안의 순서를 정한다. 같은 날이라도 사람마다, 같은 사람이라도 날마다 다르다.
  const seed = STEMS.indexOf(fortune.pillar.hanja[0]) * 12 + BRANCHES.indexOf(fortune.pillar.hanja[1]) + STEMS.indexOf(dayStem) * 7
  const dayBranch = chart.pillars.day.branch.hanja
  const partner = SIX_PARTNER[dayBranch]
  return {
    element,
    basis: `${fortune.strength.label}인 원국을 돕는 ${group} 자리의 ${element} 기운`,
    colors: pickTwo(table.colors, seed),
    direction: table.direction,
    numbers: [...table.numbers],
    foods: pickTwo(table.foods, seed),
    items: pickTwo(table.items, seed),
    place: pick(table.places, seed),
    zodiac: { branch: partner, animal: BRANCH_ANIMAL[partner as keyof typeof BRANCH_ANIMAL], basis: `일지 ${dayBranch}의 육합 짝 ${partner}` },
    person: (minor ? MINOR_PERSON_OF_GROUP : PERSON_OF_GROUP)[group],
    outfit: {
      colors: pickTwo(table.colors, seed + 1),
      top: pick(table.tops, seed),
      bottom: pick(table.bottoms, seed, 2),
      accessory: pick(table.accessories, seed, 1),
    },
  }
}
