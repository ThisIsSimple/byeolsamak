/** 공통 부품: 여울이 그림, 아이콘, 대추야자 배지, 밤사막 배경, 헤더, 푸터. */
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

/** 이름을 비운 손님의 풀이에 생기는 '손님님'을 화면에서만 고친다. API 응답은 그대로다. */
export function tidy(text: string): string {
  return text.replaceAll('손님님', '손님')
}

/* ── 여울이 그림 (public/yeoul/*.webp, 생성 아트) ───────────────── */

/** 파일별 픽셀 크기: [1x 폭, 1x 높이, 2x 폭, (3x 폭)] */
const ART = {
  face: [97, 80, 195, 292],
  hero: [214, 260, 428, 641],
  'expr-idle': [112, 140, 222],
  'expr-greeting': [104, 140, 208],
  'expr-guide': [113, 140, 226],
  'expr-thinking': [114, 140, 219],
  'expr-result-good': [100, 140, 201],
  'expr-result-soso': [106, 140, 213],
  'expr-thanks-dates': [109, 140, 218],
  'expr-surprised-poke': [93, 140, 186],
  'sticker-newyear-star': [147, 118, 229],
  'sticker-eve-moon': [115, 118, 220],
  'sticker-natal-dune': [181, 118, 271],
  'sticker-love-heart': [130, 118, 244],
} as const satisfies Record<string, readonly number[]>

export type Art = keyof typeof ART

/* ── 읽어 주는 캐릭터 (여울이, 밤눈이, 산타 할아버지) ──────────────── */

export type Character = 'yeoul' | 'bamnuni' | 'santa'

export const CHARACTERS: Record<Character, { name: string; sub: string }> = {
  yeoul: { name: '여울이', sub: '다정하고 담백하게 읽어 줘요' },
  bamnuni: { name: '밤눈이', sub: '돌려 말하지 않고 또렷하게 짚어 줘요' },
  santa: { name: '산타 할아버지', sub: '호탕하게 웃으며 크고 자세하게 읽어 줘요' },
}

/** 지금 풀이를 읽어 주는 캐릭터. 입력 화면에서 고르고, 기다림·결과의 표정 그림이 이 캐릭터를 따른다. 헤더의 여울이는 별사막의 마스코트라 늘 여울이다. */
let character: Character = 'yeoul'
export const setCharacter = (next: Character): void => {
  character = next
}
export const getCharacter = (): Character => character
export const characterName = (): string => CHARACTERS[character].name
export const isCharacter = (value: unknown): value is Character => value === 'yeoul' || value === 'bamnuni' || value === 'santa'

/** 밤눈이 그림(public/bamnuni/owl@*.webp): [1x 폭, 1x 높이, 2x 폭, 3x 폭]. 포즈가 한 장이라 모든 표정 자리에 같은 그림을 쓴다. */
const OWL = [99, 140, 198, 298] as const
const owlSrc = (scale: 1 | 2 | 3) => `/bamnuni/owl@${scale}x.webp`
const owlSrcset = () => [`${owlSrc(1)} ${OWL[0]}w`, `${owlSrc(2)} ${OWL[2]}w`, `${owlSrc(3)} ${OWL[3]}w`].join(', ')

/** 산타 할아버지 그림(public/santa/santa@*.webp, 생성 그림에서 배경을 지웠다): [1x 폭, 1x 높이, 2x 폭, 3x 폭]. 포즈가 한 장이라 모든 표정 자리에 같은 그림을 쓴다. */
const SANTA = [100, 139, 200, 300] as const
const santaSrc = (scale: 1 | 2 | 3) => `/santa/santa@${scale}x.webp`
const santaSrcset = () => [`${santaSrc(1)} ${SANTA[0]}w`, `${santaSrc(2)} ${SANTA[2]}w`, `${santaSrc(3)} ${SANTA[3]}w`].join(', ')

/** 포즈가 한 장인 캐릭터의 그림. 비율은 폭/높이. 없으면 여울이의 표정 그림을 쓴다. */
const POSE: Partial<Record<Character, { src: string; srcset?: string; ratio: number }>> = {
  bamnuni: { src: owlSrc(1), srcset: owlSrcset(), ratio: OWL[0] / OWL[1] },
  santa: { src: santaSrc(1), srcset: santaSrcset(), ratio: SANTA[0] / SANTA[1] },
}

function poseImg(pose: NonNullable<(typeof POSE)[Character]>, height: number, attrs: string): string {
  const width = Math.round(pose.ratio * height)
  const set = pose.srcset ? ` srcset="${pose.srcset}" sizes="${width}px"` : ''
  return `src="${pose.src}"${set} width="${width}" height="${height}" ${attrs}`
}

/** 선택 카드의 작은 얼굴. 고른 캐릭터와 상관없이 그 캐릭터의 그림을 그린다. */
export function characterThumb(id: Character, height: number): string {
  const pose = POSE[id]
  if (pose) return `<img class="persona__img" ${poseImg(pose, height, 'alt="" loading="lazy" decoding="async"')} />`
  const [w1, h1] = ART['expr-idle']
  const width = Math.round((w1 / h1) * height)
  return `<img class="persona__img" src="${artSrc('expr-idle')}" srcset="${artSrcset('expr-idle')}" sizes="${width}px" width="${width}" height="${height}" alt="" loading="lazy" decoding="async" />`
}

export const artSrc = (name: Art, scale: 1 | 2 | 3 = 1): string => `/yeoul/${name}@${scale}x.webp`

/** 폭 서술자 srcset. 브라우저가 표시 폭과 화면 배율에 맞는 파일을 고른다. */
export function artSrcset(name: Art): string {
  const [w1, , w2, w3] = ART[name] as readonly number[]
  return [`${artSrc(name, 1)} ${w1}w`, `${artSrc(name, 2)} ${w2}w`, w3 ? `${artSrc(name, 3)} ${w3}w` : ''].filter(Boolean).join(', ')
}

export interface ArtOptions {
  /** 표시 높이(CSS px). 폭은 그림 비율로 정한다 */
  height: number
  alt?: string
  cls?: string
  /** 첫 화면의 히어로·헤더만 true */
  priority?: boolean
  /** 상태에 따라 표정을 바꾸는 전신 그림이면 평소 그림 이름 */
  stage?: boolean
}

/** 여울이 그림 한 장. width/height를 늘 적고, 첫 화면 밖은 lazy. */
export function art(name: Art, { height, alt = '', cls = '', priority = false, stage = false }: ArtOptions): string {
  // 밤눈이나 산타 할아버지가 읽을 때는 여울이의 표정 그림(expr-*) 자리에 그 캐릭터를 그린다. 스티커와 헤더·히어로는 그대로다.
  const pose = POSE[character]
  if (pose && name.startsWith('expr-')) {
    const load = priority ? 'fetchpriority="high" decoding="sync"' : 'loading="lazy" decoding="async"'
    return `<img class="${cls}" ${poseImg(pose, height, `alt="${esc(alt.replaceAll('여울이', characterName()))}" ${load}`)} />`
  }
  const [w1, h1] = ART[name]
  const width = Math.round((w1 / h1) * height)
  const load = priority ? 'fetchpriority="high" decoding="sync"' : 'loading="lazy" decoding="async"'
  const hook = stage ? ` data-yeoul-stage="${name}"` : ''
  return `<img class="${cls}" src="${artSrc(name)}" srcset="${artSrcset(name)}" sizes="${width}px" width="${width}" height="${height}" alt="${esc(alt)}" ${load}${hook} />`
}

/* ── 아이콘 ──────────────────────────────────────────── */

const svg = (viewBox: string, body: string, cls = 'ico') =>
  `<svg class="${cls}" viewBox="${viewBox}" aria-hidden="true" focusable="false">${body}</svg>`

const STAR4 = 'M12 1c.9 6 4.1 9.600 11 11-6.900 1.400-10.100 5-11 11-.9-6-4.100-9.600-11-11 6.900-1.400 10.100-5 11-11z'
const STAR5 = 'M12 2.200l2.900 6.300 6.900.8-5.100 4.700 1.400 6.800-6.100-3.500-6.100 3.500 1.400-6.800-5.100-4.700 6.900-.8z'
const stroke = 'fill="none" stroke="currentColor" stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round"'

export const icon = {
  /** 대추야자: 갈색 타원 + 하이라이트 + 꼭지 */
  date: svg(
    '0 0 20 24',
    '<path d="M10 6c0-2 1-3.400 2.800-4" fill="none" stroke="#8a5a34" stroke-width="1.800" stroke-linecap="round"/><ellipse cx="10" cy="14.500" rx="6.200" ry="8.300" fill="#7a3d22"/><ellipse cx="10" cy="14.500" rx="6.200" ry="8.300" fill="none" stroke="#4a2212" stroke-width="1"/><path d="M7.200 10c-1.100 1.800-1.300 4-.8 6" fill="none" stroke="#e9b98a" stroke-width="1.500" stroke-linecap="round" opacity=".85"/>',
    'ico ico--date',
  ),
  star4: svg('0 0 24 24', `<path d="${STAR4}" fill="currentColor"/>`),
  star: svg('0 0 24 24', `<path d="${STAR5}" fill="currentColor" stroke="currentColor" stroke-width="1.600" stroke-linejoin="round"/>`),
  lock: svg(
    '0 0 24 24',
    '<path d="M7.500 11V8a4.500 4.500 0 019 0v3" fill="none" stroke="currentColor" stroke-width="2.400" stroke-linecap="round"/><rect x="4.500" y="10.500" width="15" height="11" rx="3.500" fill="currentColor"/>',
  ),
  share: svg('0 0 24 24', `<path d="M12 15V4m0 0L8 8m4-4l4 4M5 13v5a2 2 0 002 2h10a2 2 0 002-2v-5" ${stroke}/>`),
  chevron: svg('0 0 24 24', `<path d="M6 9l6 6 6-6" ${stroke}/>`, 'ico ico--chev'),
  next: svg('0 0 24 24', `<path d="M9 6l6 6-6 6" ${stroke}/>`),
  close: svg('0 0 24 24', `<path d="M6 6l12 12M18 6L6 18" ${stroke}/>`),
  back: svg('0 0 24 24', `<path d="M14 6l-6 6 6 6" ${stroke}/>`),
  menu: svg('0 0 24 24', `<path d="M5 7h14M5 12h14M5 17h14" ${stroke}/>`),
  gift: svg(
    '0 0 24 24',
    `<path d="M4 11h16v8a2 2 0 01-2 2H6a2 2 0 01-2-2zM3 7.500h18V11H3zM12 7.500V21M12 7.500C10.500 4 7 3.500 7 5.800c0 1.700 2.500 1.700 5 1.700zm0 0c1.500-3.500 5-4 5-1.700 0 1.700-2.500 1.700-5 1.700z" ${stroke}/>`,
  ),
  moon: svg('0 0 24 24', '<path d="M20 14.500A8.500 8.500 0 019.500 4a8.500 8.500 0 1010.500 10.500z" fill="currentColor"/>'),
  dune: svg('0 0 24 24', '<path d="M1 19c4-7 7-9 10-5 2-4 5-5 12 5z" fill="currentColor"/><circle cx="18" cy="6" r="2.500" fill="currentColor"/>'),
  lamp: svg(
    '0 0 24 24',
    '<path d="M9 3h6M12 3v2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M7.500 8.500C7.500 6.500 9.500 5 12 5s4.500 1.500 4.500 3.500V17a3 3 0 01-3 3h-3a3 3 0 01-3-3z" fill="currentColor"/>',
  ),
  compass: svg('0 0 24 24', '<circle cx="12" cy="12" r="10" fill="currentColor"/><path d="M15.500 8.500l-2 5-5 2 2-5z" fill="var(--c-cream)"/>'),
  drop: svg('0 0 24 24', '<path d="M12 2c4 5 7 8.500 7 12a7 7 0 01-14 0c0-3.500 3-7 7-12z" fill="currentColor"/>'),
}

/** 대추야자 배지. 글자는 숫자만, 읽기는 aria-label. round는 카드 오른쪽 위 원형. */
export function dateBadge(count: number | string = 1, cls = ''): string {
  return `<span class="date-badge ${cls}" role="img" aria-label="대추야자 ${count}알">${icon.date}<b aria-hidden="true">${count}</b></span>`
}

/* ── 밤사막 배경 ─────────────────────────────────────── */

const star5 = (x: number, y: number, size: number, cls = '') =>
  `<path class="${cls}" transform="translate(${x} ${y}) scale(${size / 24}) translate(-12 -12)" d="${STAR5}"/>`

/** 별자리 하나: 금색 선 + 마디마다 별. */
function constellation(points: Array<[number, number]>, order: number[]): string {
  const line = order.map((i) => points[i]!.join(',')).join(' ')
  return `<polyline points="${line}" fill="none" stroke="var(--c-constellation)" stroke-width="1.200" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="1 4"/>${points
    .map(([x, y], i) => star5(x, y, i % 3 === 0 ? 11 : 7))
    .join('')}`
}

/** 거의 검정에 가까운 남색 하늘 + 금색 별·별자리 선 + 언덕 실루엣 2겹. 반짝이는 별은 5개. */
export function skyBackdrop(): string {
  // 별자리는 이름표 양옆 띠에만, 반짝 별은 좌우 가장자리에만 둔다(말풍선·글자·버튼 옆에 붙지 않게)
  const left = constellation([[22, 108], [56, 90], [94, 104], [130, 88]], [0, 1, 2, 3])
  const right = constellation([[352, 92], [388, 108], [420, 86], [456, 112], [434, 134]], [0, 1, 2, 3, 4])
  const twinkles = [[14, 160], [470, 58], [466, 196], [6, 276], [472, 250]]
    .map(([x, y], i) => star5(x!, y!, i % 2 ? 9 : 12, `tw tw-${i}`))
    .join('')
  return `
    <svg class="sky__art" viewBox="0 0 480 300" preserveAspectRatio="xMidYMin meet" aria-hidden="true" focusable="false">
      <g fill="var(--c-gold)">${left}${right}${twinkles}</g>
    </svg>
    <svg class="sky__dunes" viewBox="0 0 900 150" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <path d="M0 70C90 34 190 20 290 42c70 16 120 44 200 40 120-6 190-66 410-52v120H0z" fill="var(--c-dune-2)"/>
      <path d="M0 112c130-34 250-34 380-8 90 18 170 20 260 2 100-20 180-22 260-6v50H0z" fill="var(--c-dune-1)"/>
    </svg>`
}

/* ── 헤더와 푸터 ─────────────────────────────────────── */

const MENU: Array<[string, string]> = [
  ['/', '처음으로'],
  ['/read.html?theme=new-year-2027', '2027 신년운세'],
  ['/read.html?theme=santa-gift', '산타 선물 확인서'],
  ['/read.html?theme=christmas-love', '이브 연애 일기예보'],
  ['/read.html?theme=natal', '타고난 사주'],
  ['/read.html?theme=love-2027', '2027 연애운'],
  ['/read.html?theme=money-work-2027', '2027 돈·일'],
  ['/compatibility.html', '궁합'],
]

function headerHtml(): string {
  return `
    <div class="bar">
      <button class="icon-btn" type="button" data-menu aria-label="메뉴" aria-expanded="false" aria-controls="site-menu">${icon.menu}</button>
      <a class="brand" href="/" aria-label="별사막 처음으로">별사막</a>
      <button class="icon-btn icon-btn--gift" type="button" data-open-sheet="login" aria-label="첫 풀이 무료권 받기">${icon.gift}</button>
    </div>
    <nav class="menu" id="site-menu" aria-label="주제" hidden>
      <ul>${MENU.map(([href, label], i) => `<li><a href="${href}">${label}${i ? dateBadge(1) : ''}</a></li>`).join('')}</ul>
    </nav>`
}

function wireMenu(header: Element): void {
  const button = header.querySelector<HTMLButtonElement>('[data-menu]')
  const menu = header.querySelector<HTMLElement>('.menu')
  if (!button || !menu) return
  const set = (open: boolean) => {
    menu.hidden = !open
    button.setAttribute('aria-expanded', String(open))
  }
  button.addEventListener('click', () => set(menu.hidden))
  document.addEventListener('click', (event) => {
    if (!menu.hidden && event.target instanceof Node && !menu.contains(event.target) && !button.contains(event.target)) set(false)
  })
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !menu.hidden) {
      set(false)
      button.focus()
    }
  })
}

export function footerHtml(): string {
  return `
    <svg class="site-footer__dune" viewBox="0 0 900 70" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <path d="M0 44C140 8 300 6 450 34s310 6 450-14v50H0z" fill="var(--c-void)"/>
    </svg>
    <div class="site-footer__body">
      <div class="col">
        <p class="site-footer__series">여담 시리즈</p>
        <p>사업자 정보 자리. yeodam.ai에 적힌 상호와 등록번호를 여기에 넣습니다.</p>
        <p class="site-footer__fine">별사막, 여울이가 읽어 주는 사주. byeolsamak.com</p>
      </div>
    </div>`
}

/** 배경·헤더·푸터를 꽂고, 헤더 가운데에 여울이를 앉힌다. HTML에는 빈 자리만 둔다. line은 이 화면에서 여울이가 평소에 하는 말. */
export function mountChrome(line: string): void {
  const sky = document.querySelector('.sky')
  if (sky && !sky.childElementCount) sky.innerHTML = skyBackdrop()
  const footer = document.querySelector('.site-footer')
  if (footer && !footer.childElementCount) footer.innerHTML = footerHtml()
  const header = document.querySelector('.site-header')
  if (header && !header.childElementCount) {
    header.innerHTML = headerHtml()
    wireMenu(header)
  }
  mountYeoul(header, line)
}
