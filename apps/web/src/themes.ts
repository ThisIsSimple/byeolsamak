import { TODAY_FORTUNE } from '@byeolsamak/contracts'
import { art, dateBadge, type Art } from './ui.js'

export type ThemeId =
  | 'new-year-2027'
  | 'christmas-love'
  | 'santa-gift'
  | 'natal'
  | 'money-work-2027'
  | 'love-2027'
  | 'compatibility'
  | typeof TODAY_FORTUNE.id

export type Tone = 'newyear' | 'eve' | 'gift' | 'natal' | 'love' | 'money' | 'compat'

export interface ThemeMeta {
  id: ThemeId
  title: string
  /** 입력 카드의 주제 칩에 쓰는 짧은 이름 */
  chip: string
  /** 카드 부제. 한 줄, 해요체 */
  sub: string
  tone: Tone
  /** 카드 그림. 스티커가 있으면 스티커, 없으면 CSS 모양판 위에 전신 표정 */
  sticker?: Art
  fox?: Art
  flag?: string
  href: string
  /** 본편에 열두 달 표가 있는 주제 */
  months: boolean
}

/** 스티커가 있는 주제가 앞에 온다. 연말 한정 두 장(산타 선물, 이브 연애)은 신년운세 바로 뒤다. */
export const THEMES: ThemeMeta[] = [
  { id: 'new-year-2027', title: '2027 신년운세', chip: '2027 신년운세', sub: '한 해와 열두 달', tone: 'newyear', sticker: 'sticker-newyear-star', flag: 'NEW', href: '/read.html?theme=new-year-2027', months: true },
  { id: 'santa-gift', title: '산타 선물 확인서', chip: '산타 선물', sub: '착한 일 확인하고 선물 받기', tone: 'gift', fox: 'expr-result-good', flag: '연말 한정', href: '/read.html?theme=santa-gift', months: false },
  { id: 'christmas-love', title: '이브 연애 일기예보', chip: '이브 연애', sub: '크리스마스 전후 연애', tone: 'eve', sticker: 'sticker-eve-moon', flag: '이브 한정', href: '/read.html?theme=christmas-love', months: false },
  { id: 'natal', title: '타고난 사주', chip: '타고난 사주', sub: '원국과 오행, 대운', tone: 'natal', sticker: 'sticker-natal-dune', href: '/read.html?theme=natal', months: false },
  { id: 'love-2027', title: '2027 연애운', chip: '연애운', sub: '설렘은 몇 월에 올까', tone: 'love', sticker: 'sticker-love-heart', href: '/read.html?theme=love-2027', months: true },
  { id: 'money-work-2027', title: '2027 돈·일', chip: '돈·일', sub: '그해의 돈과 일', tone: 'money', fox: 'expr-thanks-dates', href: '/read.html?theme=money-work-2027', months: true },
  { ...TODAY_FORTUNE, chip: TODAY_FORTUNE.title, sub: '내 일정에 맞춘 하루 풀이', tone: 'newyear', fox: 'expr-guide', href: '/read.html?theme=today-fortune' },
  { id: 'compatibility', title: '궁합', chip: '궁합', sub: '두 사람의 별 나란히', tone: 'compat', fox: 'expr-greeting', href: '/compatibility.html', months: false },
]

export function themeById(id: string | null | undefined): ThemeMeta | undefined {
  return THEMES.find((theme) => theme.id === id)
}

/** 스티커가 없는 주제의 모양판. 스티커처럼 크림색 테두리를 두른다. 색은 CSS의 --plate. */
const PLATES: Partial<Record<Tone, string>> = {
  // 돈·일: 둥근 금화 모양 해
  money: '<circle cx="60" cy="52" r="40"/><g class="plate__dots"><path d="M0-5q.8 4.200 5 5-4.200.8-5 5-.8-4.200-5-5 4.200-.8 5-5z" transform="translate(30 40) scale(1)"/><path d="M0-5q.8 4.200 5 5-4.200.8-5 5-.8-4.200-5-5 4.200-.8 5-5z" transform="translate(92 34) scale(.8)"/><path d="M0-5q.8 4.200 5 5-4.200.8-5 5-.8-4.200-5-5 4.200-.8 5-5z" transform="translate(88 74) scale(1.1)"/><path d="M0-5q.8 4.200 5 5-4.200.8-5 5-.8-4.200-5-5 4.200-.8 5-5z" transform="translate(34 70) scale(.7)"/></g>',
  // 산타 선물: 리본을 맨 선물 상자
  gift: '<rect x="22" y="42" width="76" height="48" rx="7"/><rect x="16" y="30" width="88" height="20" rx="6"/><g class="plate__dots"><rect x="54" y="30" width="12" height="60"/><path d="M60 30c-8-18-30-14-22-4 4 5 16 4 22 4zM60 30c8-18 30-14 22-4-4 5-16 4-22 4z"/></g>',
  // 궁합: 맞닿은 두 달
  compat: '<circle cx="42" cy="54" r="32"/><circle cx="80" cy="50" r="30"/><g class="plate__dots"><path d="M0-5q.8 4.200 5 5-4.200.8-5 5-.8-4.200-5-5 4.200-.8 5-5z" transform="translate(20 44) scale(1)"/><path d="M0-5q.8 4.200 5 5-4.200.8-5 5-.8-4.200-5-5 4.200-.8 5-5z" transform="translate(100 38) scale(.8)"/><path d="M0-5q.8 4.200 5 5-4.200.8-5 5-.8-4.200-5-5 4.200-.8 5-5z" transform="translate(98 68) scale(1.1)"/><path d="M0-5q.8 4.200 5 5-4.200.8-5 5-.8-4.200-5-5 4.200-.8 5-5z" transform="translate(24 70) scale(.7)"/></g>',
}

/** 카드 위쪽을 채우는 그림: 스티커 한 장, 또는 모양판 + 전신 표정. */
export function themeArt(theme: ThemeMeta, height = 116): string {
  if (theme.sticker) return `<span class="card-art">${art(theme.sticker, { height, cls: 'card-art__sticker' })}</span>`
  const plate = `<svg class="card-art__plate" viewBox="0 0 120 100" aria-hidden="true" focusable="false">${PLATES[theme.tone] ?? ''}</svg>`
  return `<span class="card-art card-art--built">${plate}${theme.fox ? art(theme.fox, { height: Math.round(height * 0.8), cls: 'card-art__fox' }) : ''}</span>`
}

/** 상품 카드: 위는 그림, 아래는 반투명 이름판, 오른쪽 위는 원형 대추야자 배지. */
export function themeCard(theme: ThemeMeta): string {
  const flag = theme.flag ? `<span class="flag">${theme.flag}</span>` : ''
  return `
    <a class="theme-card tone-${theme.tone}" href="${theme.href}" data-testid="theme-card" data-theme="${theme.id}">
      ${flag}
      ${dateBadge(1, 'date-badge--round')}
      ${themeArt(theme)}
      <span class="nameplate">
        <strong class="nameplate__title">${theme.title}</strong>
        <span class="nameplate__sub">${theme.sub}</span>
      </span>
    </a>`
}

export function soonCard(): string {
  return `
    <div class="soon-card" data-testid="theme-card">
      <span class="soon-card__mark" aria-hidden="true">?</span>
      <span><strong>다음 별자리는 준비 중이에요</strong><small>Coming soon</small></span>
    </div>`
}
