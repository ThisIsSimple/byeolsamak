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
      '2027년 한 해의 중심 풀이다. 세운 丁未와 그 해의 대운을 먼저 말하고, calendarMonths의 1월부터 12월까지 months 배열을 채운다. 한 달에 구간이 둘이면 입춘·절기 앞뒤를 나눠 쓰고, 각 구간의 pillarHanja만 인용한다.',
  },
  'christmas-love': {
    id: 'christmas-love',
    title: '이브 연애 일기예보',
    priceWon: 990,
    months: false,
    instruction:
      '크리스마스 연애운이다. 일기예보처럼 12월 24일과 25일의 공기(맑음, 바람, 눈)를 비유로 쓰되, 근거는 일주·일간과 2027 세운에 둔다. 달별 12개월 표는 만들지 않는다.',
  },
  natal: {
    id: 'natal',
    title: '타고난 사주',
    priceWon: 990,
    months: false,
    instruction:
      '원국 풀이다. 일간, 오행 개수, 십신, 공망, 대운의 방향과 시작 나이만 다룬다. 2027년은 짧게 한 줄로 끝낸다. 달별 표는 만들지 않는다.',
  },
  'money-work-2027': {
    id: 'money-work-2027',
    title: '2027 돈·일',
    priceWon: 990,
    months: true,
    instruction:
      '2027년의 돈과 일이다. 재성·관성과 세운, 그 해에 걸리는 대운만 근거로 쓴다. months는 달력 1월부터 12월이고, 간지는 calendarMonths 안에 있는 것만 쓴다.',
  },
  'love-2027': {
    id: 'love-2027',
    title: '2027 연애운',
    priceWon: 990,
    months: true,
    instruction:
      '2027년 연애운이다. 일간과 관성·인성·비겁의 배치, 세운 丁未, 그 해의 대운을 근거로 쓴다. months는 달력 1월부터 12월이다.',
  },
}

export function isThemeId(value: string): value is ThemeId {
  return (THEME_IDS as readonly string[]).includes(value)
}
