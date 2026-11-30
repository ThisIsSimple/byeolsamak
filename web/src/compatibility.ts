import './styles.css'
import { startFlow } from './flow.js'
import { hasAnyInput, loadPerson, fill, personFields, placeList, wirePerson } from './form.js'
import { wireSheetButtons } from './sheet.js'
import { themeArt, themeById } from './themes.js'
import { dateBadge, mountChrome } from './ui.js'

mountChrome()

const theme = themeById('compatibility')
const form = document.querySelector('#pair')
const fields = document.querySelector('#fields')
const head = document.querySelector('#theme-head')

if (theme && form instanceof HTMLFormElement && fields && head) {
  head.innerHTML = `
    <div class="theme-head theme-card--${theme.tone} on-card" data-testid="theme-card">
      ${themeArt(theme)}
      <div class="theme-head__text">
        <h1 class="theme-head__title display">${theme.title}</h1>
        <p class="theme-head__sub">${theme.sub}. 두 사주를 섞지 않고 나란히 봐요.</p>
        <p class="theme-head__price">미리보기 무료 · 전체 ${dateBadge(1)}</p>
      </div>
    </div>`
  fields.innerHTML = `
    <div class="tabs" role="tablist" aria-label="누구의 생일인가요">
      <button class="tab" type="button" role="tab" id="tab-a" aria-controls="panel-a" aria-selected="true">나</button>
      <button class="tab" type="button" role="tab" id="tab-b" aria-controls="panel-b" aria-selected="false" tabindex="-1">상대</button>
    </div>
    <div class="ticket__tear" aria-hidden="true"></div>
    <div role="tabpanel" id="panel-a" aria-labelledby="tab-a">${personFields('')}</div>
    <div role="tabpanel" id="panel-b" aria-labelledby="tab-b" hidden>${personFields('b_', '상대')}</div>
    ${placeList}
    <p class="form-error" data-form-error role="alert" hidden></p>`

  const tabs = [...fields.querySelectorAll<HTMLButtonElement>('[role=tab]')]
  const submit = form.querySelector<HTMLButtonElement>('[data-testid=cta-preview]')
  let active = ''
  const show = (prefix: string, focus = false) => {
    active = prefix
    tabs.forEach((tab) => {
      const on = tab.id === (prefix ? 'tab-b' : 'tab-a')
      tab.setAttribute('aria-selected', String(on))
      tab.tabIndex = on ? 0 : -1
      const panel = document.getElementById(tab.getAttribute('aria-controls') ?? '')
      if (panel) panel.hidden = !on
      if (on && focus) tab.focus()
    })
    if (submit) submit.textContent = prefix || hasAnyInput(form, 'b_') ? '무료로 궁합 미리보기' : '다음: 상대 생일 넣기'
  }
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => show(index ? 'b_' : ''))
    tab.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') show(index ? '' : 'b_', true)
    })
  })

  wirePerson(form)
  wirePerson(form, 'b_')
  const saved = loadPerson()
  if (saved) fill(form, saved)
  show('')

  startFlow({
    form,
    theme: () => 'compatibility',
    people: ['', 'b_'],
    // 상대 칸을 아직 열어 보지 않았으면 오류 문장 없이 상대 탭으로 넘긴다
    quiet: (prefix) => prefix === 'b_' && active === '' && !hasAnyInput(form, 'b_'),
    onInvalid: (prefix) => show(prefix),
  })
}

wireSheetButtons()
