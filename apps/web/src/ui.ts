/** 공통 부품: 아이콘, 대추야자 배지, 밤사막 배경, 푸터. 전부 직접 그린 SVG다. */
import { mountYeoul } from './yeoul.js'

export function esc(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

/** 이름 뒤에 '님'을 붙인다. '손님'처럼 이미 님으로 끝나면 그대로 둔다. */
export function honorific(name: string): string {
  return name.endsWith('님') ? name : `${name}님`
}

const svg = (viewBox: string, body: string, cls = 'ico') =>
  `<svg class="${cls}" viewBox="${viewBox}" aria-hidden="true" focusable="false">${body}</svg>`

const STAR4 = 'M12 1c.9 6 4.1 9.6 11 11-6.9 1.4-10.1 5-11 11-.9-6-4.1-9.6-11-11 6.9-1.4 10.1-5 11-11z'
const STAR5 = 'M12 1.800l3 6.5 7.1.8-5.3 4.8 1.5 7-6.3-3.6-6.3 3.6 1.5-7L1.9 9.100l7.1-.8z'

export const icon = {
  date: svg(
    '0 0 20 24',
    '<path d="M10 5.500C10 3.5 11 2.2 12.6 1.6" fill="none" stroke="var(--c-date)" stroke-width="1.8" stroke-linecap="round"/><ellipse cx="10" cy="14" rx="6.5" ry="8.5" fill="var(--c-date)"/><path d="M7 9.500c-1.2 1.8-1.5 4-1 6" fill="none" stroke="var(--c-sand)" stroke-width="1.6" stroke-linecap="round" opacity=".7"/>',
    'ico ico--date',
  ),
  star4: svg('0 0 24 24', `<path d="${STAR4}" fill="currentColor"/>`),
  star: svg('0 0 24 24', `<path d="${STAR5}" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>`),
  lock: svg(
    '0 0 24 24',
    '<path d="M7.5 11V8a4.5 4.5 0 019 0v3" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><rect x="4.5" y="10.5" width="15" height="11" rx="3.5" fill="currentColor"/><circle cx="12" cy="16" r="1.8" fill="var(--c-gold)"/>',
  ),
  share: svg(
    '0 0 24 24',
    '<path d="M12 15V4m0 0L8 8m4-4l4 4M5 13v5a2 2 0 002 2h10a2 2 0 002-2v-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
  ),
  chevron: svg('0 0 24 24', '<path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>', 'ico ico--chev'),
  close: svg('0 0 24 24', '<path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>'),
  back: svg('0 0 24 24', '<path d="M14 6l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>'),
  moon: svg('0 0 24 24', '<path d="M20 14.500A8.5 8.5 0 019.5 4a8.5 8.5 0 1010.5 10.500z" fill="currentColor"/>'),
  dune: svg('0 0 24 24', '<path d="M1 19c4-7 7-9 10-5 2-4 5-5 12 5z" fill="currentColor"/><circle cx="18" cy="6" r="2.5" fill="currentColor"/>'),
  lamp: svg(
    '0 0 24 24',
    '<path d="M9 3h6M12 3v2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M7.5 8.500C7.5 6.5 9.5 5 12 5s4.5 1.5 4.5 3.500V17a3 3 0 01-3 3h-3a3 3 0 01-3-3z" fill="currentColor"/><path d="M12 10c1.8 2 2 3.5 0 5-2-1.5-1.8-3 0-5z" fill="var(--c-gold)"/>',
  ),
  tent: svg('0 0 24 24', '<path d="M12 3l10 17H2z" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M12 11l3.5 9h-7z" fill="var(--c-gold)"/>'),
  compass: svg(
    '0 0 24 24',
    '<circle cx="12" cy="12" r="10" fill="currentColor"/><path d="M15.5 8.500l-2 5-5 2 2-5z" fill="var(--c-gold)"/>',
  ),
  drop: svg('0 0 24 24', '<path d="M12 2c4 5 7 8.5 7 12a7 7 0 01-14 0c0-3.5 3-7 7-12z" fill="currentColor"/><path d="M8.5 14a3.5 3.5 0 003 3.5" fill="none" stroke="var(--c-gold)" stroke-width="1.8" stroke-linecap="round"/>'),
  ear: svg('0 0 24 24', '<path d="M4 21L9 3l8 14z" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M8 17l2-8 3.5 7z" fill="var(--c-gold)"/>'),
}

/** 대추야자 배지. 글자는 숫자만, 읽기는 aria-label. */
export function dateBadge(count: number | string = 1, cls = ''): string {
  return `<span class="date-badge ${cls}" role="img" aria-label="대추야자 ${count}알">${icon.date}<b aria-hidden="true">${count}</b></span>`
}

const TWINKLES: Array<[number, number, number]> = [
  [36, 88, 12],
  [222, 74, 9],
  [448, 132, 11],
  [196, 196, 8],
  [24, 250, 9],
]

/** 밤사막 배경: 점 별(CSS) + 반짝 별 5개 + 별자리 선 + 초승달 + 언덕 2겹. */
export function skyBackdrop(): string {
  const twinkles = TWINKLES.map(
    ([x, y, s], i) =>
      `<path class="tw tw-${i}" transform="translate(${x} ${y}) scale(${s / 24})" d="${STAR4}" fill="var(--c-gold)"/>`,
  ).join('')
  return `
    <svg class="sky__art" viewBox="0 0 480 340" preserveAspectRatio="xMidYMin meet" aria-hidden="true" focusable="false">
      <g class="sky__moon"><path d="M338 66a17 17 0 01-21-21 17 17 0 1021 21z" fill="var(--c-gold)"/></g>
      <g class="sky__constellation">
        <polyline points="150,44 186,26 222,40 262,18" fill="none" stroke="var(--c-constellation)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
        <g fill="var(--c-sand)"><circle cx="150" cy="44" r="2.5"/><circle cx="186" cy="26" r="3"/><circle cx="222" cy="40" r="2.5"/><circle cx="262" cy="18" r="3"/></g>
      </g>
      ${twinkles}
    </svg>
    <svg class="sky__dunes" viewBox="0 0 900 110" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <path d="M0 58C120 22 250 18 380 50c130 32 260-22 520-8v68H0z" fill="var(--c-dune-2)"/>
      <path d="M0 88c150-18 300 8 450-14 110-16 210-22 310-4 60 10 110 14 140 10v30H0z" fill="var(--c-dune-1)"/>
    </svg>`
}

export function footerHtml(): string {
  return `
    <svg class="site-footer__dune" viewBox="0 0 900 70" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <path d="M0 44C140 8 300 6 450 34s310 6 450-14v50H0z" fill="var(--c-dune-2)"/>
    </svg>
    <div class="site-footer__body">
      <div class="col">
        <p class="site-footer__series">여담 시리즈</p>
        <p>사업자 정보 자리. yeodam.ai에 적힌 상호와 등록번호를 여기에 넣습니다.</p>
        <p class="site-footer__fine">별사막 · 여울이가 읽어 주는 사주 · saju.yeodam.ai</p>
      </div>
    </div>`
}

/** 배경과 푸터를 꽂고, 헤더 가운데에 여울이를 앉힌다. HTML에는 빈 자리(.sky, .site-footer)만 둔다. */
export function mountChrome(): void {
  const sky = document.querySelector('.sky')
  if (sky && !sky.childElementCount) sky.innerHTML = skyBackdrop()
  const footer = document.querySelector('.site-footer')
  if (footer && !footer.childElementCount) footer.innerHTML = footerHtml()
  mountYeoul()
}
