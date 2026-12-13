import type { PriceRates } from '../llm/pricing.js'
import { TODAY_FORTUNE } from '@byeolsamak/contracts'
import type { PairRelationship } from '@byeolsamak/contracts'
import type { Chart } from '@byeolsamak/saju-engine'
import { allAdultsIn2027, readingIsMinor } from './age.js'

export const THEME_IDS = [
  'new-year-2027',
  'christmas-love',
  'santa-gift',
  'natal',
  'money-work-2027',
  'love-2027',
] as const

export type ThemeId = (typeof THEME_IDS)[number]

/**
 * 긴 본편의 영역 칸. id는 응답의 section id이자 score key다. title은 서버가 붙인다(모델이 짓지 않는다).
 * title은 칸의 제목이면서 점수 게이지의 이름표다. 폭 390에서 두 줄에 들어가게 여섯 글자 안팎으로 짓는다.
 */
export interface Area {
  id: string
  title: string
  /** 프롬프트에 적는, 이 칸이 볼 것. */
  focus: string
}

export interface Theme {
  id: ThemeId
  title: string
  /** 1 대추야자 = 990원. Preview is free and is not a theme. */
  priceWon: 990
  months: boolean
  instruction: string
  /** 있으면 긴 본편이다. 본편을 조각(여는 부분, 영역, 열두 달)으로 나눠 동시에 받는다. 없으면 한 번에 받는 짧은 본편. */
  areas?: Area[]
  /** 2027 세는나이 15세 미만일 때의 영역 칸. */
  childAreas?: Area[]
  /** 긴 본편의 글자 수 어림. 화면이 "약 N자"라고 적는다. Gemini 실측의 최솟값보다 크게 적지 않는다.
   * 지금까지 실측(2026-12-03, 2026-12-04)의 최솟값: 신년운세 5,307, 연애운 5,214, 돈·일 5,303, 타고난 사주 3,636, 이브 연애 3,062. docs/reading-schema.md의 '긴 본편'.
   * 산타 선물 확인서는 Gemini 2건(2026-12-11, 3,464자와 3,445자)만 재 봤다. 구조가 같은 이브 연애(영역 넷, 달 표 없음)의 최솟값에 맞춰 3,000으로 둔 어림이다. 여러 건을 재면 그 최솟값으로 고친다.
   */
  approxChars?: number
  /** 긴 본편의 프롬프트에 끼우는 주제별 말. 없는 칸은 2027년 한 해 기준의 기본값(LONG_DEFAULT)을 쓴다. */
  long?: Partial<LongWording>
}

export interface LongWording {
  /** 열쇠말이 무엇의 열쇠말인지. */
  keywords: string
  /** 총평이 손님에게 말해 줄 것. */
  about: string
  /** 총평이 읽는 재료. 본문에는 용어로 옮기지 않는다. */
  summary: string
  /** '타고난 결' 칸이 읽는 재료. */
  natal: string
  /** 영역 칸의 가운데에 적는, 그때 생기기 쉬운 일. */
  happens: string
  /** 영역 칸의 끝에 적는 해 볼 일. */
  todo: string
  /** basis 한 줄의 보기. ○ 자리에 [사실]의 한글이 들어간다. */
  basis: string
  /** 총평과 영역 칸을 여는, 손님이 알아볼 모습의 주어. */
  scene: string
  /** 영역 칸의 둘째 단계(왜 그런지). */
  why: string
  /** 행운 note가 누구에게 어울리는지 말할 때의 사람. */
  luckyWho: string
}

/** 여는 조각의 첫 칸. 다섯 주제는 '타고난 결'이고, 궁합은 두 사람을 따로 적는 '두 사람의 결'이다. */
export interface OpeningSection {
  id: string
  title: string
  /** 프롬프트의 그 칸 줄에서 '... 칸.' 뒤에 오는 길이와 쓸 것. */
  shape: string
}

/** 긴 본편의 정의. 다섯 주제는 THEMES에서, 궁합은 PAIR_LONG에서 온다(longThemeOf). */
export interface LongTheme {
  months: boolean
  areas: Area[]
  childAreas?: Area[]
  approxChars: number
  long?: Partial<LongWording>
  opening?: OpeningSection
}

const LONG_DEFAULT: LongWording = {
  keywords: '한 해의 열쇠말',
  about: '손님이 어떤 사람이고 2027년이 손님에게 어떤 해인지',
  summary: '세운의 십신과 그 해의 대운이 원국의 무엇을 건드리는지',
  natal: '일간이 어떤 기운인지, 표면 오행이 어디로 치우쳤는지, 지금 대운이 어떤 십신인지',
  happens: '2027년에 생기기 쉬운 일',
  todo: '2027년에 해 볼 일',
  basis: '일간 ○○ · 세운 ○○ 식신 · 대운 ○○ 정재',
  scene: '손님이 알아볼 모습',
  why: '왜 그런 사람인지 쉬운 말로',
  luckyWho: '손님',
}

export function longWording(theme: ThemeId | 'compatibility'): LongWording {
  return { ...LONG_DEFAULT, ...longThemeOf(theme)?.long }
}

const LIVING: Area = {
  id: 'living',
  title: '몸과 생활',
  focus: '표면 오행의 치우침과 세운의 십신으로 본 쉬는 법과 하루의 리듬. 병이나 신체 부위는 말하지 않는다',
}

// 어린 손님(2027 세는나이 15세 미만)의 칸. 여러 주제가 같이 쓴다.
const POCKET: Area = { id: 'pocket', title: '용돈', focus: '재성(정재·편재)으로 본 용돈을 쓰고 모으는 버릇' }
const STUDY: Area = {
  id: 'study',
  title: '공부',
  focus: '인성(정인·편인)과 식상(식신·상관)으로 본 배우는 방식과 집중이 잘 되는 때',
}
const KIN: Area = { id: 'relations', title: '친구와 가족', focus: '비겁(비견·겁재)과 인성으로 본 친구, 가족과의 거리' }
const FORECAST_FOCUS = "'크리스마스' 줄의 세운·월운 십신으로 본 이틀의 공기. 맑음, 바람, 눈 같은 날씨 비유로 쓰고 24일과 25일을 갈라 쓰지 않는다"

export const THEMES: Record<ThemeId, Theme> = {
  'new-year-2027': {
    id: 'new-year-2027',
    title: '2027 신년운세',
    priceWon: 990,
    months: true,
    instruction:
      '2027년 한 해의 중심 풀이다. 근거는 일간에서 본 세운의 십신과 그 해의 대운이다. 달별 점수는 월운의 십신을 근거로 고르게가 아니라 차이가 나게 준다.',
    areas: [
      { id: 'money', title: '돈', focus: '재성(정재·편재)이 원국, 대운, 세운 어디에 있는지와 2027년에 돈이 들어오고 나가는 모양' },
      { id: 'work', title: '일', focus: '관성(정관·편관)과 식상(식신·상관)으로 본 맡은 자리와 일을 해내는 방식' },
      { id: 'relations', title: '관계', focus: '비겁(비견·겁재)과 인성(정인·편인)으로 본 가족, 친구, 가까운 사람과의 거리' },
      LIVING,
    ],
    approxChars: 5000,
    childAreas: [POCKET, STUDY, KIN, LIVING],
  },
  'christmas-love': {
    id: 'christmas-love',
    title: '이브 연애 일기예보',
    priceWon: 990,
    months: false,
    instruction:
      "크리스마스 연애운이다. [사실]의 '크리스마스' 줄에 적힌 이틀의 공기(맑음, 바람, 눈)를 일기예보처럼 비유로 쓴다. 근거는 일주·일간과 그 줄의 세운·월운 십신에 둔다. 이틀의 일진은 [사실]에 없다. 24일과 25일의 차이를 간지나 십신으로 설명하지 않는다. 곁에 사람이 있는지 없는지는 모르므로 한쪽으로 단정하지 않는다. 2027 세운은 크리스마스 뒤에 오는 해다. '새해로 가는 길' 칸에서만 말한다.",
    areas: [
      { id: 'forecast', title: '이틀의 예보', focus: FORECAST_FOCUS },
      { id: 'heart', title: '마음 날씨', focus: '일주와 일간, 표면 오행으로 본 연말에 마음이 움직이는 방식과 끌리는 사람의 결' },
      {
        id: 'approach',
        title: '다가가는 법',
        focus: "식상(식신·상관)과 '크리스마스' 줄의 십신으로 본 말을 건네고 마음을 전하는 방식. 곁에 사람이 있을 때와 혼자일 때에 해 볼 일을 한 가지씩 적는다",
      },
      { id: 'after', title: '새해로 가는 길', focus: '2027 세운의 십신과 그 해의 대운으로 본, 이 연말의 인연이 새해에 이어지는 모양' },
    ],
    childAreas: [
      { id: 'forecast', title: '이틀의 공기', focus: FORECAST_FOCUS },
      { id: 'friends', title: '친구와 함께', focus: '비겁(비견·겁재)과 식상(식신·상관)으로 본 친구와 어울리고 마음을 전하는 방식' },
      { id: 'family', title: '가족과 함께', focus: '인성(정인·편인)으로 본 가족에게 기대고 고마움을 전하는 방식' },
      { id: 'after', title: '새해로 가는 길', focus: '2027 세운의 십신으로 본, 이 연말의 마음이 새해에 이어지는 모양' },
    ],
    approxChars: 3000,
    long: {
      keywords: '이번 크리스마스의 열쇠말',
      about: '손님이 연말에 어떤 사람이 되고 이번 크리스마스가 어떤 공기인지',
      summary: "'크리스마스' 줄의 세운·월운 십신이 일간에게 어떤 공기인지",
      happens: '이번 연말에 생기기 쉬운 일',
      todo: '이번 크리스마스 무렵에 해 볼 일',
      basis: '일간 ○○ · 세운 ○○ 식신 · 월운 ○○ 정재',
    },
  },
  'santa-gift': {
    id: 'santa-gift',
    title: '산타 선물 확인서',
    priceWon: 990,
    months: false,
    instruction:
      "연말 풀이다. 산타 할아버지의 명단을 확인해 보는 틀로 쓴다. 본문에서 산타는 3인칭의 이야기 틀(명단, 선물 꾸러미)이다. 산타가 손님에게 직접 건네는 대사를 본문에 쓰지 않는다. 읽어 주는 캐릭터의 말은 여는 말과 맺는 말에만 둔다. 근거는 일간과 표면 오행, [사실]의 '크리스마스' 줄에 적힌 올해의 세운·월운 십신이다. 올해의 기운이 손님에게 어떤 마음씀을 불러내기 쉬웠는지를 쓴다. 손님이 올해 실제로 한 일은 모르므로 무엇을 했다고 단정하지 않고, 그런 마음씀이 드러나기 쉬운 해였다고 짐작하는 말투로 쓴다. 명단에 적혀 있다고 쓰는 것도 한 일이 아니라 마음의 결이다. 베풀었다, 도왔다처럼 한 일을 적어 두었다고 쓰지 않는다. 손님은 언제나 착한 사람의 명단에 오른다. 나쁜 사람, 선물을 못 받는다, 자격이 모자란다는 판정은 하지 않는다. 아쉬운 점은 산타가 웃으며 눈감아 줄 가벼운 버릇으로만 쓴다. 선물은 마음가짐과 작은 습관으로 풀고, 실제 물건, 돈, 당첨, 소원 성취를 약속하지 않는다. 이틀의 일진은 [사실]에 없다. 24일과 25일의 차이를 간지나 십신으로 설명하지 않는다. 2027 세운은 크리스마스 뒤에 오는 해다. '새해 소원' 칸에서만 말한다. 풀이는 여러 부분을 따로 써서 잇는다. 그래서 몫을 이렇게 나눈다. 일간의 이미지(나무나 풀 같은 비유)는 '타고난 결' 칸에서만 쓰고 다른 칸에서 되풀이하지 않는다. '타고난 결' 칸은 해 볼 일 없이 사람의 결만 쓴다. 해 볼 일은 칸마다 종류가 다르다: 총평은 오늘 가볍게 할 수 있는 일, 올해의 착한 일은 곁의 사람에게 하는 일, 눈감아 줄 일은 나를 돌보는 일, 산타의 선물은 그 선물이 되는 습관을 생활에 놓는 일, 새해 소원은 새해를 위해 먼저 정해 두는 일이다. 어느 둘도 같은 행동이나 같은 동사를 쓰지 않고, 적거나 기록하는 행동은 새해 소원 칸에서만 권한다.",
    areas: [
      {
        id: 'deeds',
        title: '올해의 착한 일',
        focus: "'크리스마스' 줄의 세운 십신과 일간으로 본, 올해 손님의 마음이 쏠리기 쉬웠던 쪽과 그것이 곁의 사람에게 닿는 모습. 실제로 한 일은 모르므로 단정하지 않는다",
      },
      {
        id: 'quirk',
        title: '눈감아 줄 일',
        focus: '표면 오행의 치우침과 올해의 십신이 지나칠 때 생기는 가벼운 버릇. 흠을 잡지 않고 웃으며 넘어갈 만큼만 쓴다. 이 칸의 점수는 높을수록 가볍게 눈감아 줄 일이다',
      },
      {
        id: 'gift',
        title: '산타의 선물',
        focus: '표면 오행에서 가장 적은 기운과 올해의 십신이 손님에게 보태 줄 것을 손님 몫의 선물로 풀어 쓴다. 선물은 마음가짐과 작은 습관이다. 실제 물건, 돈, 당첨은 약속하지 않는다',
      },
      {
        id: 'wish',
        title: '새해 소원',
        focus: '2027 세운의 십신과 그 해의 대운으로 본, 새해로 들고 갈 소원의 결과 연말에 먼저 떼어 둘 첫걸음. 소원이 이뤄진다고 단정하지 않는다',
      },
    ],
    approxChars: 3000,
    long: {
      keywords: '올해의 열쇠말',
      about: '손님이 올해 어떤 마음으로 지냈을 법한 사람이고 산타의 명단에서 어떤 선물을 받는지',
      summary: "'크리스마스' 줄의 세운·월운 십신이 일간에게 어떤 해였는지",
      natal: '일간이 어떤 기운인지, 표면 오행이 어디로 치우쳤는지',
      happens: '올해 생기기 쉬웠던 일',
      todo: '남은 연말에 해 볼 일',
      basis: '일간 ○○ · 세운 ○○ 식신 · 월운 ○○ 정재',
    },
  },
  natal: {
    id: 'natal',
    title: '타고난 사주',
    priceWon: 990,
    months: false,
    instruction:
      "원국 풀이다. 손님이 타고난 사람됨을 읽는다. 재료는 일간, 오행 개수, 십신 분포, 대운의 방향과 시작 나이다. 대운과 2027년은 '대운의 흐름' 칸에서 말하고 다른 칸에서는 꺼내지 않는다. 2027년은 그 칸에서 한 줄로 끝낸다.",
    areas: [
      { id: 'talent', title: '재능', focus: '식상(식신·상관)과 인성(정인·편인)으로 본 타고난 재주와 배우는 방식' },
      { id: 'work', title: '일과 자리', focus: '관성(정관·편관)으로 본 맞는 일의 모양과 조직 안에서의 자리' },
      { id: 'wealth', title: '돈의 결', focus: '재성(정재·편재)이 원국 어디에 있는지와 돈을 벌고 쓰는 버릇' },
      { id: 'relations', title: '사람 사이', focus: '비겁(비견·겁재)으로 본 가족, 친구, 가까운 사람과의 거리' },
      {
        id: 'daeun',
        title: '대운의 흐름',
        focus: '대운의 방향과 시작 나이, 지금 대운과 다음 대운의 십신이 원국에 보태는 것. 2027년은 여기서 한 줄로만 말한다',
      },
    ],
    childAreas: [
      { id: 'talent', title: '재능', focus: '식상(식신·상관)으로 본 타고난 재주와 그것을 키우는 법' },
      STUDY,
      POCKET,
      KIN,
      {
        id: 'daeun',
        title: '대운의 흐름',
        focus: '대운의 방향과 시작 나이, 첫 대운이나 지금 대운의 십신이 원국에 보태는 것. 2027년은 여기서 한 줄로만 말한다',
      },
    ],
    approxChars: 3500,
    long: {
      keywords: '타고난 결의 열쇠말',
      about: '손님이 어떤 사람인지',
      summary: '일간과 표면 오행, 원국의 십신이 어떤 사람을 그리는지',
      natal: '일간이 어떤 기운인지, 표면 오행이 어디로 치우쳤는지',
      happens: '살면서 되풀이되기 쉬운 일',
      todo: '평소에 해 볼 일',
      basis: '일간 ○○ · 월주 ○○ 정관 · 대운 ○○ 정재',
    },
  },
  'money-work-2027': {
    id: 'money-work-2027',
    title: '2027 돈·일',
    priceWon: 990,
    months: true,
    instruction:
      '2027년의 돈과 일이다. 근거는 원국의 재성·관성(십신에 있는 것만)과 세운의 십신, 그 해의 대운이다. 달별 점수는 월운의 십신을 근거로 차이가 나게 준다.',
    areas: [
      { id: 'income', title: '들어오는 돈', focus: '재성(정재·편재)이 원국, 대운, 세운 어디에 있는지와 2027년에 돈이 들어오는 길' },
      {
        id: 'keeping',
        title: '지키는 돈',
        focus: '비겁(비견·겁재)과 재성의 사이로 본 돈이 새는 자리와 지키는 버릇. 특정 종목, 상품, 금액은 말하지 않는다',
      },
      { id: 'role', title: '맡은 자리', focus: '관성(정관·편관)과 인성(정인·편인)으로 본 조직 안의 자리, 책임, 평가' },
      { id: 'craft', title: '일하는 방식', focus: '식상(식신·상관)으로 본 일을 해내는 방식과 2027년에 새로 벌이거나 배워 둘 것' },
    ],
    childAreas: [
      POCKET,
      STUDY,
      { id: 'talent', title: '잘하는 것', focus: '식상(식신·상관)으로 본 재주와 그것을 키우는 법' },
      { id: 'effort', title: '해내는 힘', focus: '관성(정관·편관)으로 본 정해진 일을 끝까지 해내는 힘과 규칙을 대하는 태도' },
    ],
    approxChars: 5000,
  },
  'love-2027': {
    id: 'love-2027',
    title: '2027 연애운',
    priceWon: 990,
    months: true,
    instruction:
      '2027년 연애운이다. 근거는 일간에서 본 세운의 십신과 그 해의 대운이다. 곁에 사람이 있는지 없는지는 모르므로 한쪽으로 단정하지 않는다. 달별 점수는 월운의 십신을 근거로 차이가 나게 준다.',
    areas: [
      { id: 'heart', title: '마음의 결', focus: '일간과 식상(식신·상관)으로 본 끌리는 사람의 결과 마음을 표현하는 방식' },
      {
        id: 'meeting',
        title: '새 인연',
        focus: '재성(정재·편재)과 관성(정관·편관)이 원국, 대운, 세운 어디에 있는지와 2027년에 인연이 들어오는 길',
      },
      {
        id: 'together',
        title: '가까운 사이',
        focus: '비겁(비견·겁재)과 인성(정인·편인)으로 본 가까운 사이에서의 거리, 부딪히는 자리와 푸는 법. 헤어진다, 결혼한다 같은 결말을 단정하지 않는다',
      },
      { id: 'self', title: '나 돌보기', focus: '표면 오행의 치우침으로 본 사랑할 때 지치는 자리와 나를 돌보는 법' },
    ],
    childAreas: [
      { id: 'friends', title: '친구', focus: '비겁(비견·겁재)으로 본 친구와 어울리는 방식과 2027년에 친구 사이에서 생기는 일' },
      { id: 'family', title: '가족', focus: '인성(정인·편인)으로 본 가족에게 기대고 돌봄을 받는 방식' },
      { id: 'heart', title: '마음 전하기', focus: '일간과 식상(식신·상관)으로 본 마음을 말로 전하는 방식' },
      LIVING,
    ],
    approxChars: 5000,
  },
}

/**
 * 궁합의 긴 본편. 궁합은 주제가 아니라(THEME_IDS, GET /themes에 없다) 따로 둔다. 달 표는 없다.
 * 칸은 [두 사람 사이](facts.ts의 pairFacts)를 재료로 읽는다. 제목은 게이지 이름표라 손님 라벨을 넣지 않는다
 * (라벨은 닉네임으로 바뀌어 이름표가 길어진다). 칸은 관계(PAIR_RELATIONSHIP_LINES)와 무관하게 같으므로 제목과 볼 것은 어느 쪽으로도 단정하지 않는다.
 * approxChars는 Gemini 실측의 최솟값(2026-12-11, 여덟 쌍, 4,184자)보다 크지 않게 둔다. docs/compatibility-pair.md.
 */
const PAIR_FRICTION = "[두 사람 사이]의 충·형·파·해·원진·천간충과 일간끼리의 극으로 본 부딪히기 쉬운 자리와 푸는 법. 그런 맞물림이 없으면 성향의 차이로 쓴다"
export const PAIR_LONG: LongTheme = {
  months: false,
  areas: [
    { id: 'talk', title: '말과 마음', focus: '[두 사람 사이]의 일간끼리(오행 사이와 서로에게 무슨 십성인지)와 두 사람 각자의 식상(식신·상관)으로 본, 말이 오가고 마음을 드러내는 방식이 어떻게 맞물리는지' },
    { id: 'fill', title: '서로 채움', focus: "[두 사람 사이]의 '채움'과 두 사람의 표면 오행으로 본, 서로 기대고 배우는 자리. 채움이 없으면 닮은 기운이 어떻게 힘이 되는지로 쓴다" },
    { id: 'friction', title: '부딪힐 때', focus: `${PAIR_FRICTION}. 헤어진다 같은 결말을 단정하지 않는다` },
    { id: 'daily', title: '함께하는 날', focus: '[두 사람 사이]의 일지끼리와 띠끼리로 본, 같이 지낼 때의 생활 리듬과 편안한 거리' },
    { id: 'year', title: '2027 둘의 해', focus: '두 사람 각자의 2027 세운 십신과 그 해의 대운으로 본, 2027년이 둘에게 어떤 때인지와 언제 발을 맞추면 좋은지' },
  ],
  childAreas: [
    { id: 'talk', title: '말과 마음', focus: '[두 사람 사이]의 일간끼리와 두 사람 각자의 식상(식신·상관)으로 본, 친구나 가족으로서 말을 나누고 마음을 전하는 방식' },
    { id: 'fill', title: '서로 채움', focus: "[두 사람 사이]의 '채움'과 두 사람의 표면 오행으로 본, 서로 돕고 배우는 자리. 채움이 없으면 닮은 기운이 어떻게 힘이 되는지로 쓴다" },
    { id: 'friction', title: '부딪힐 때', focus: `${PAIR_FRICTION}. 친구나 가족 사이의 일로 쓴다` },
    { id: 'daily', title: '함께하는 날', focus: '[두 사람 사이]의 일지끼리와 띠끼리로 본, 같이 놀고 지낼 때의 리듬과 편안한 거리' },
    { id: 'year', title: '2027 둘의 해', focus: '두 사람 각자의 2027 세운 십신으로 본, 2027년이 둘에게 어떤 때인지와 언제 같이 하면 좋은지' },
  ],
  approxChars: 4000,
  long: {
    keywords: '두 사람 사이의 열쇠말',
    about: '두 사람이 각각 어떤 사람이고 둘이 만나면 어떤 사이가 되는지',
    summary: '[두 사람 사이]의 일간끼리·일지끼리·채움이 두 사람 각자의 일간과 표면 오행 위에서 어떻게 맞물리는지',
    natal: '두 사람 각자의 일간, 표면 오행의 치우침, 십신 분포',
    happens: '둘 사이에 생기기 쉬운 일',
    todo: '둘이 함께 해 볼 일',
    basis: '일간 ○·○ · 일지 ○·○ 육합',
    scene: '두 사람이 함께 있을 때 알아볼 모습',
    why: '[두 사람 사이]나 각자의 [사실] 가운데 어느 값 때문인지 쉬운 말로',
    luckyWho: '첫째 손님',
  },
  opening: {
    id: 'people',
    title: '두 사람의 결',
    shape:
      '첫째 손님 3~4문장, 이어서 둘째 손님 3~4문장(합쳐 450자 이상)으로 사람마다 따로 쓴다. 두 사람을 섞거나 평균내지 않는다. 사람마다 남들이 보는 모습과 속마음, 힘이 나는 때와 지치는 때를 쓴다.',
  },
}

/**
 * 손님이 두 사람의 사이를 골랐을 때 궁합 지시문 뒤에 붙는 줄. 고르지 않았으면 아무것도 붙지 않는다.
 * 장면의 보기를 적지 않는다(모델이 그대로 옮겨 쓴다). 연인 줄에는 사락이 거절하는 낱말(결혼, 이별)을 적지 않는다.
 * 받지 않은 것(누가 부모인지, 누가 윗사람인지, 사귄 기간)은 지어내지 않게 한다.
 */
export const PAIR_RELATIONSHIP_LINES: Record<PairRelationship, string> = {
  lover:
    '두 사람은 연인 또는 부부 사이다. 모든 칸의 장면, 생기기 쉬운 일, 해 볼 일을 친구나 동료가 아니라 연인이라서 겪는 일로 쓴다. 칸마다 애정을 주고받는 방식, 서운함과 질투, 둘만의 시간과 거리 가운데 그 칸에 맞는 것을 담는다. [자리]의 장면도 연인과 함께 있는 순간으로 옮긴다. 함께한 기간, 같이 사는지, 지금 어느 단계인지는 받지 않았으니 단정하지 않는다.',
  friend:
    '두 사람은 친구 사이다. 모든 칸의 장면, 생기기 쉬운 일, 해 볼 일을 친구로 지낼 때의 일로 쓴다. 연애, 썸, 데이트, 결혼은 쓰지 않는다.',
  family:
    '두 사람은 가족 사이다. 모든 칸의 장면, 생기기 쉬운 일, 해 볼 일을 가족으로 지낼 때의 일로 쓴다. 누가 부모이고 자녀인지, 형제자매인지는 받지 않았으니 단정하지 않는다. 함께 사는지 따로 사는지는 받지 않았으니, 어느 쪽이어도 겪는 일과 할 수 있는 일만 쓴다. 연애, 썸, 데이트, 결혼은 쓰지 않는다.',
  coworker:
    '두 사람은 함께 일하는 사이다. 모든 칸의 장면, 생기기 쉬운 일, 해 볼 일을 같이 일할 때의 일로 쓴다. 누가 윗사람인지는 받지 않았으니 단정하지 않는다. 연애, 썸, 데이트, 결혼은 쓰지 않는다.',
}

/**
 * 프롬프트와 검사에 실제로 쓰는 관계. 받지 않는 관계는 고르지 않은 것처럼 읽는다.
 * 연인은 두 사람이 모두 성인일 때만 본다(age.ts의 ADULT_MIN_AGE). 15세 기준으로 열면 청소년과 어른을 연인으로 읽는다.
 * 동료는 2027년 세는나이 15세 미만이 든 쌍에서 보지 않는다.
 */
export function pairRelationshipOf(relationship: PairRelationship | undefined, charts: Chart[]): PairRelationship | undefined {
  if (relationship === 'lover' && !allAdultsIn2027(charts)) return undefined
  if (relationship === 'coworker' && readingIsMinor(charts)) return undefined
  return relationship
}

/** 긴 본편의 정의. 다섯 주제와 궁합. areas가 없는 주제(없지만, 새로 만들면)는 null이라 한 번에 받는다. */
export function longThemeOf(theme: ThemeId | 'compatibility'): LongTheme | null {
  if (theme === 'compatibility') return PAIR_LONG
  const found = THEMES[theme]
  return found.areas && found.approxChars ? (found as Theme & LongTheme) : null
}

export function isThemeId(value: string): value is ThemeId {
  return (THEME_IDS as readonly string[]).includes(value)
}

/** 본편에 열두 달 표가 있는 주제인가. 궁합은 주제가 아니고 달 표가 없다. 스키마, 프롬프트, 토큰 상한, mock이 이 한 곳을 본다. */
export function hasMonths(theme: ThemeId | 'compatibility'): boolean {
  return theme !== 'compatibility' && THEMES[theme].months
}

/**
 * 본편을 받는 조각. whole은 한 번에 받는 풀이(미리보기, 궁합, 짧은 본편)다.
 * 긴 본편은 opening(여는 말·총평·타고난 결·행운), areas(영역 칸), months(열두 달·좋은 때)로 나눠 동시에 부른다.
 * 한 번에 받으면 시한(45초)에 닿고, 나누면 조각마다 지금의 본편 한 건과 비슷한 시간이 든다.
 */
export type AreasPartId = 'areas-a' | 'areas-b'
export type PartId = 'whole' | 'opening' | AreasPartId | 'months'

/**
 * 영역 칸은 두 조각으로 나눠 받는다. 한 조각으로 받으면 15~25초가 걸려, 한 번 거절되어 다시 받을 때 시한에 닿았다.
 * 순서는 풀이의 칸 순서다(mergeParts가 이 순서로 잇는다).
 */
export function partsOf(theme: ThemeId | 'compatibility', preview: boolean, long = true): PartId[] {
  const found = longThemeOf(theme)
  if (!long || preview || !found) return ['whole']
  return found.months ? ['opening', 'areas-a', 'areas-b', 'months'] : ['opening', 'areas-a', 'areas-b']
}

export function isAreasPart(part: PartId): part is AreasPartId {
  return part === 'areas-a' || part === 'areas-b'
}

export function areasOf(theme: ThemeId | 'compatibility', minor: boolean): Area[] {
  const found = longThemeOf(theme)
  return (minor ? found?.childAreas : undefined) ?? found?.areas ?? []
}

/** 그 영역 조각이 쓰는 칸. 앞 조각이 앞쪽 절반(홀수면 하나 더)이다. */
export function areasOfPart(theme: ThemeId | 'compatibility', minor: boolean, part: AreasPartId): Area[] {
  const all = areasOf(theme, minor)
  const cut = Math.ceil(all.length / 2)
  return part === 'areas-a' ? all.slice(0, cut) : all.slice(cut)
}

/** 서버가 id와 제목을 붙이는 칸. */
export const NATAL_SECTION = { id: 'natal', title: '타고난 결' } as const
export const TIMING_SECTION = { id: 'timing', title: '좋은 때와 조심할 때' } as const

/** 여는 조각의 첫 칸. 정의에 없으면 '타고난 결'이다. */
export function openingSectionOf(theme: ThemeId | 'compatibility'): { id: string; title: string } {
  const opening = longThemeOf(theme)?.opening
  return opening ? { id: opening.id, title: opening.title } : NATAL_SECTION
}

/** 긴 본편의 차례와 글자 수 어림. 미리보기 화면이 무엇이 잠겨 있는지 보여 줄 때 쓴다. 긴 본편이 아니면 null. */
export function outlineOf(theme: ThemeId | 'compatibility', minor: boolean): { sections: string[]; approxChars: number } | null {
  const found = longThemeOf(theme)
  if (!found) return null
  return {
    sections: [
      '총평',
      openingSectionOf(theme).title,
      ...areasOf(theme, minor).map((area) => area.title),
      ...(found.months ? ['열두 달', TIMING_SECTION.title] : []),
      '행운과 습관',
    ],
    approxChars: found.approxChars,
  }
}

/** 크리스마스 줄(그해 세운과 12월 월운)을 [사실]에 싣는 주제. */
export function hasChristmas(theme: ThemeId | 'compatibility'): boolean {
  return theme === 'christmas-love' || theme === 'santa-gift'
}

/** 2027 세는나이 15세 미만. 연애·투자·계약을 친구·가족·공부·용돈으로 바꾼다. */
export const CHILD_INSTRUCTIONS: Partial<Record<ThemeId, string>> = {
  'love-2027':
    '2027년의 마음이다. 친구와 가족만 다룬다. 연애, 썸, 데이트, 고백, 이별, 결혼, 연인은 쓰지 않는다.',
  'christmas-love':
    "크리스마스에 가족, 친구와 보내는 공기다. 연애 예보가 아니다. 연인, 데이트, 고백, 썸은 쓰지 않는다. 근거는 일주·일간과 [사실]의 '크리스마스' 줄에 둔다. 24일과 25일의 차이를 간지나 십신으로 설명하지 않는다. 2027 세운은 '새해로 가는 길' 칸에서만 말한다.",
  'money-work-2027':
    '2027년의 공부와 용돈이다. 투자, 계약, 주식, 부동산, 대출, 취업, 사업은 쓰지 않는다.',
}

/**
 * 출력 토큰 상한. 생각 토큰도 이 안에서 쓴다. 상한은 과금액이 아니라 천장이고, 모델은 다 쓰면 멈춘다.
 * 잘리면 한 번 더 부르는데, 본편은 한 번이 20~30초라 두 번째 호출은 시한(45초)을 넘기기 쉽다. 그래서 넉넉히 둔다.
 * gemini-4-hydrogen 실측(2026-12-03, 160건, thinkingLevel low)의 출력+생각 토큰:
 *   미리보기 중앙값 1,735 / 최대 2,657. 상한이 2,048일 때는 첫 호출의 29%가 넘었다.
 *   달 표 없는 본편 2,839 / 3,461. 달 표 있는 본편 3,859 / 5,248.
 * 긴 본편의 조각(2026-12-03, 다섯 주제 본편 72건)의 최대: opening 4,037, areas 6,317, months 5,054. 같은 날 앞선 실측까지 넣으면 areas 6,933(영역이 다섯인 타고난 사주), months 5,621이다.
 */
export function outputTokenLimit(theme: ThemeId | 'compatibility', preview: boolean, part: PartId = 'whole'): number {
  if (preview) return 4096
  if (part === 'opening') return 6144
  if (isAreasPart(part)) return 8192
  if (part === 'months') return 10240
  if (hasMonths(theme)) return 8192
  return 6144
}

/** 날짜와 일정을 받는 독립 형식의 상품도 공개 주제 목록에 싣는다. */
export const publicThemes = [...Object.values(THEMES), TODAY_FORTUNE].map(({ id, title, priceWon, months }) => ({ id, title, priceWon, months }))

export type ReadingId = ThemeId | 'compatibility' | 'daily' | typeof TODAY_FORTUNE.id
export type ThemeAI =
  | { provider?: 'gemini'; model?: string; rates?: Pick<PriceRates, 'inputUsdPerMtok' | 'outputUsdPerMtok'> }
  | { provider: 'mock' }
interface ReadingSettings {
  ai?: ThemeAI
  /** 한 번에 생성하는 응답의 sections 순서. 긴 본편은 THEMES의 areas·childAreas를 사용한다. */
  sections?: { preview?: Area[]; full?: Area[] }
}

const TODAY_SECTIONS: Area[] = [
  { id: 'body', title: '오늘의 흐름', focus: '원국과 일진의 기운을 오늘의 일정에 연결한다' },
  { id: 'action', title: '오늘 해볼 일', focus: '일정에 맞춰 지금 해볼 행동 한 가지를 건넨다' },
]

/** 서버 전용 설정. ai를 생략하면 공통 제공자와 모델을 상속한다. */
export const READING_SETTINGS: Record<Exclude<ReadingId, 'daily'>, ReadingSettings> & { daily: Pick<ReadingSettings, 'ai'> } = {
  'new-year-2027': {},
  'christmas-love': {},
  'santa-gift': {},
  natal: {},
  'money-work-2027': {},
  'love-2027': {},
  compatibility: {},
  daily: {},
  'today-fortune': { sections: { preview: TODAY_SECTIONS, full: TODAY_SECTIONS } },
}

export function configuredSections(theme: Exclude<ReadingId, 'daily'>, preview: boolean): Area[] | undefined {
  return READING_SETTINGS[theme].sections?.[preview ? 'preview' : 'full']
}

export function todaySections(preview: boolean): Area[] {
  return configuredSections(TODAY_FORTUNE.id, preview) ?? TODAY_SECTIONS
}

export function ratesForTheme(theme: ReadingId, defaults: PriceRates): PriceRates {
  const ai = READING_SETTINGS[theme].ai
  return ai?.provider === 'mock' || !ai?.rates ? defaults : { ...defaults, ...ai.rates }
}
