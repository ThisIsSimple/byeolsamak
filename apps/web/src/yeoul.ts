/**
 * 상단 중앙 여울이. 헤더 가운데에 얼굴(face@*.webp)로 앉아 손님의 터치와 행동에 반응한다.
 * 그림은 생성 아트 한 장이고, 움직임은 그 이미지에 거는 CSS transform이다(styles.css의 "상단 중앙 여울이").
 * 상태가 바뀌면 화면에 있는 전신 그림(data-yeoul-stage)의 표정도 같이 바꾼다.
 * 다른 모듈은 mood('thinking'), line('…')으로 부른다. 상태 머신의 정본은 docs/design/concept/ANIMATION_CONCEPT.md.
 */
import { art, artSrc, artSrcset, type Art } from './ui.js'

export type Mood = 'idle' | 'tap' | 'listen' | 'thinking' | 'happy' | 'sad' | 'thanks'
export interface MoodDetail {
  mood?: Mood
  /** 잠깐 하는 말. 없으면 상태의 기본 문장, ''이면 말하지 않는다 */
  say?: string
  /** 이 화면에서 평소에 하는 말을 바꾼다 */
  line?: string
}

/** 우선순위: thinking > thanks > happy/sad > listen > tap > idle. 낮은 쪽은 높은 연출을 끊지 못한다. */
const RANK: Record<Mood, number> = { idle: 0, tap: 1, listen: 2, happy: 3, sad: 3, thanks: 4, thinking: 5 }
/** 한 번 하고 돌아오는 상태(ms). 여기 없는 상태(idle, listen, thinking)는 머문다. */
const BRIEF: Partial<Record<Mood, number>> = { tap: 800, happy: 2200, sad: 2200, thanks: 2000 }
const TAPS = ['으앗, 간지러워요!', '귀는 살짝만 만져 주세요!', '찌르면 별이 흩어져요!', '히히, 또 왔어요?']
const LINES: Partial<Record<Mood, string>> = {
  listen: '귀 기울여 볼게요…',
  thinking: '별을 잇고 있어요. 잠깐만요!',
  happy: '와, 이 별자리는 빛이 커요!',
  sad: '괜찮아요. 천천히 가도 돼요.',
  thanks: '헤헤, 제일 좋아하는 간식이에요.',
}
/** 상태별 전신 표정. 없는 상태는 그 자리의 평소 그림으로 돌아간다. */
const STAGE: Partial<Record<Mood, Art>> = {
  tap: 'expr-surprised-poke',
  listen: 'expr-guide',
  thinking: 'expr-thinking',
  happy: 'expr-result-good',
  sad: 'expr-result-soso',
  thanks: 'expr-thanks-dates',
}
const SAY_MS = 2600

/** 다른 모듈이 여울이에게 상태를 알린다. 여울이가 없는 페이지에서도 안전하다. */
export function mood(next: Mood, say?: string): void {
  window.dispatchEvent(new CustomEvent<MoodDetail>('yeoul:mood', { detail: { mood: next, say } }))
}

/** 평소에 하는 말(말풍선에 늘 떠 있는 한 줄)을 바꾼다. */
export function line(text: string): void {
  window.dispatchEvent(new CustomEvent<MoodDetail>('yeoul:mood', { detail: { line: text } }))
}

/** 화면의 전신 그림을 상태에 맞는 표정으로 바꾼다. 평소 그림은 data-yeoul-stage에 적혀 있다. */
function swapStage(next: Mood): void {
  document.querySelectorAll<HTMLImageElement>('img[data-yeoul-stage]').forEach((img) => {
    const base = img.dataset.yeoulStage as Art
    const name = STAGE[next] ?? base
    // 표정 그림은 원본이 작아서, 큰 자리(히어로)에서는 CSS가 조금 줄여 보여 준다
    img.toggleAttribute('data-swapped', name !== base)
    const src = artSrc(name)
    if (img.getAttribute('src') === src) return
    img.srcset = artSrcset(name)
    img.src = src
  })
}

/** 헤더 가운데에 여울이를 앉힌다. 페이지마다 한 번. */
export function mountYeoul(header: Element | null, defaultLine: string): void {
  if (!header || header.querySelector('.yeoul')) return
  const dock = document.createElement('div')
  dock.className = 'yeoul'
  dock.innerHTML = `
    <button class="yeoul__btn" type="button" aria-label="여울이 쓰다듬기" data-testid="yeoul" data-mood="idle">
      ${art('face', { height: 73, cls: 'yeoul__face', priority: true })}
      <span class="yeoul__orbit" aria-hidden="true"><i></i><i></i><i></i></span>
      <span class="yeoul__spark" aria-hidden="true"><i></i><i></i><i></i></span>
    </button>
    <span class="yeoul__name">여울이</span>
    <p class="yeoul__say" role="status" aria-live="polite" data-testid="yeoul-say"></p>`
  header.append(dock)
  const button = dock.querySelector<HTMLButtonElement>('.yeoul__btn')!
  const bubble = dock.querySelector<HTMLElement>('.yeoul__say')!

  /** 머무는 상태. 한 번짜리 연출이 끝나면 여기로 돌아온다. */
  let rest: Mood = 'idle'
  let shown: Mood = 'idle'
  let backTimer = 0
  let sayTimer = 0
  let base = defaultLine

  const show = (next: Mood) => {
    // 같은 연출을 다시 불러도 처음부터 돌게 한 번 비운다
    if (shown === next && BRIEF[next]) {
      button.dataset.mood = ''
      void button.offsetWidth
    }
    shown = next
    button.dataset.mood = next
    swapStage(next)
  }
  const write = (text: string, speaking: boolean) => {
    bubble.textContent = text
    bubble.hidden = text === ''
    // 스크롤해서 말풍선이 접힌 동안에도, 말하는 순간에는 잠깐 보인다
    bubble.classList.toggle('is-speaking', speaking && text !== '')
  }
  const speak = (text: string) => {
    window.clearTimeout(sayTimer)
    write(text || base, text !== '')
    if (text) sayTimer = window.setTimeout(() => write(base, false), SAY_MS)
  }
  const set = ({ mood: next, say, line: nextLine }: MoodDetail) => {
    if (nextLine !== undefined) {
      base = nextLine
      if (!bubble.classList.contains('is-speaking')) write(base, false)
    }
    if (!next) return
    const brief = BRIEF[next]
    if (!brief) {
      rest = next
      // 더 높은 한 번짜리 연출이 도는 중이면 끝난 뒤에 이 상태로 돌아온다
      if (BRIEF[shown] && RANK[shown] > RANK[next]) return
      window.clearTimeout(backTimer)
    } else {
      if (RANK[shown] > RANK[next]) {
        // 별을 읽는 중에 눌러도 귀만 살짝 움찔한다
        if (next === 'tap') {
          button.classList.remove('is-flick')
          void button.offsetWidth
          button.classList.add('is-flick')
        }
        return
      }
      window.clearTimeout(backTimer)
      backTimer = window.setTimeout(() => show(rest), brief)
    }
    show(next)
    const text = say ?? (next === 'tap' ? TAPS[Math.floor(Math.random() * TAPS.length)] : LINES[next])
    if (text !== undefined) speak(text)
  }

  write(base, false)
  window.addEventListener('yeoul:mood', (event) => set((event as CustomEvent<MoodDetail>).detail ?? {}))
  button.addEventListener('click', () => set({ mood: 'tap' }))

  // 입력칸에 들어오면 귀를 기울이고, 칸을 다 떠나면 돌아온다. 기다림 중에는 그 상태를 지킨다.
  const isField = (target: EventTarget | null): target is HTMLInputElement =>
    target instanceof HTMLInputElement && /^(text|tel|number|search|)$/.test(target.type) && target.form !== null
  document.addEventListener('focusin', (event) => {
    if (isField(event.target) && rest === 'idle') set({ mood: 'listen' })
  })
  document.addEventListener('focusout', (event) => {
    if (isField(event.target) && !isField(event.relatedTarget) && rest === 'listen') set({ mood: 'idle' })
  })
  // 생년월일 8자리가 채워지는 순간 한마디
  const full = new WeakSet<HTMLInputElement>()
  document.addEventListener('input', (event) => {
    const input = event.target
    if (!isField(input) || !/date$/.test(input.name)) return
    const done = input.value.replace(/\D/g, '').length === 8
    if (done && !full.has(input)) speak('좋아요! 이제 시간만요.')
    if (done) full.add(input)
    else full.delete(input)
  })

  // 스크롤하면 얼굴이 헤더 띠 안으로 작아지고 이름표와 말풍선이 접힌다
  const onScroll = () => header.classList.toggle('is-scrolled', window.scrollY > 24)
  window.addEventListener('scroll', onScroll, { passive: true })
  onScroll()

  // 표정 그림은 쓰기 전에 미리 받아 둔다(바꿀 때 깜빡이지 않게)
  const warm = () =>
    (Object.values(STAGE) as Art[]).forEach((name) => {
      const img = new Image()
      img.srcset = artSrcset(name)
      img.sizes = '120px'
      img.src = artSrc(name)
    })
  window.setTimeout(warm, 1500)
}
