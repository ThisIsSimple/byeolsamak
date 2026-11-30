import './styles.css'
import { startFlow } from './flow.js'
import { personFields, placeList, reuseButton, wirePerson, wireReuse } from './form.js'
import { wireSheetButtons } from './sheet.js'
import { themeArt, themeById } from './themes.js'
import { dateBadge, mountChrome } from './ui.js'

mountChrome('생년월일 여덟 자리만 넣어 줄래요?')

const theme = themeById(new URLSearchParams(location.search).get('theme'))
const form = document.querySelector('#birth')
const fields = document.querySelector('#fields')
const head = document.querySelector('#theme-head')

if (!theme || theme.id === 'compatibility' || !(form instanceof HTMLFormElement) || !fields || !head) {
  location.replace(theme?.id === 'compatibility' ? '/compatibility.html' : '/')
} else {
  document.title = `${theme.title} · 별사막`
  head.innerHTML = `
    <div class="theme-head tone-${theme.tone}" data-testid="theme-card">
      ${themeArt(theme, 96)}
      <div class="theme-head__text">
        <h1 class="theme-head__title">${theme.title}</h1>
        <p class="theme-head__sub">${theme.sub}</p>
        <p class="theme-head__price"><span>미리보기 무료</span><span>전체 ${dateBadge(1)} 990원</span></p>
      </div>
    </div>`
  fields.innerHTML = `
    ${reuseButton()}
    ${personFields()}
    ${placeList}
    <p class="form-error" data-form-error role="alert" hidden></p>`
  wirePerson(form)
  wireReuse(form)
  startFlow({ form, theme: () => theme.id })
}

wireSheetButtons()
