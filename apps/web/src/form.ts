/** 입력 카드: 랜딩, 입력 페이지, 궁합이 같은 칸을 쓴다. prefix는 궁합의 두 번째 사람('b_')을 구분한다. */
import { PLACE_NAMES } from '@byeolsamak/saju-engine/places'
import { THEMES, type ThemeId } from './themes.js'
import { esc, icon } from './ui.js'

const STORE_KEY = 'byeolsamak:lastPerson'

/**
 * 계산 엔진이 받는 가장 이른 생일(양력). 그 전은 표준시가 없던 때라 계산하지 않는다.
 * 정본은 packages/saju-engine의 SUPPORTED_RANGE.from이고, 화면은 엔진을 번들에 넣지 않으려고 값만 맞춰 둔다.
 */
const EARLIEST_SOLAR = 19080401
const EARLIEST_MESSAGE = '1908년 4월 1일부터의 생일만 볼 수 있어요.'

export interface StoredPerson {
  nickname: string
  gender: string
  calendar: string
  leap: boolean
  date: string
  time: string
  unknown: boolean
  place: string
  longitude: string
}

export function personFields(prefix = '', namePlaceholder = '손님', birthOnly = false): string {
  const id = (name: string) => `f-${prefix}${name}`
  const tid = (name: string) => (prefix ? '' : ` data-testid="${name}"`)
  const identityFields = birthOnly ? '' : `
      <div class="pf__row">
        <label class="field">
          <span class="field__label"><span data-character-name>여울이</span>가 부를 이름 <small>선택</small></span>
          <input class="input" name="${prefix}nickname"${tid('nickname')} maxlength="20" autocomplete="${prefix ? 'off' : 'nickname'}" placeholder="${namePlaceholder}" enterkeyhint="next" />
        </label>
        <div class="field">
          <span class="field__label" id="${id('gender')}">성별</span>
          <div class="seg" role="radiogroup" aria-labelledby="${id('gender')}" aria-describedby="${id('gender-error')}">
            <label${tid('gender-female')}><input type="radio" name="${prefix}gender" value="female" /><span>여성</span></label>
            <label${tid('gender-male')}><input type="radio" name="${prefix}gender" value="male" /><span>남성</span></label>
          </div>
        </div>
        <p class="field-error" id="${id('gender-error')}" data-error="gender" role="alert" hidden></p>
      </div>`
  return `
    <div class="pf" data-person="${prefix}">
      ${identityFields}
      <div class="pf__row">
        <label class="field">
          <span class="field__label">생년월일 <small>숫자 8자리</small></span>
          <input class="input input--num" name="${prefix}date"${tid('birth-date')} inputmode="numeric" autocomplete="off" placeholder="1996 · 05 · 14" maxlength="14" aria-describedby="${id('date-error')}" enterkeyhint="next" />
        </label>
        <div class="field">
          <span class="field__label" id="${id('calendar')}">달력</span>
          <div class="seg" role="radiogroup" aria-labelledby="${id('calendar')}">
            <label><input type="radio" name="${prefix}calendar" value="solar" checked /><span>양력</span></label>
            <label><input type="radio" name="${prefix}calendar" value="lunar" /><span>음력</span></label>
          </div>
        </div>
        <label class="leap" data-leap hidden><input type="checkbox" name="${prefix}leap" /><span>윤달에 태어났어요</span></label>
        <p class="field-error" id="${id('date-error')}" data-error="date" role="alert" hidden></p>
      </div>
      <div class="pf__row">
        <label class="field">
          <span class="field__label">태어난 시간 <small>숫자 4자리</small></span>
          <input class="input input--num" name="${prefix}time"${tid('birth-time')} inputmode="numeric" autocomplete="off" placeholder="09 : 30" maxlength="7" aria-describedby="${id('time-error')}" enterkeyhint="done" />
        </label>
        <div class="field">
          <span class="field__label" aria-hidden="true">&nbsp;</span>
          <label class="toggle"><input type="checkbox" name="${prefix}unknown" /><span>시간 모름</span></label>
        </div>
        <p class="field-error" id="${id('time-error')}" data-error="time" role="alert" hidden></p>
      </div>
      <details class="more">
        <summary><span>출생지 바꾸기</span><small>기본 서울</small>${icon.chevron}</summary>
        <div class="pf__row">
          <label class="field">
            <span class="field__label">출생지</span>
            <input class="input" name="${prefix}place" list="places" value="서울" placeholder="서울" autocomplete="off" />
          </label>
          <label class="field">
            <span class="field__label">경도 <small>선택</small></span>
            <input class="input input--num" name="${prefix}longitude" inputmode="decimal" placeholder="126.978" autocomplete="off" aria-describedby="${id('longitude-error')}" />
          </label>
          <p class="field-error" id="${id('longitude-error')}" data-error="longitude" role="alert" hidden></p>
        </div>
        <p class="more__note">출생지 경도로 진태양시를 맞춰요. 비워 두면 서울로 읽어요.</p>
      </details>
    </div>`
}

/** 출생지 자동 완성. 이름은 계산 패키지의 출생지 목록(시도 열일곱과 시군구)이고, 모두 서버가 경도를 찾는 이름이다. */
export const placeList = `
  <datalist id="places">${PLACE_NAMES.map((name) => `<option value="${name}"></option>`).join('')}</datalist>`

/** 주제 칩. 궁합은 화면이 달라서 링크다. */
export function themeChips(selected: ThemeId): string {
  const chips = THEMES.map((theme) =>
    (theme.id === 'compatibility' || theme.id === 'today-fortune')
      ? `<a class="chip chip--link" href="${theme.href}"><span>${theme.chip}</span></a>`
      : `<label class="chip"><input type="radio" name="theme" value="${theme.id}"${theme.id === selected ? ' checked' : ''} /><span>${theme.chip}</span></label>`,
  ).join('')
  return `<div class="chips" role="radiogroup" aria-label="볼 주제">${chips}</div>`
}

export function reuseButton(): string {
  return `<button class="reuse" type="button" data-reuse hidden>${icon.star4}<span></span></button>`
}

const digits = (value: string, max: number) => value.replace(/\D/g, '').slice(0, max)

export function formatDate(value: string): string {
  const d = digits(value, 8)
  return [d.slice(0, 4), d.slice(4, 6), d.slice(6, 8)].filter(Boolean).join(' · ')
}

export function formatTime(value: string): string {
  const d = digits(value, 4)
  return [d.slice(0, 2), d.slice(2, 4)].filter(Boolean).join(' : ')
}

function input(form: HTMLFormElement, name: string): HTMLInputElement | null {
  const el = form.elements.namedItem(name)
  return el instanceof HTMLInputElement ? el : null
}

function radio(form: HTMLFormElement, name: string): string {
  const el = form.elements.namedItem(name)
  return el instanceof RadioNodeList ? el.value : el instanceof HTMLInputElement ? el.value : ''
}

function setRadio(form: HTMLFormElement, name: string, value: string): void {
  form.querySelectorAll<HTMLInputElement>(`input[type=radio][name="${name}"]`).forEach((el) => {
    el.checked = el.value === value
  })
}

function scope(form: HTMLFormElement, prefix: string): HTMLElement {
  return form.querySelector<HTMLElement>(`[data-person="${prefix}"]`) ?? form
}

/** 자동 포맷, 모름 토글, 음력일 때만 윤달. */
export function wirePerson(form: HTMLFormElement, prefix = ''): void {
  const root = scope(form, prefix)
  const date = input(form, prefix + 'date')
  const time = input(form, prefix + 'time')
  const unknown = input(form, prefix + 'unknown')
  const leap = root.querySelector<HTMLElement>('[data-leap]')

  const sync = () => {
    const lunar = radio(form, prefix + 'calendar') === 'lunar'
    if (leap) leap.hidden = !lunar
    if (!lunar) {
      const box = input(form, prefix + 'leap')
      if (box) box.checked = false
    }
    if (time && unknown) {
      time.disabled = unknown.checked
      time.placeholder = unknown.checked ? '몰라도 괜찮아요' : '09 : 30'
      if (unknown.checked) {
        time.value = ''
        clearError(root, 'time', time)
      }
    }
  }

  date?.addEventListener('input', () => {
    date.value = formatDate(date.value)
    clearError(root, 'date', date)
    // 8자리를 다 치면 시간 칸으로 넘어간다
    if (digits(date.value, 8).length === 8 && document.activeElement === date && time && !time.disabled) time.focus()
  })
  time?.addEventListener('input', () => {
    time.value = formatTime(time.value)
    clearError(root, 'time', time)
  })
  input(form, prefix + 'longitude')?.addEventListener('input', (event) => {
    clearError(root, 'longitude', event.target as HTMLInputElement)
  })
  root.addEventListener('change', (event) => {
    if (event.target instanceof HTMLInputElement && event.target.name === prefix + 'gender') clearError(root, 'gender', root.querySelector<HTMLInputElement>(`input[name="${prefix}gender"]`))
    sync()
  })
  sync()
}

function showError(root: HTMLElement, key: string, field: HTMLInputElement | null, message: string): void {
  const slot = root.querySelector<HTMLElement>(`[data-error="${key}"]`)
  if (slot) {
    slot.textContent = message
    slot.hidden = false
  }
  field?.setAttribute('aria-invalid', 'true')
}

function clearError(root: HTMLElement, key: string, field: HTMLInputElement | null): void {
  const slot = root.querySelector<HTMLElement>(`[data-error="${key}"]`)
  if (slot) slot.hidden = true
  field?.removeAttribute('aria-invalid')
}

/** 칸 옆에 오류 문장을 적는다. 처음 틀린 칸을 돌려준다. */
export function validatePerson(form: HTMLFormElement, prefix = '', quiet = false): HTMLInputElement | null {
  const root = scope(form, prefix)
  let first: HTMLInputElement | null = null
  const fail = (key: string, field: HTMLInputElement | null, message: string) => {
    if (!quiet) showError(root, key, field, message)
    first ??= field
  }

  // 성별은 기본값이 없다. 대운 방향이 성별로 갈리므로 꼭 골라야 한다.
  const genderBox = root.querySelector<HTMLInputElement>(`input[name="${prefix}gender"]`)
  if (genderBox && !radio(form, prefix + 'gender')) fail('gender', genderBox, '성별을 골라 주세요')
  else if (!quiet) clearError(root, 'gender', genderBox)

  const date = input(form, prefix + 'date')
  const d = digits(date?.value ?? '', 8)
  const lunar = radio(form, prefix + 'calendar') === 'lunar'
  if (d.length !== 8) {
    fail('date', date, '생년월일을 숫자 8자리로 적어 주세요. 예: 19960514')
  } else {
    const [y, m, day] = [Number(d.slice(0, 4)), Number(d.slice(4, 6)), Number(d.slice(6, 8))]
    const real = new Date(Date.UTC(y, m - 1, day))
    const solarOk = real.getUTCFullYear() === y && real.getUTCMonth() === m - 1 && real.getUTCDate() === day
    const lunarOk = m >= 1 && m <= 12 && day >= 1 && day <= 30
    const thisYear = new Date().getFullYear()
    // 음력은 양력으로 바꿔야 정확한 경계를 알 수 있어 해만 본다. 1908년 초의 음력 생일은 서버가 가른다.
    if (y > thisYear) fail('date', date, `태어난 해는 ${thisYear}년까지만 적을 수 있어요.`)
    else if (lunar ? y < Math.floor(EARLIEST_SOLAR / 10000) : Number(d) < EARLIEST_SOLAR) fail('date', date, EARLIEST_MESSAGE)
    else if (lunar ? !lunarOk : !solarOk) fail('date', date, '달력에 없는 날짜예요. 한 번만 다시 봐 주세요.')
    else if (!quiet) clearError(root, 'date', date)
  }

  const time = input(form, prefix + 'time')
  const unknown = input(form, prefix + 'unknown')?.checked === true
  if (!unknown) {
    const t = digits(time?.value ?? '', 4)
    if (t.length !== 4) fail('time', time, '시간을 숫자 4자리로 적거나 ‘모름’을 눌러 주세요. 예: 0930')
    else if (Number(t.slice(0, 2)) > 23 || Number(t.slice(2, 4)) > 59) fail('time', time, '없는 시간이에요. 00:00부터 23:59 사이로 적어 주세요.')
    else if (!quiet) clearError(root, 'time', time)
  }

  const lon = input(form, prefix + 'longitude')
  const lonRaw = lon?.value.trim() ?? ''
  if (lonRaw && !(Number.isFinite(Number(lonRaw)) && Math.abs(Number(lonRaw)) <= 180)) {
    fail('longitude', lon, '경도는 숫자로 적어 주세요. 예: 126.978')
    if (!quiet) root.querySelector<HTMLDetailsElement>('details.more')?.setAttribute('open', '')
  }
  return first
}

export function hasAnyInput(form: HTMLFormElement, prefix = ''): boolean {
  return Boolean(input(form, prefix + 'date')?.value || input(form, prefix + 'time')?.value || input(form, prefix + 'nickname')?.value || radio(form, prefix + 'gender'))
}

export function snapshot(form: HTMLFormElement, prefix = ''): StoredPerson {
  return {
    nickname: input(form, prefix + 'nickname')?.value.trim() ?? '',
    gender: radio(form, prefix + 'gender'),
    calendar: radio(form, prefix + 'calendar'),
    leap: input(form, prefix + 'leap')?.checked === true,
    date: digits(input(form, prefix + 'date')?.value ?? '', 8),
    time: input(form, prefix + 'unknown')?.checked ? '' : digits(input(form, prefix + 'time')?.value ?? '', 4),
    unknown: input(form, prefix + 'unknown')?.checked === true,
    place: input(form, prefix + 'place')?.value.trim() ?? '',
    longitude: input(form, prefix + 'longitude')?.value.trim() ?? '',
  }
}

export function fill(form: HTMLFormElement, person: StoredPerson, prefix = ''): void {
  const set = (name: string, value: string) => {
    const el = input(form, prefix + name)
    if (el) el.value = value
  }
  const check = (name: string, value: boolean) => {
    const el = input(form, prefix + name)
    if (el) el.checked = value
  }
  set('nickname', person.nickname)
  setRadio(form, prefix + 'gender', person.gender)
  setRadio(form, prefix + 'calendar', person.calendar === 'lunar' ? 'lunar' : 'solar')
  check('leap', person.leap)
  set('date', formatDate(person.date))
  set('time', formatTime(person.time))
  check('unknown', person.unknown)
  set('place', person.place || '서울')
  set('longitude', person.longitude)
  scope(form, prefix).dispatchEvent(new Event('change', { bubbles: true }))
}

export function savePerson(form: HTMLFormElement): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(snapshot(form)))
  } catch {
    /* 사생활 보호 모드에서는 저장하지 않는다 */
  }
}

export function loadPerson(): StoredPerson | null {
  try {
    const raw = localStorage.getItem(STORE_KEY)
    if (!raw) return null
    const person = JSON.parse(raw) as StoredPerson
    return typeof person?.date === 'string' && person.date.length === 8 && /^(female|male)$/.test(person.gender) ? person : null
  } catch {
    return null
  }
}

/** 지난 입력을 채워 두고 "○○님 정보로 바로 보기" 버튼을 켠다. */
export function wireReuse(form: HTMLFormElement): void {
  const saved = loadPerson()
  const button = form.querySelector<HTMLButtonElement>('[data-reuse]')
  if (!saved) return
  fill(form, saved)
  if (!button) return
  const label = button.querySelector('span')
  if (label) label.innerHTML = saved.nickname ? `<b>${esc(saved.nickname)}</b>님 정보로 바로 보기` : '지난번 생일로 바로 보기'
  button.hidden = false
  button.addEventListener('click', () => {
    fill(form, saved)
    form.requestSubmit()
  })
}
