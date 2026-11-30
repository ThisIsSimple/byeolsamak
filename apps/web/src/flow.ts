/** 입력 → 기다림 → 결과. 세 페이지가 같은 흐름을 쓴다. */
import { postReading, readPerson } from './api.js'
import { fill, savePerson, validatePerson, type StoredPerson } from './form.js'
import { renderLoader, renderResult } from './render.js'
import type { ThemeId } from './themes.js'
import { mood } from './yeoul.js'

type Stage = 'form' | 'loading' | 'result'

export interface FlowConfig {
  form: HTMLFormElement
  theme: () => ThemeId
  /** 궁합이면 ['', 'b_'] */
  people?: string[]
  /** 틀린 칸이 있는 사람. false를 돌려주면 오류 문장을 적지 않고 그 사람 칸만 보여 준다 */
  onInvalid?: (prefix: string) => void
  quiet?: (prefix: string) => boolean
}

const MIN_WAIT_MS = 900
const wait = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms))

function setStage(stage: Stage): void {
  document.querySelectorAll<HTMLElement>('[data-stage]').forEach((el) => {
    el.hidden = el.dataset.stage !== stage
  })
  document.body.dataset.flow = stage
  if (stage !== 'result') document.querySelector('.page')?.classList.toggle('has-sticky', document.querySelector('[data-stage="form"] .sticky-cta') !== null)
  window.scrollTo(0, 0)
}

export function startFlow(config: FlowConfig): void {
  const { form } = config
  const people = config.people ?? ['']
  const loading = document.querySelector<HTMLElement>('#loading')
  const result = document.querySelector<HTMLElement>('#result')
  const errorBox = form.querySelector<HTMLElement>('[data-form-error]')
  if (!loading || !result) return
  let busy = false
  let preview = true

  const run = async () => {
    if (busy) return
    busy = true
    const theme = config.theme()
    const first = readPerson(form, people[0])
    const second = people.length === 2 ? readPerson(form, people[1]) : null
    // 둘 다 이름을 비우면 두 번째 사람은 "상대"로 부른다
    if (second && second.nickname === first.nickname) second.nickname = `${first.nickname === '손님' ? '' : first.nickname + '의 '}상대`
    const body = second ? { personA: first, personB: second, preview } : { person: first, preview }
    setStage('loading')
    mood('thinking')
    const stop = renderLoader(loading)
    try {
      const [payload] = await Promise.all([postReading(`/readings/${theme}`, body), wait(MIN_WAIT_MS)])
      stop()
      renderResult(result, payload, theme)
      history.pushState({ stage: 'result' }, '')
      setStage('result')
      mood('idle', '')
      mood('happy')
      result.querySelector<HTMLElement>('[data-summary]')?.focus({ preventScroll: true })
    } catch (caught) {
      stop()
      setStage('form')
      mood('idle', '')
      mood('sad')
      if (errorBox) {
        // 빈 상태·오류에는 잠든 여울이
        const fox = new Image(56, 62)
        fox.src = '/yeoul/sleep.svg'
        fox.alt = ''
        const text = document.createElement('span')
        text.textContent = `${caught instanceof Error ? caught.message : '풀이를 받지 못했어요.'} 잠시 뒤에 다시 눌러 주세요.`
        errorBox.replaceChildren(fox, text)
        errorBox.hidden = false
        errorBox.scrollIntoView({ block: 'center' })
      }
    } finally {
      busy = false
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault()
    if (errorBox) errorBox.hidden = true
    for (const prefix of people) {
      const bad = validatePerson(form, prefix, config.quiet?.(prefix) ?? false)
      if (bad) {
        config.onInvalid?.(prefix)
        bad.focus()
        return
      }
    }
    savePerson(form)
    void run()
  })

  window.addEventListener('popstate', () => {
    if (document.body.dataset.flow === 'result') setStage('form')
  })

  // 개발 서버에서만: ?demo=full 이면 본편(preview:false)을 바로 그린다. 프로덕션 번들에는 이 분기가 없다.
  if (import.meta.env.DEV && new URLSearchParams(location.search).get('demo') === 'full') {
    preview = false
    const sample: StoredPerson = { nickname: '윤민', gender: 'female', calendar: 'solar', leap: false, date: '19960514', time: '0930', unknown: false, place: '서울', longitude: '' }
    for (const prefix of people) {
      if (validatePerson(form, prefix, true)) fill(form, prefix ? { ...sample, nickname: '모래', gender: 'male', date: '19950315', time: '1430' } : sample, prefix)
    }
    void run()
  }
}
