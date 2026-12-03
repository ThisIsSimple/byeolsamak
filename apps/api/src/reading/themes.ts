export const THEME_IDS = [
  'new-year-2027',
  'christmas-love',
  'natal',
  'money-work-2027',
  'love-2027',
] as const

export type ThemeId = (typeof THEME_IDS)[number]

/** 긴 본편의 영역 칸. id는 응답의 section id이자 score key다. title은 서버가 붙인다(모델이 짓지 않는다). */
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
  /** 긴 본편의 글자 수 어림. 화면이 "약 N자"라고 적는다. Gemini 실측의 최솟값보다 크게 적지 않는다(신년운세 15건: 최소 5,307 / 중앙값 5,717 / 최대 6,374). */
  approxChars?: number
}

const LIVING: Area = {
  id: 'living',
  title: '몸과 생활',
  focus: '표면 오행의 치우침과 세운의 십신으로 본 쉬는 법과 하루의 리듬. 병이나 신체 부위는 말하지 않는다',
}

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
    childAreas: [
      { id: 'pocket', title: '용돈', focus: '재성(정재·편재)으로 본 용돈을 쓰고 모으는 버릇' },
      { id: 'study', title: '공부', focus: '인성(정인·편인)과 식상(식신·상관)으로 본 배우는 방식과 집중이 잘 되는 때' },
      { id: 'relations', title: '친구와 가족', focus: '비겁(비견·겁재)과 인성으로 본 친구, 가족과의 거리' },
      LIVING,
    ],
  },
  'christmas-love': {
    id: 'christmas-love',
    title: '이브 연애 일기예보',
    priceWon: 990,
    months: false,
    instruction:
      "크리스마스 연애운이다. [사실]의 '크리스마스' 줄에 적힌 이틀의 공기(맑음, 바람, 눈)를 일기예보처럼 비유로 쓴다. 근거는 일주·일간과 그 줄의 세운·월운 십신에 둔다. 이틀의 일진은 [사실]에 없다. 24일과 25일의 차이를 간지나 십신으로 설명하지 않는다. 2027 세운은 크리스마스 뒤에 오는 해로 한 번만 말한다.",
  },
  natal: {
    id: 'natal',
    title: '타고난 사주',
    priceWon: 990,
    months: false,
    instruction:
      '원국 풀이다. 일간, 오행 개수, 십신, 공망, 대운의 방향과 시작 나이를 다룬다. 2027년은 한 줄로 끝낸다.',
  },
  'money-work-2027': {
    id: 'money-work-2027',
    title: '2027 돈·일',
    priceWon: 990,
    months: true,
    instruction:
      '2027년의 돈과 일이다. 원국의 재성·관성(십신에 있는 것만)과 세운의 십신, 그 해의 대운을 sections에서 말한다. 달별 점수는 월운의 십신을 근거로 차이가 나게 준다.',
  },
  'love-2027': {
    id: 'love-2027',
    title: '2027 연애운',
    priceWon: 990,
    months: true,
    instruction:
      '2027년 연애운이다. 일간과 세운의 십신, 그 해의 대운을 sections에서 말한다. 달별 점수는 월운의 십신을 근거로 차이가 나게 준다.',
  },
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
export type PartId = 'whole' | 'opening' | 'areas' | 'months'

export function partsOf(theme: ThemeId | 'compatibility', preview: boolean): PartId[] {
  if (preview || theme === 'compatibility' || !THEMES[theme].areas) return ['whole']
  return hasMonths(theme) ? ['opening', 'areas', 'months'] : ['opening', 'areas']
}

export function areasOf(theme: ThemeId, minor: boolean): Area[] {
  const found = THEMES[theme]
  return (minor ? found.childAreas : undefined) ?? found.areas ?? []
}

/** 서버가 id와 제목을 붙이는 칸. */
export const NATAL_SECTION = { id: 'natal', title: '타고난 결' } as const
export const TIMING_SECTION = { id: 'timing', title: '좋은 때와 조심할 때' } as const

/** 긴 본편의 차례와 글자 수 어림. 미리보기 화면이 무엇이 잠겨 있는지 보여 줄 때 쓴다. 긴 본편이 아니면 null. */
export function outlineOf(theme: ThemeId | 'compatibility', minor: boolean): { sections: string[]; approxChars: number } | null {
  if (theme === 'compatibility') return null
  const found = THEMES[theme]
  if (!found.areas || !found.approxChars) return null
  return {
    sections: [
      '총평',
      NATAL_SECTION.title,
      ...areasOf(theme, minor).map((area) => area.title),
      ...(hasMonths(theme) ? ['열두 달', TIMING_SECTION.title] : []),
      '행운과 습관',
    ],
    approxChars: found.approxChars,
  }
}

/** 크리스마스 줄(그해 세운과 12월 월운)을 [사실]에 싣는 주제. */
export function hasChristmas(theme: ThemeId | 'compatibility'): boolean {
  return theme === 'christmas-love'
}

/** 2027 세는나이 15세 미만. 연애·투자·계약을 친구·가족·공부·용돈으로 바꾼다. */
export const CHILD_INSTRUCTIONS: Partial<Record<ThemeId, string>> = {
  'love-2027':
    '2027년의 마음이다. 친구와 가족만 다룬다. 연애, 썸, 데이트, 고백, 이별, 결혼, 연인은 쓰지 않는다.',
  'christmas-love':
    "크리스마스에 가족, 친구와 보내는 공기다. 연애 예보가 아니다. 연인, 데이트, 고백, 썸은 쓰지 않는다. 근거는 일주·일간과 [사실]의 '크리스마스' 줄에 둔다. 24일과 25일의 차이를 간지나 십신으로 설명하지 않는다.",
  'money-work-2027':
    '2027년의 공부와 용돈이다. 투자, 계약, 주식, 부동산, 대출, 취업, 사업은 쓰지 않는다.',
}

/**
 * 출력 토큰 상한. 생각 토큰도 이 안에서 쓴다. 상한은 과금액이 아니라 천장이고, 모델은 다 쓰면 멈춘다.
 * 잘리면 한 번 더 부르는데, 본편은 한 번이 20~30초라 두 번째 호출은 시한(45초)을 넘기기 쉽다. 그래서 넉넉히 둔다.
 * gemini-4-hydrogen 실측(2026-12-03, 160건, thinkingLevel low)의 출력+생각 토큰:
 *   미리보기 중앙값 1,735 / 최대 2,657. 상한이 2,048일 때는 첫 호출의 29%가 넘었다.
 *   달 표 없는 본편 2,839 / 3,461. 달 표 있는 본편 3,859 / 5,248.
 * 긴 본편의 조각(2026-12-03, 신년운세 15건): opening 2,971 / 3,874, areas 3,862 / 5,904, months 3,654 / 5,621.
 */
export function outputTokenLimit(theme: ThemeId | 'compatibility', preview: boolean, part: PartId = 'whole'): number {
  if (preview) return 4096
  if (part === 'opening') return 6144
  if (part === 'areas') return 10240
  if (part === 'months') return 10240
  if (hasMonths(theme)) return 8192
  return 6144
}
