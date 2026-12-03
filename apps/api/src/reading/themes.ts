export const THEME_IDS = [
  'new-year-2027',
  'christmas-love',
  'natal',
  'money-work-2027',
  'love-2027',
] as const

export type ThemeId = (typeof THEME_IDS)[number]

export interface Theme {
  id: ThemeId
  title: string
  /** 1 대추야자 = 990원. Preview is free and is not a theme. */
  priceWon: 990
  months: boolean
  instruction: string
}

export const THEMES: Record<ThemeId, Theme> = {
  'new-year-2027': {
    id: 'new-year-2027',
    title: '2027 신년운세',
    priceWon: 990,
    months: true,
    instruction:
      '2027년 한 해의 중심 풀이다. 일간에서 본 세운의 십신과 그 해의 대운을 sections에서 말한다. 달별 점수는 월운의 십신을 근거로 고르게가 아니라 차이가 나게 준다.',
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
 */
export function outputTokenLimit(theme: ThemeId | 'compatibility', preview: boolean): number {
  if (preview) return 4096
  if (hasMonths(theme)) return 8192
  return 6144
}
