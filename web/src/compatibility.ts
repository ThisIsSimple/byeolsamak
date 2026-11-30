import './styles.css'
import { postReading, readPerson, renderReading, wireCalendar } from './api.js'
import { personFields, placeList } from './person-fields.js'

const form = document.querySelector('#pair')
const fields = document.querySelector('#fields')
const error = document.querySelector('#error')
const result = document.querySelector('#result')

if (form instanceof HTMLFormElement && fields && error instanceof HTMLElement && result instanceof HTMLElement) {
  fields.innerHTML = personFields('', '첫 번째') + personFields('b_', '두 번째') + placeList
  wireCalendar(form)
  wireCalendar(form, 'b_')
  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    error.hidden = true
    try {
      const payload = await postReading('/api/v1/readings/compatibility', {
        personA: readPerson(form),
        personB: readPerson(form, 'b_'),
        preview: true,
      })
      result.hidden = false
      renderReading(result, payload)
      result.scrollIntoView({ behavior: 'smooth', block: 'start' })
    } catch (caught) {
      error.hidden = false
      error.textContent = caught instanceof Error ? caught.message : '풀이를 받지 못했어요.'
    }
  })
}
