import './styles.css'
import type { Book, Catalog, Example } from './catalog.js'

function get<T extends HTMLElement>(id: string) { return document.getElementById(id) as T }
function element<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, cls?: string) {
  const node = document.createElement(tag)
  if (text !== undefined) node.textContent = text
  if (cls) node.className = cls
  return node
}
async function json<T>(url: string): Promise<T> {
  const response = await fetch(url)
  if (!response.ok) throw new Error('도감 자료를 불러오지 못했어요.')
  return response.json() as Promise<T>
}
const bookSelect = get<HTMLSelectElement>('book'), voiceSelect = get<HTMLSelectElement>('voice'), edition = get<HTMLSelectElement>('edition')
const panel = get('panel'), status = get('status')
let catalog: Catalog, current: Example | undefined, view = 'reading', generation = 0, partIndex = 0
const parts: Record<string, string> = { whole: '전체 풀이', opening: '여는 말과 총평', 'areas-a': '영역 풀이 · 앞부분', 'areas-b': '영역 풀이 · 뒷부분', months: '열두 달' }
const pretty = (value: unknown) => JSON.stringify(value, null, 2)
const currentBook = () => catalog.books.find(b => b.id === bookSelect.value)!
const currentVoice = () => catalog.characters.find(c => c.id === voiceSelect.value)!
function code(text: string) { const pre = element('pre'); pre.tabIndex = 0; pre.append(element('code', text)); return pre }
function block(title: string, value: string) {
  const section = element('section', undefined, 'code-block')
  section.append(element('h4', title), code(value))
  return section
}
function disclosure(title: string, text: string) {
  const details = element('details')
  details.append(element('summary', title), code(text))
  return details
}
function drawBooks(books: Book[]) {
  get('books').replaceChildren(...books.map(b => {
    const a = element('a', undefined, 'book')
    a.href = '?theme=' + b.id + '#studio'; a.dataset.book = b.id
    const cover = element('div', undefined, 'cover')
    const image = element('img'); image.src = '/art/' + b.art + '.webp'; image.alt = ''; image.loading = 'lazy'
    const corner = element('span', '✦', 'corner'); corner.setAttribute('aria-hidden', 'true')
    cover.append(element('span', b.topic, 'cover-tag'), image, corner)
    const info = element('div', undefined, 'book-info')
    info.append(element('h3', b.title), element('p', b.subtitle))
    a.append(cover, info); return a
  }))
}
async function drawCharacters() {
  const nodes = await Promise.all(catalog.characters.map(async c => {
    const example = await json<Example>(`/examples/today-fortune/${c.id}/full.json`)
    const portrait = element('span', undefined, 'portrait')
    if (c.id === 'yeoul') {
      const img = element('img'); img.src = '/art/face.webp'; img.alt = ''; portrait.append(img)
    } else { portrait.classList.add('stardust'); portrait.setAttribute('aria-hidden', 'true'); portrait.append(element('i', '✦')) }
    const a = element('a', undefined, 'character'); a.href = '?persona=' + c.id + '#studio'; a.dataset.persona = c.id
    const text = element('div')
    const response = example.response.reading
    text.append(element('h3', c.name), element('p', c.description), ...(c.id === 'yeoul' ? [] : [element('p', c.access)]), element('blockquote', '“' + ('action' in response ? response.action : '') + '”'), element('span', '이 목소리로 보기 →', 'text-link'))
    a.append(portrait, text); return a
  }))
  get('voices').replaceChildren(...nodes)
}
function selectFromURL() {
  const url = new URL(location.href)
  bookSelect.value = catalog.books.find(b => b.id === url.searchParams.get('theme'))?.id ?? catalog.books[0].id
  voiceSelect.value = catalog.characters.find(c => c.id === url.searchParams.get('persona'))?.id ?? catalog.characters[0].id
  edition.value = url.searchParams.get('edition') === 'preview' ? 'preview' : 'full'
}
function address() {
  const url = new URL(location.href)
  url.searchParams.set('theme', bookSelect.value); url.searchParams.set('persona', voiceSelect.value); url.searchParams.set('edition', edition.value)
  url.hash = 'studio'; return url
}
function pick() { history.pushState(null, '', address()); void load() }
function readingPanel(example: Example) {
  const r = example.response.reading
  const main = element('article', undefined, 'reading-paper')
  main.append(element('small', '가상 손님의 풀이 예시'), element('h4', 'intro' in r ? r.intro : r.line))
  if ('summary' in r) main.append(element('p', r.summary))
  if ('sections' in r && r.sections) {
    for (const s of r.sections) {
      const details = element('details'); details.append(element('summary', s.title), element('p', s.body))
      if ('basis' in s && s.basis) details.append(element('small', s.basis))
      if (s === r.sections[0]) details.open = true
      main.append(details)
    }
  } else if ('body' in r && r.body) main.append(element('p', r.body))
  main.append(element('p', 'basis' in r ? r.basis : r.factLine, 'basis'))
  panel.append(main, disclosure('API 응답 JSON 전체', pretty(example.response)))
}
function inputPanel(example: Example) {
  const book = currentBook()
  panel.append(element('h4', '필요한 입력'))
  const list = element('dl', undefined, 'fields')
  for (const f of book.fields) {
    const row = element('div'), label = element('dt', f.key), detail = element('dd')
    detail.append(element('b', f.required ? '필수' : '선택', f.required ? 'required' : 'optional'), document.createTextNode(f.label))
    row.append(label, detail); list.append(row)
  }
  panel.append(list, block('이 조합의 요청 JSON', pretty(example.input)))
}
function modelPanel(example: Example) {
  const chosen = example.calls[partIndex]
  if (example.calls.length > 1) {
    const label = element('label', '모델 호출 조각', 'part-select'), select = element('select')
    example.calls.forEach((c, i) => select.add(new Option(parts[c.part], String(i))))
    select.value = String(partIndex); select.onchange = () => { partIndex = Number(select.value); render(); panel.querySelector('select')?.focus() }
    label.append(select); panel.append(label)
  }
  if (view === 'prompt') {
    for (const m of chosen.messages) panel.append(block(m.role === 'system' ? '시스템 지시문' : '사용자 메시지 · 계산 근거와 작성 지시', m.content))
  } else {
    panel.append(element('p', '모델이 작성하는 JSON의 필드와 길이 조건이에요. 서버가 조립한 최종 결과는 풀이 예시의 API 응답에서 볼 수 있어요.', 'hint'), block('모델 응답 스키마', pretty(chosen.schema)))
  }
}
function render() {
  panel.replaceChildren()
  document.querySelectorAll<HTMLButtonElement>('[data-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === view)))
  if (!current) return
  if (view === 'reading') readingPanel(current)
  else if (view === 'input') inputPanel(current)
  else modelPanel(current)
}
async function load() {
  const pending = ++generation
  const b = currentBook(), c = currentVoice()
  partIndex = 0; current = undefined; render()
  get('combo').textContent = b.title + ' × ' + c.name
  get('route').textContent = 'POST /v1/readings/' + b.id
  get('provider').textContent = `설정 모델 · ${b.provider.toUpperCase()} / ${b.model}`
  status.textContent = '예시를 펼치는 중이에요.'
  try {
    const next = await json<Example>(`/examples/${b.id}/${c.id}/${edition.value}.json`)
    if (pending !== generation) return
    current = next; status.textContent = ''; render()
  } catch {
    if (pending !== generation) return
    status.replaceChildren('예시를 불러오지 못했어요. ', retry(() => void load()))
  }
}
function retry(fn: () => void) { const button = element('button', '다시 불러오기'); button.onclick = fn; return button }
async function init() {
  catalog = await json<Catalog>('/catalog.json')
  get('count').textContent = `테마·풀이 ${catalog.books.length}종　/　캐릭터 ${catalog.characters.length}명`
  drawBooks(catalog.books)
  catalog.books.forEach(b => bookSelect.add(new Option(b.title, b.id)))
  catalog.characters.forEach(c => voiceSelect.add(new Option(c.name, c.id)))
  selectFromURL()
  for (const s of [bookSelect, voiceSelect, edition]) s.onchange = pick
  document.addEventListener('click', e => {
    if (!(e.target instanceof Element)) return
    const link = e.target.closest<HTMLAnchorElement>('a[data-book],a[data-persona]')
    if (link && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) {
      e.preventDefault()
      if (link.dataset.book) bookSelect.value = link.dataset.book
      if (link.dataset.persona) voiceSelect.value = link.dataset.persona
      pick(); get('studio').scrollIntoView(); bookSelect.focus({ preventScroll: true })
    }
    const tab = e.target.closest<HTMLButtonElement>('[data-view]')
    if (tab) { view = tab.dataset.view!; render() }
  })
  window.addEventListener('popstate', () => { selectFromURL(); void load() })
  await Promise.all([drawCharacters(), load()])
  if (location.hash && ['#studio', '#characters', '#shelf'].includes(location.hash)) get(location.hash.slice(1)).scrollIntoView()
}
void init().catch(() => {
  get('voices').replaceChildren('도감 자료를 불러오지 못했어요. ', retry(() => location.reload()))
})
