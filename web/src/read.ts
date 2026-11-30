import './styles.css'
import { postReading, readPerson, renderReading, wireCalendar } from './api.js'
import { personFields, placeList } from './person-fields.js'

const THEME_TITLES: Record<string, string> = {
  'new-year-2027': '2027 신년운세',
  'christmas-love': '이브 연애 일기예보',
  natal: '타고난 사주',
  'money-work-2027': '2027 돈·일',
  'love-2027': '2027 연애운',
}

const theme = new URLSearchParams(location.search).get('theme') ?? ''
const title = THEME_TITLES[theme]
const heading = document.querySelector('#title')
const form = document.querySelector('#birth')
const fields = document.querySelector('#fields')
const error = document.querySelector('#error')
const result = document.querySelector('#result')

if (
  !title ||
  !(form instanceof HTMLFormElement) ||
  !fields ||
  !(error instanceof HTMLElement) ||
  !(result instanceof HTMLElement) ||
  !heading
) {
  location.replace('/')
} else {
  heading.textContent = `${title} 미리보기`
  document.title = `${title} · 별사막`
  fields.innerHTML = personFields() + placeList
  wireCalendar(form)
  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    error.hidden = true
    try {
      const person = readPerson(form)
      const payload = await postReading(`/api/v1/readings/${theme}`, { person, preview: true })
      result.hidden = false
      renderReading(result, payload)
      result.scrollIntoView({ behavior: 'smooth', block: 'start' })
    } catch (caught) {
      error.hidden = false
      error.textContent = caught instanceof Error ? caught.message : '풀이를 받지 못했어요.'
    }
  })
}
