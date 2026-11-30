/** 결제 시트. UI 상태만 있다. 토스도 로그인도 부르지 않는다. */
import { dateBadge, icon } from './ui.js'
import { mood } from './yeoul.js'

let closeCurrent: (() => void) | null = null

export function openPaySheet(mode: 'pay' | 'login' = 'pay', opener?: HTMLElement | null): void {
  closeCurrent?.()
  const root = document.createElement('div')
  root.className = 'sheet-root'
  const title = mode === 'pay' ? '대추야자 1알로 전체 풀이 열기' : '로그인하면 첫 풀이는 무료예요'
  root.innerHTML = `
    <div class="sheet-backdrop" data-close></div>
    <div class="sheet on-card" role="dialog" aria-modal="true" aria-labelledby="sheet-title" data-testid="pay-sheet" tabindex="-1">
      <button class="sheet__close" type="button" data-close aria-label="닫기">${icon.close}</button>
      <img class="sheet__yeoul" src="/yeoul/date.svg" alt="대추야자를 든 여울이" width="200" height="220" />
      <h2 class="sheet__title display" id="sheet-title">${title}</h2>
      <dl class="sheet__rows">
        <div><dt>내 대추야자</dt><dd>${dateBadge(0, 'date-badge--on-sand')}</dd></div>
        <div><dt>대추야자 1알</dt><dd><b>990원</b></dd></div>
        <div><dt>전체 풀이 한 번</dt><dd>${dateBadge(1, 'date-badge--on-sand')}</dd></div>
      </dl>
      <div class="sheet__free">
        <span class="sheet__free-text"><b class="display">로그인하면 첫 풀이 무료</b><small>대추야자 1알을 드려요. 30일 안에 쓰면 돼요.</small></span>
        ${icon.date}
      </div>
      <ul class="sheet__logins" aria-label="로그인 방법 (준비 중)">
        <li><button class="btn" type="button" disabled>카카오</button></li>
        <li><button class="btn" type="button" disabled>구글</button></li>
        <li><button class="btn" type="button" disabled>애플</button></li>
        <li><button class="btn" type="button" disabled>토스</button></li>
      </ul>
      <button class="btn btn--cta" type="button" disabled>곧 열려요</button>
      <p class="sheet__note">로그인과 결제는 준비 중이에요. 지금은 미리보기까지 볼 수 있어요.</p>
    </div>`
  document.body.append(root)
  mood('date')

  const sheet = root.querySelector<HTMLElement>('.sheet')
  const closeButton = root.querySelector<HTMLButtonElement>('.sheet__close')
  const html = document.documentElement
  const scrollbar = window.innerWidth - html.clientWidth
  html.style.overflow = 'hidden'
  if (scrollbar > 0) html.style.paddingRight = `${scrollbar}px`

  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') close()
    // 시트 안에서 포커스가 돈다
    if (event.key === 'Tab' && sheet) {
      const items = [...sheet.querySelectorAll<HTMLElement>('button:not(:disabled), a[href]')]
      const first = items[0]
      const last = items[items.length - 1]
      if (!first || !last) return
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
  }
  const close = () => {
    document.removeEventListener('keydown', onKey)
    html.style.overflow = ''
    html.style.paddingRight = ''
    root.remove()
    closeCurrent = null
    mood('idle')
    opener?.focus()
  }
  closeCurrent = close
  document.addEventListener('keydown', onKey)
  root.querySelectorAll('[data-close]').forEach((el) => el.addEventListener('click', close))
  closeButton?.focus()
}

/** 헤더의 로그인, 무료권 티켓처럼 HTML에 미리 있는 버튼을 시트에 잇는다. */
export function wireSheetButtons(scope: ParentNode = document): void {
  scope.querySelectorAll<HTMLElement>('[data-open-sheet]').forEach((el) => {
    el.addEventListener('click', () => openPaySheet(el.dataset.openSheet === 'login' ? 'login' : 'pay', el))
  })
}
