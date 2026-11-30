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
      '2027년 한 해의 중심 풀이다. 세운과 그 해의 대운은 sections에서만 차트 값으로 말한다. months는 1월부터 12월까지 keyword, score, body다. body는 조언 한 문장이고 절기 이름과 간지를 다시 적지 않는다.',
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
      '2027년의 돈과 일이다. 재성·관성과 세운, 그 해의 대운은 sections에서만 말한다. months는 1월부터 12월까지 keyword, score, body(조언 한 문장)다. body에 절기와 간지를 다시 적지 않는다.',
  },
  'love-2027': {
    id: 'love-2027',
    title: '2027 연애운',
    priceWon: 990,
    months: true,
    instruction:
      '2027년 연애운이다. 일간과 세운, 그 해의 대운은 sections에서만 말한다. months는 1월부터 12월까지 keyword, score, body(조언 한 문장)다. body에 절기와 간지를 다시 적지 않는다.',
  },
}

export function isThemeId(value: string): value is ThemeId {
  return (THEME_IDS as readonly string[]).includes(value)
}

/** 2027 세는나이 15세 미만. 연애·투자·계약을 친구·가족·공부·용돈으로 바꾼다. */
export const CHILD_INSTRUCTIONS: Partial<Record<ThemeId, string>> = {
  'love-2027':
    '2027년의 마음이다. 친구와 가족만 다룬다. 연애, 썸, 데이트, 고백, 이별, 결혼, 연인은 쓰지 않는다. months는 keyword, score, 조언 한 문장이고 절기와 간지를 다시 적지 않는다.',
  'christmas-love':
    '크리스마스에 가족, 친구와 보내는 공기다. 연애 예보가 아니다. 연인, 데이트, 고백, 썸은 쓰지 않는다. 달별 표는 만들지 않는다.',
  'money-work-2027':
    '2027년의 공부와 용돈이다. 투자, 계약, 주식, 부동산, 대출, 취업, 사업은 쓰지 않는다. months는 keyword, score, 조언 한 문장이고 절기와 간지를 다시 적지 않는다.',
}
