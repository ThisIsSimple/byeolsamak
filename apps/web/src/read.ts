import { SCHEDULE_LABELS, TODAY_FORTUNE } from '@byeolsamak/contracts'
import './styles.css'
import { startFlow } from './flow.js'
import { personFields, placeList, reuseButton, wirePerson, wireReuse } from './form.js'
import { wireSheetButtons } from './sheet.js'
import { themeArt, themeById } from './themes.js'
import { CHARACTERS, characterThumb, dateBadge, isCharacter, mountChrome, type Character } from './ui.js'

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
  const today = theme.id === TODAY_FORTUNE.id
  const scheduleField = today ? `
    <fieldset class="schedule">
      <legend class="field__label">오늘 어떤 일이 있어요?</legend>
      <div class="schedule__choices">${Object.entries(SCHEDULE_LABELS).map(([id, label]) =>
        `<label class="chip"><input type="radio" name="schedule" value="${id}"${id === 'none' ? ' checked' : ''} /><span>${label}</span></label>`
      ).join('')}</div>
    </fieldset>` : ''
  // ?by=bamnuni 로 들어오면 밤눈이가 골라져 있다. 고른 값은 이번 풀이에만 쓰고 기억하지 않는다.
  // 산타 할아버지는 산타 선물 확인서 입력 화면에서만 고를 수 있고, 거기서는 처음부터 골라져 있다.
  const santaHere = theme.id === 'santa-gift'
  const choices = (Object.keys(CHARACTERS) as Character[]).filter((id) => id !== 'santa' || santaHere)
  const asked = new URLSearchParams(location.search).get('by')
  const initial: Character = isCharacter(asked) && choices.includes(asked) ? asked : santaHere ? 'santa' : 'yeoul'
  const personaField = `
    <fieldset class="persona" data-testid="persona">
      <legend class="field__label">누가 읽어 줄까요?</legend>
      <div class="persona__choices">${choices.map((id) => `
        <label class="persona__card">
          <input type="radio" name="persona" value="${id}"${id === initial ? ' checked' : ''} data-testid="persona-${id}" />
          <span class="persona__body">
            ${characterThumb(id, 56)}
            <span class="persona__text"><span class="persona__name">${CHARACTERS[id].name}</span><span class="persona__sub">${CHARACTERS[id].sub}</span></span>
          </span>
        </label>`).join('')}
      </div>
    </fieldset>`
  fields.innerHTML = `
    ${personaField}
    ${reuseButton()}
    ${personFields('', '손님', today)}
    ${scheduleField}
    ${placeList}
    <p class="form-error" data-form-error role="alert" hidden></p>`
  wirePerson(form)
  wireReuse(form)
  const picked = (): Character => {
    const value = new FormData(form).get('persona')
    return isCharacter(value) && choices.includes(value) ? value : 'yeoul'
  }
  const showName = () => document.querySelectorAll('[data-character-name]').forEach((el) => (el.textContent = CHARACTERS[picked()].name))
  form.addEventListener('change', (event) => {
    if (event.target instanceof HTMLInputElement && event.target.name === 'persona') showName()
  })
  showName()
  startFlow({ form, theme: () => theme.id, persona: picked })
}

wireSheetButtons()
