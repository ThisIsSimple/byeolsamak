/**
 * 원국 표와 나에 대한 칩. 결과 카드(render.ts)와 만세력 페이지(manse.ts)가 같이 쓴다.
 * 값은 모두 응답의 계산 결과다(charts[].pillars의 오행·음양·십성·12운성, 또는 만세력 응답). 화면에서 간지를 만들지 않는다.
 */
import type { ChartView } from './api.js'
import { esc } from './ui.js'

export type Element = '목' | '화' | '토' | '금' | '수'
export const ELEMENTS: Element[] = ['목', '화', '토', '금', '수']
const ELEMENT_KEY: Record<Element, string> = { 목: 'wood', 화: 'fire', 토: 'earth', 금: 'metal', 수: 'water' }
const COLOR_WORD: Record<Element, string> = { 목: '푸른', 화: '붉은', 토: '노란', 금: '하얀', 수: '검은' }
const ANIMAL: Record<string, string> = {
  子: '쥐', 丑: '소', 寅: '호랑이', 卯: '토끼', 辰: '용', 巳: '뱀', 午: '말', 未: '양', 申: '원숭이', 酉: '닭', 戌: '개', 亥: '돼지',
}

export const elClass = (element: string): string => `el el--${ELEMENT_KEY[element as Element] ?? 'metal'}`

interface Char {
  hanja: string
  ko: string
  element: string
  yinYang: '양' | '음'
}

/** 표의 한 기둥. 만세력 응답이면 지장간·12신살·공망도 있다. */
export interface TableColumn {
  label: string
  pillar: {
    stem: Char
    branch: Char
    tenGodStem: string
    tenGodBranch: string
    stage: string
    hidden?: Array<{ hanja: string; ko: string; element: string; tenGod: string }>
    sinsal12?: string
    void?: boolean
  } | null
}

export interface TableOptions {
  /** 낱말을 눌러 용어 풀이를 여는 단추로 그린다(만세력 페이지). */
  terms?: boolean
  caption?: string
}

/** 결과 응답의 기둥 → 표의 칸. 예전 응답처럼 stem·branch·stage가 없으면 null. */
export function columnsOf(chart: ChartView): TableColumn[] | null {
  const order = [
    ['시주', chart.pillars.hour],
    ['일주', chart.pillars.day],
    ['월주', chart.pillars.month],
    ['연주', chart.pillars.year],
  ] as const
  const columns: TableColumn[] = []
  for (const [label, pillar] of order) {
    if (!pillar) {
      columns.push({ label, pillar: null })
      continue
    }
    if (!pillar.stem || !pillar.branch || !pillar.tenGod || !pillar.stage) return null
    columns.push({
      label,
      pillar: { stem: pillar.stem, branch: pillar.branch, tenGodStem: pillar.tenGod.stem, tenGodBranch: pillar.tenGod.branch, stage: pillar.stage },
    })
  }
  return columns
}

/** 나의 오행(일간), 일주 동물(일간 오행의 색 + 일지의 띠), 타고난 성향(월지의 십성). */
export function profileOf(chart: ChartView): { element: Element; stem: string; animal: string; nature: string } | null {
  const day = chart.pillars.day
  const month = chart.pillars.month
  if (!day.stem || !day.branch || !month.tenGod) return null
  const element = day.stem.element as Element
  return { element, stem: day.stem.hanja, animal: `${COLOR_WORD[element]} ${ANIMAL[day.branch.hanja] ?? ''}`.trim(), nature: month.tenGod.branch }
}

const term = (group: string, name: string, text: string, terms: boolean) =>
  terms ? `<button class="term" type="button" data-term="${esc(`${group}:${name}`)}">${text}</button>` : text

export function profileChips(profile: { element: Element; stem: string; animal: string; nature: string }, terms = false): string {
  return `
    <ul class="profile" aria-label="나에 대한 정보">
      <li><span class="profile__k">나의 오행</span><b class="profile__v">${term('element', profile.element, `<i class="${elClass(profile.element)} profile__dot" aria-hidden="true"></i>${profile.element} · <span lang="zh-Hant">${esc(profile.stem)}</span>`, terms)}</b></li>
      <li><span class="profile__k">일주 동물</span><b class="profile__v">${term('topic', '일주동물', esc(profile.animal), terms)}</b></li>
      <li><span class="profile__k">타고난 성향</span><b class="profile__v">${term('tengod', profile.nature, esc(profile.nature), terms)}</b></li>
    </ul>`
}

const sign = (yinYang: '양' | '음') => (yinYang === '양' ? '+' : '−')

/** 원국 표. 만세력 관례대로 왼쪽부터 시·일·월·연이다. */
export function natalTable(columns: TableColumn[], options: TableOptions = {}): string {
  const terms = options.terms === true
  const head = columns.map((column) => `<th scope="col">${column.label}</th>`).join('')
  const row = (label: string, cell: (pillar: NonNullable<TableColumn['pillar']>, column: TableColumn) => string, cls = '') =>
    `<tr class="${cls}"><th scope="row">${label}</th>${columns
      .map((column) => (column.pillar ? `<td>${cell(column.pillar, column)}</td>` : `<td class="natal__empty">${cls === 'natal__glyph-row' ? '<span>모름</span>' : ''}</td>`))
      .join('')}</tr>`
  const glyph = (char: Char, group: 'stem' | 'branch') =>
    `<span class="natal__glyph ${elClass(char.element)}">${term(group, char.hanja, `<b lang="zh-Hant">${esc(char.hanja)}</b><small>${esc(char.ko)}<i aria-label="${char.yinYang}">${sign(char.yinYang)}</i></small>`, terms)}</span>`
  const tenGod = (name: string) => (name === '일간' || name === '일원' ? `<span class="natal__me">나</span>` : term('tengod', name, esc(name), terms))
  const hasHidden = columns.some((column) => column.pillar?.hidden)
  const hasSinsal = columns.some((column) => column.pillar?.sinsal12)

  const rows = [
    row('십성', (pillar) => tenGod(pillar.tenGodStem), 'natal__god-row'),
    row('천간', (pillar) => glyph(pillar.stem, 'stem'), 'natal__glyph-row'),
    row('지지', (pillar) => `${glyph(pillar.branch, 'branch')}${pillar.void ? `<span class="natal__void">${term('topic', '공망', '공망', terms)}</span>` : ''}`, 'natal__glyph-row'),
    row('십성', (pillar) => tenGod(pillar.tenGodBranch), 'natal__god-row'),
    ...(hasHidden
      ? [
          row('지장간', (pillar) =>
            (pillar.hidden ?? [])
              .map((stem) => `<span class="natal__hidden ${elClass(stem.element)}" title="${esc(`${stem.ko} ${stem.tenGod}`)}" lang="zh-Hant">${esc(stem.hanja)}</span>`)
              .join(''),
          ),
        ]
      : []),
    row('12운성', (pillar) => term('stage', pillar.stage, esc(pillar.stage), terms)),
    ...(hasSinsal ? [row('12신살', (pillar) => (pillar.sinsal12 ? term('sinsal12', pillar.sinsal12, esc(pillar.sinsal12), terms) : ''))] : []),
  ]
  return `
    <table class="natal">
      ${options.caption ? `<caption class="sr-only">${esc(options.caption)}</caption>` : ''}
      <thead><tr><td></td>${head}</tr></thead>
      <tbody>${rows.join('')}</tbody>
    </table>`
}
