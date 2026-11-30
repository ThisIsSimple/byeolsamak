/**
 * 상단 중앙 여울이. 헤더 가운데에 앉아 손님의 터치와 행동에 반응한다.
 * 상태는 data-mood 하나이고, 움직임은 전부 CSS(styles.css의 "상단 중앙 여울이")가 한다.
 * 어디서든 `window.dispatchEvent(new CustomEvent('yeoul:mood', { detail: { mood: 'happy' } }))`
 * 또는 아래 mood()로 부른다. 얼굴은 public/yeoul/*.svg(tools/make-yeoul.mjs)와 같은 좌표다.
 */
export type Mood = 'idle' | 'poke' | 'listen' | 'nod' | 'thinking' | 'happy' | 'sad' | 'date'
export interface MoodDetail {
  mood: Mood
  /** 말풍선 문장. 없으면 상태의 기본 문장, ''이면 말하지 않는다 */
  say?: string
}

/** 잠깐 하고 돌아오는 상태(ms). 여기 없는 상태는 다음 상태가 올 때까지 머문다. */
const BRIEF: Partial<Record<Mood, number>> = { poke: 900, nod: 900, happy: 2400, sad: 2600 }
const POKES = ['히히, 간지러워요', '별 보러 왔어요?', '귀는 살살요!', '꼬리는 비밀이에요', '오늘도 반가워요']
const LINES: Partial<Record<Mood, string>> = {
  listen: '듣고 있어요',
  nod: '좋아요!',
  thinking: '별을 잇는 중…',
  happy: '다 이었어요!',
  sad: '앗, 다시 해 볼까요?',
  date: '1알이면 돼요',
}
const SAY_MS = 1800

const F = 'var(--c-sand)'
const C = 'var(--c-sand-2)'
const D = 'var(--c-date)'
const E = 'var(--c-night)'
const G = 'var(--c-gold)'
const S4 = 'M0-7q1.300 5.700 7 7-5.700 1.300-7 7-1.300-5.700-7-7 5.700-1.300 7-7z'
const arc = (d: string, cls: string) => `<path class="${cls}" d="${d}" fill="none" stroke="${E}" stroke-width="2.800" stroke-linecap="round"/>`

const SVG = `<svg class="yeoul__svg" viewBox="22 2 156 156" aria-hidden="true" focusable="false">
<g id="tail"><path d="M126 150c30 6 52-7 49-33-1-13-19-14-22-3 3 13-8 20-27 19z" fill="${F}"/><path d="M175 117c-1-13-19-14-22-3 7-4 16-3 22 3z" fill="${D}"/></g>
<g id="body"><ellipse cx="100" cy="128" rx="35" ry="27" fill="${F}"/><ellipse cx="100" cy="135" rx="18" ry="15" fill="${C}"/><ellipse cx="84" cy="152" rx="10" ry="5.500" fill="#dcc597"/><ellipse cx="116" cy="152" rx="10" ry="5.500" fill="#dcc597"/></g>
<g class="y-head">
<g id="ears" stroke-linejoin="round"><g class="y-ear y-ear--l"><path d="M46 64L60 10l26 50z" fill="${F}" stroke="${F}" stroke-width="6"/><path d="M55 56l7-30 14 28z" fill="${D}" stroke="${D}" stroke-width="3" opacity=".55"/></g><g class="y-ear y-ear--r"><path d="M154 64L140 10l-26 50z" fill="${F}" stroke="${F}" stroke-width="6"/><path d="M145 56l-7-30-14 28z" fill="${D}" stroke="${D}" stroke-width="3" opacity=".55"/><polygon class="y-star" points="151,20 153.700,26.300 160.500,26.900 155.400,31.400 156.900,38.100 151,34.600 145.100,38.100 146.600,31.400 141.500,26.900 148.300,26.300" fill="${G}" stroke="${G}" stroke-width="2.200"/></g></g>
<ellipse cx="100" cy="80" rx="46" ry="40" fill="${F}"/><ellipse cx="100" cy="91" rx="22" ry="16" fill="${C}"/>
<circle cx="69" cy="90" r="6" fill="var(--c-ember)" opacity=".26"/><circle cx="131" cy="90" r="6" fill="var(--c-ember)" opacity=".26"/>
<g id="eyes"><g class="y-open"><circle cx="84" cy="76" r="5.400" fill="${E}"/><circle cx="116" cy="76" r="5.400" fill="${E}"/><circle cx="85.800" cy="74.200" r="1.700" fill="${G}"/><circle cx="117.800" cy="74.200" r="1.700" fill="${G}"/></g>${arc('M78 78q6-6 12 0M110 78q6-6 12 0', 'y-smile')}</g>
<ellipse cx="100" cy="85.500" rx="3.400" ry="2.500" fill="${D}"/><path class="y-mouth" d="M94 91.500c4 4.500 8 4.500 12 0" fill="none" stroke="${D}" stroke-width="2.400" stroke-linecap="round"/>
</g>
<g id="props">
<g class="y-orbit" fill="${G}"><path d="${S4}"/><path d="${S4}"/><path d="${S4}"/></g>
<g class="y-spark" fill="${G}"><path d="${S4}" transform="translate(36 46)"/><path d="${S4}" transform="translate(166 78) scale(.8)"/><path d="${S4}" transform="translate(32 112) scale(.65)"/></g>
<g class="y-date"><path d="M100 121c0-5 2-8 6-9" fill="none" stroke="${D}" stroke-width="2.600" stroke-linecap="round"/><ellipse cx="100" cy="135" rx="10" ry="14" fill="${D}"/><path d="M95.500 128c-2 4-2.500 8-1.500 12" fill="none" stroke="${F}" stroke-width="2.400" stroke-linecap="round" opacity=".7"/><circle cx="87" cy="139" r="6.500" fill="${C}"/><circle cx="113" cy="139" r="6.500" fill="${C}"/></g>
</g>
</svg>`

/** 다른 모듈이 여울이에게 상태를 알린다. 여울이가 없는 페이지에서도 안전하다. */
export function mood(next: Mood, say?: string): void {
  window.dispatchEvent(new CustomEvent<MoodDetail>('yeoul:mood', { detail: { mood: next, say } }))
}

/** 헤더 가운데에 여울이를 앉힌다. 페이지마다 한 번. */
export function mountYeoul(header: Element | null = document.querySelector('.site-header')): void {
  if (!header || header.querySelector('.yeoul')) return
  const dock = document.createElement('div')
  dock.className = 'yeoul'
  dock.innerHTML = `<button class="yeoul__btn" type="button" aria-label="여울이 쓰다듬기" data-testid="yeoul" data-mood="idle">${SVG}</button><p class="yeoul__say" role="status" aria-live="polite" data-testid="yeoul-say"></p>`
  header.append(dock)
  const button = dock.querySelector<HTMLButtonElement>('.yeoul__btn')!
  const bubble = dock.querySelector<HTMLElement>('.yeoul__say')!
  const still = window.matchMedia('(prefers-reduced-motion: reduce)')

  /** 머무는 상태. 잠깐 하는 상태가 끝나면 여기로 돌아온다. */
  let rest: Mood = 'idle'
  let backTimer = 0
  let sayTimer = 0

  const show = (next: Mood) => {
    // 같은 상태를 다시 눌러도 애니메이션이 처음부터 돌게 한 번 비운다
    if (button.dataset.mood === next && BRIEF[next]) {
      button.dataset.mood = ''
      void button.offsetWidth
    }
    button.dataset.mood = next
  }
  const speak = (text: string) => {
    window.clearTimeout(sayTimer)
    bubble.textContent = text
    bubble.classList.toggle('is-on', text !== '')
    if (text) sayTimer = window.setTimeout(() => bubble.classList.remove('is-on'), SAY_MS)
  }
  const set = ({ mood: next, say }: MoodDetail) => {
    window.clearTimeout(backTimer)
    const brief = BRIEF[next]
    if (brief) backTimer = window.setTimeout(() => show(rest), brief)
    else rest = next
    show(next)
    const line = say ?? (next === 'poke' ? POKES[Math.floor(Math.random() * POKES.length)] : LINES[next])
    if (line !== undefined) speak(line)
    else if (next === 'idle') speak('')
  }

  window.addEventListener('yeoul:mood', (event) => {
    const detail = (event as CustomEvent<MoodDetail>).detail
    if (detail?.mood) set(detail)
  })
  button.addEventListener('click', () => set({ mood: 'poke' }))

  // 입력칸에 들어오면 귀를 세우고, 칸을 다 떠나면 돌아온다. 기다림·결제 중에는 그 상태를 지킨다.
  const isField = (target: EventTarget | null): target is HTMLInputElement =>
    target instanceof HTMLInputElement && /^(text|tel|number|search|)$/.test(target.type) && target.form !== null
  document.addEventListener('focusin', (event) => {
    if (isField(event.target) && rest === 'idle') set({ mood: 'listen' })
  })
  document.addEventListener('focusout', (event) => {
    if (isField(event.target) && !isField(event.relatedTarget) && rest === 'listen') set({ mood: 'idle' })
  })
  // 생년월일 8자리가 채워지는 순간 끄덕
  const full = new WeakSet<HTMLInputElement>()
  document.addEventListener('input', (event) => {
    const input = event.target
    if (!isField(input) || !/date$/.test(input.name)) return
    const done = input.value.replace(/\D/g, '').length === 8
    if (done && !full.has(input)) set({ mood: 'nod' })
    if (done) full.add(input)
    else full.delete(input)
  })

  // 스크롤하면 작아진다
  const onScroll = () => header.classList.toggle('is-scrolled', window.scrollY > 24)
  window.addEventListener('scroll', onScroll, { passive: true })
  onScroll()

  // 3–6초마다 깜빡. 네 번에 한 번은 귀도 쫑긋. 움직임을 줄인 손님에게는 하지 않는다.
  const blink = () => {
    window.setTimeout(() => {
      if (!still.matches && !document.hidden) {
        button.classList.add('is-blink')
        button.classList.toggle('is-perk', Math.random() < 0.25)
        window.setTimeout(() => button.classList.remove('is-blink', 'is-perk'), 170)
      }
      blink()
    }, 3000 + Math.random() * 3000)
  }
  blink()
}
