/** 입력 → 기다림 → 결과. 세 페이지가 같은 흐름을 쓴다. */
import type { PairRelationship } from '@byeolsamak/contracts'
import { ReadingRequestError, postReading, postTodayFortune, readBirth, readPerson } from './api.js'
import { fill, savePerson, validatePerson, type StoredPerson } from './form.js'
import { renderLoader, renderResult, renderTodayResult } from './render.js'
import type { ThemeId } from './themes.js'
import { art, isCharacter, setCharacter, type Character } from './ui.js'
import { line, mood } from './yeoul.js'

type Stage = 'form' | 'loading' | 'result'

export interface FlowConfig {
  form: HTMLFormElement
  theme: () => ThemeId
  /** 궁합이면 ['', 'b_'] */
  people?: string[]
  /** 틀린 칸이 있는 사람. false를 돌려주면 오류 문장을 적지 않고 그 사람 칸만 보여 준다 */
  onInvalid?: (prefix: string) => void
  quiet?: (prefix: string) => boolean
  /** 읽어 줄 캐릭터를 고르는 화면이면 고른 값. 없으면 persona를 보내지 않는다(Worker가 여울이로 맞춘다). */
  persona?: () => Character
  /** 궁합에서 손님이 고른 두 사람의 사이. 고르지 않았으면 undefined이고 보내지 않는다. */
  relationship?: () => PairRelationship | undefined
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
  const formLine = document.querySelector<HTMLElement>('.yeoul__say')?.textContent ?? ''

  const run = async () => {
    if (busy) return
    busy = true
    const theme = config.theme()
    let stop = () => {}
    // 입력을 읽는 것도 try 안에 둔다. 밖에서 던지면 busy가 풀리지 않아 버튼이 다시 눌리지 않는다.
    try {
      const persona = config.persona?.()
      if (persona !== undefined && isCharacter(persona)) setCharacter(persona)
      const personaField = persona === undefined ? {} : { persona }
      setStage('loading')
      line('별을 잇고 있어요. 잠깐만요!')
      mood('thinking')
      stop = renderLoader(loading)
      let bright = true
      if (theme === 'today-fortune') {
        const schedule = new FormData(form).get('schedule') ?? 'none'
        const [payload] = await Promise.all([postTodayFortune({ person: readBirth(form), schedule, preview, ...personaField }), wait(MIN_WAIT_MS)])
        renderTodayResult(result, payload)
      } else {
        const first = readPerson(form, people[0])
        const second = people.length === 2 ? readPerson(form, people[1]) : null
        // 둘 다 이름을 비우면 두 번째 사람은 "상대"로 부른다
        if (second && second.nickname === first.nickname) second.nickname = `${first.nickname === '손님' ? '' : first.nickname + '의 '}상대`
        const relationship = second ? config.relationship?.() : undefined
        const body = second
          ? { personA: first, personB: second, preview, ...(relationship ? { relationship } : {}) }
          : { person: first, preview, ...personaField }
        const [payload] = await Promise.all([postReading(`/readings/${theme}`, body), wait(MIN_WAIT_MS)])
        bright = renderResult(result, payload, theme, second ? [first.nickname, second.nickname] : [first.nickname])
      }
      stop()
      history.pushState({ stage: 'result' }, '')
      setStage('result')
      // 밝은 결과면 깡충, 평범하면 다독임. 연출이 끝나면 다음 할 일을 한 줄로 안내한다.
      line(preview ? '전체 풀이는 대추야자 한 알이에요.' : '다 읽었어요. 천천히 봐요.')
      mood('idle')
      if (theme === 'today-fortune') mood('happy', '오늘 해볼 일을 골라 봤어요.')
      else mood(bright ? 'happy' : 'sad', bright ? undefined : '천천히 가도 되는 밤이에요.')
      result.querySelector<HTMLElement>('[data-summary]')?.focus({ preventScroll: true })
    } catch (caught) {
      stop()
      setStage('form')
      line(formLine)
      mood('idle')
      mood('sad', '별이 잠깐 구름에 가렸어요.')
      if (errorBox) {
        const text = document.createElement('span')
        // 요청 오류는 손님에게 보여 줄 문장을 들고 온다. 그 밖의 오류(화면 쪽 버그)는 내용을 보이지 않는다.
        text.textContent = caught instanceof ReadingRequestError ? caught.message : '풀이를 보여 주지 못했어요. 잠시 뒤에 다시 눌러 주세요.'
        errorBox.innerHTML = art('expr-result-soso', { height: 56 })
        errorBox.append(text)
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
        if (!config.quiet?.(prefix)) mood('listen', '빠진 칸만 채워 줄래요?')
        return
      }
    }
    if (config.theme() !== 'today-fortune') savePerson(form)
    void run()
  })

  window.addEventListener('popstate', () => {
    if (document.body.dataset.flow === 'result') {
      setStage('form')
      line(formLine)
    }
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
