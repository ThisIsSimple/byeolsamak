import { dateBadge } from './ui.js'

export type ThemeId =
  | 'new-year-2027'
  | 'christmas-love'
  | 'natal'
  | 'money-work-2027'
  | 'love-2027'
  | 'compatibility'

export type Shape = 'star' | 'tent' | 'moon' | 'arch' | 'heart' | 'cloud'

export interface ThemeMeta {
  id: ThemeId
  title: string
  /** 입력 카드의 주제 칩에 쓰는 짧은 이름 */
  chip: string
  /** 카드 부제. 짧고 장난스럽게, 해요체 */
  sub: string
  tone: 'newyear' | 'eve' | 'natal' | 'money' | 'love' | 'compat'
  shape: Shape
  pose: string
  flag?: string
  href: string
  /** 본편에 열두 달 표가 있는 주제 */
  months: boolean
}

export const THEMES: ThemeMeta[] = [
  { id: 'new-year-2027', title: '2027 신년운세', chip: '2027 신년운세', sub: '올해 내 별은 몇 개?', tone: 'newyear', shape: 'star', pose: 'star', flag: 'NEW', href: '/read.html?theme=new-year-2027', months: true },
  { id: 'christmas-love', title: '이브 연애 일기예보', chip: '이브 연애', sub: '이브에 누가 올까요?', tone: 'eve', shape: 'tent', pose: 'wave', flag: '이브 한정', href: '/read.html?theme=christmas-love', months: false },
  { id: 'natal', title: '타고난 사주', chip: '타고난 사주', sub: '타고난 별자리 지도', tone: 'natal', shape: 'moon', pose: 'moon', href: '/read.html?theme=natal', months: false },
  { id: 'money-work-2027', title: '2027 돈·일', chip: '돈·일', sub: '돈 바람은 언제 불까', tone: 'money', shape: 'arch', pose: 'date', href: '/read.html?theme=money-work-2027', months: true },
  { id: 'love-2027', title: '2027 연애운', chip: '연애운', sub: '설렘은 몇 월에 올까', tone: 'love', shape: 'heart', pose: 'heart', href: '/read.html?theme=love-2027', months: true },
  { id: 'compatibility', title: '궁합', chip: '궁합', sub: '두 여우 꼬리 맞대기', tone: 'compat', shape: 'cloud', pose: 'sit', href: '/compatibility.html', months: false },
]

export function themeById(id: string | null | undefined): ThemeMeta | undefined {
  return THEMES.find((theme) => theme.id === id)
}

const PLATES: Record<Shape, string> = {
  star: '<polygon points="50,9 61,37 91,39 68,58 76,88 50,71 24,88 32,58 9,39 39,37" stroke-width="11"/>',
  tent: '<polygon points="50,12 91,90 9,90" stroke-width="10"/><path class="plate__gold" d="M50 0l2.600 6.400L59 9l-6.400 2.600L50 18l-2.600-6.400L41 9l6.400-2.600z" stroke="none"/>',
  moon: '<path d="M60 8A44 44 0 1 0 93 66 A35 35 0 0 1 60 8Z" stroke-width="4"/>',
  arch: '<path d="M10 93V52a40 40 0 0180 0v41z" stroke-width="7"/>',
  heart: '<path d="M50 92C20 70 5 53 5 32 5 16 16 6 29 6c9 0 17 5 21 13C54 11 62 6 71 6c13 0 24 10 24 26 0 21-15 38-45 60z" stroke-width="5"/>',
  cloud: '<g stroke="none"><circle cx="40" cy="40" r="19"/><circle cx="62" cy="32" r="23"/><circle cx="80" cy="46" r="15"/><rect x="22" y="40" width="73" height="24" rx="12"/><circle cx="20" cy="76" r="11"/><circle cx="36" cy="71" r="14"/><circle cx="52" cy="78" r="10"/><rect x="9" y="76" width="54" height="14" rx="7"/></g>',
}

/** 오려 낸 모양 판. 색은 CSS의 --art가 정한다. */
export function shapePlate(shape: Shape): string {
  return `<svg class="plate plate--${shape}" viewBox="0 0 100 100" aria-hidden="true" focusable="false"><g fill="var(--art)" stroke="var(--art)" stroke-linejoin="round">${PLATES[shape]}</g></svg>`
}

export function themeArt(theme: ThemeMeta): string {
  const fox =
    theme.id === 'compatibility'
      ? `<span class="art__pair"><img src="/yeoul/sit.svg" alt="" width="200" height="220" loading="lazy" /><img src="/yeoul/sit.svg" alt="" width="200" height="220" loading="lazy" /></span>`
      : // 초승달 판 위에는 달 없는 포즈를 앉힌다(달이 두 개가 되지 않게)
        `<img class="art__fox" src="/yeoul/${theme.shape === 'moon' ? 'sit' : theme.pose}.svg" alt="" width="200" height="220" loading="lazy" />`
  return `<span class="art art--${theme.shape}">${shapePlate(theme.shape)}${fox}</span>`
}

/** 상품 카드. wide는 2칸 폭 큰 카드. */
export function themeCard(theme: ThemeMeta, wide = false): string {
  const flag = theme.flag ? `<span class="flag">${theme.flag}</span>` : ''
  return `
    <a class="theme-card theme-card--${theme.tone}${wide ? ' theme-card--wide' : ''} on-card" href="${theme.href}" data-testid="theme-card" data-theme="${theme.id}">
      ${flag}
      ${themeArt(theme)}
      <span class="theme-card__text">
        <span class="theme-card__row"><strong class="theme-card__title">${theme.title}</strong>${dateBadge(1)}</span>
        <span class="theme-card__sub">${theme.sub}</span>
      </span>
    </a>`
}

export function soonCard(): string {
  return `
    <div class="theme-card theme-card--soon" data-testid="theme-card" aria-label="다음 별자리는 준비 중이에요">
      <span class="art">
        <svg class="plate" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
          <polygon points="50,9 61,37 91,39 68,58 76,88 50,71 24,88 32,58 9,39 39,37" fill="none" stroke="var(--c-line-on-night)" stroke-width="2.500" stroke-linejoin="round" stroke-dasharray="5 5"/>
          <path d="M42 44c0-6 3.500-10 8.500-10s8.500 3.500 8.500 8c0 6.500-8 7-8 13.500" fill="none" stroke="var(--c-sand)" stroke-width="5" stroke-linecap="round"/>
          <circle cx="51" cy="65" r="3.200" fill="var(--c-sand)"/>
        </svg>
      </span>
      <span class="theme-card__text">
        <span class="theme-card__row"><strong class="theme-card__title">다음 별자리는…</strong></span>
        <span class="theme-card__sub">Coming soon</span>
      </span>
    </div>`
}
