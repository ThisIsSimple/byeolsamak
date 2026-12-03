/**
 * 만세력 페이지. 생일을 받아 POST /v1/manse의 계산 결과를 그린다. 모델 풀이는 없다(무료).
 * 낱말(십성, 12운성, 12신살, 관계, 신살, 오행)을 누르면 GET /v1/glossary의 용어 풀이가 시트로 열린다.
 */
import './styles.css'
import type { ManseView } from '@byeolsamak/contracts'
import { ReadingRequestError, getGlossary, postManse, readPerson, type ManseResponse } from './api.js'
import { elClass, natalTable, profileChips, type Element as FiveElement, type TableColumn } from './chart-table.js'
import { personFields, placeList, reuseButton, savePerson, validatePerson, wirePerson, wireReuse } from './form.js'
import { wireSheetButtons } from './sheet.js'
import { art, esc, icon, mountChrome } from './ui.js'
import { line, mood } from './yeoul.js'

mountChrome('만세력을 펼쳐 볼까요?')

const form = document.querySelector('#birth')
const fields = document.querySelector('#fields')
const head = document.querySelector('#theme-head')
const result = document.querySelector<HTMLElement>('#result')
const loading = document.querySelector<HTMLElement>('#loading')

const POSITION_KO: Record<string, string> = { year: '연', month: '월', day: '일', hour: '시' }
const GROUP_ORDER = ['비겁', '식상', '재성', '관성', '인성'] as const

/** 손님 기기의 오늘(한국 날짜). 세운 열 해와 월운 열두 달의 기준이다. */
function koreanToday(): string {
  return new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10)
}

const term = (group: string, name: string, text = esc(name)) =>
  `<button class="term" type="button" data-term="${esc(`${group}:${name}`)}">${text}</button>`

function columns(manse: ManseView): TableColumn[] {
  const order = [
    ['시주', manse.pillars.hour],
    ['일주', manse.pillars.day],
    ['월주', manse.pillars.month],
    ['연주', manse.pillars.year],
  ] as const
  return order.map(([label, pillar]) => ({
    label,
    pillar: pillar
      ? {
          stem: pillar.stem,
          branch: pillar.branch,
          tenGodStem: pillar.stem.tenGod,
          tenGodBranch: pillar.branch.tenGod,
          stage: pillar.stage,
          hidden: pillar.hiddenStems,
          sinsal12: pillar.sinsal12,
          void: pillar.void,
        }
      : null,
  }))
}

const where = (positions: string[]) => positions.map((position) => `${POSITION_KO[position] ?? position}`).join('·')

function relationsCard(manse: ManseView): string {
  if (manse.relations.length === 0) {
    return paper('합·충·형·파·해', icon.compass, '<p class="paper__body">원국 안에서 서로 합하거나 부딪치는 글자가 없어요. 기운이 각자 자리에서 조용히 움직이는 사주예요.</p>')
  }
  const items = manse.relations
    .map(
      (relation) => `
        <li class="rel rel--${relation.kind === '충' || relation.kind === '천간충' || relation.kind === '형' || relation.kind === '파' || relation.kind === '해' || relation.kind === '원진' ? 'clash' : 'join'}">
          <span class="rel__kind">${term('relation', relation.kind)}</span>
          <span class="rel__chars" lang="zh-Hant">${esc(relation.chars.join(''))}${relation.element ? `<small class="${elClass(relation.element)} rel__el">${relation.element}</small>` : ''}</span>
          <span class="rel__where">${where(relation.positions)}${relation.layer === 'stem' ? '간' : '지'}</span>
          <span class="rel__rule">${esc(relation.rule)}</span>
        </li>`,
    )
    .join('')
  return paper('합·충·형·파·해', icon.compass, `<ul class="rels">${items}</ul>`, `글자끼리 만나 묶이거나 부딪치는 자리예요. 낱말을 누르면 뜻이 열려요.`)
}

function sinsalCard(manse: ManseView): string {
  if (manse.sinsal.length === 0) return ''
  const items = manse.sinsal
    .map(
      (mark) => `
        <li class="mark">
          <span class="mark__name">${term('sinsal', mark.name)}</span>
          <span class="mark__where">${POSITION_KO[mark.position]}${mark.layer === 'stem' ? '간' : mark.layer === 'branch' ? '지' : '주'} <b lang="zh-Hant">${esc(mark.hanja)}</b></span>
          <span class="mark__basis">${esc(mark.basis)}</span>
        </li>`,
    )
    .join('')
  return paper('신살과 길성', icon.star, `<ul class="marks">${items}</ul>`, '좋고 나쁨의 꼬리표가 아니라, 어떤 결이 도드라지는지 알려 주는 표시예요.')
}

function elementsCard(manse: ManseView): string {
  const bars = manse.elements
    .map(
      (item) => `
        <li class="ebar">
          <span class="ebar__k">${term('element', item.element, `<i class="${elClass(item.element)} bar__dot" aria-hidden="true"></i>${item.element}`)}<small>${item.group}</small></span>
          <span class="ebar__track"><span class="ebar__fill ${elClass(item.element)}" style="--w:${Math.min(100, item.ratio)}%"></span></span>
          <span class="ebar__v"><b>${item.count}</b> ${item.ratio}%</span>
          <span class="ebar__lv bar__lv--${item.level === '적당' ? 'ok' : item.level === '없음' || item.level === '부족' ? 'low' : 'high'}">${item.level}</span>
        </li>`,
    )
    .join('')
  const groups = GROUP_ORDER.map((group) => {
    const gods = manse.tenGods.filter((god) => god.group === group)
    const cells = gods.map((god) => `<li>${term('tengod', god.name)}<b>${god.count}</b></li>`).join('')
    return `<div class="gods__group"><span class="gods__name">${group}</span><ul>${cells}</ul></div>`
  }).join('')
  return `
    <section class="glass" aria-label="오행과 십성">
      <h2 class="glass__title">오행 분포</h2>
      <ul class="ebars">${bars}</ul>
      <h2 class="glass__title">십성 분포</h2>
      <div class="gods">${groups}</div>
    </section>`
}

function strengthCard(manse: ManseView): string {
  const { strength } = manse
  const zones = ['극신약', '신약', '중화', '신강', '극신강']
  const helps = strength.factors.filter((factor) => factor.helps)
  const drains = strength.factors.filter((factor) => !factor.helps && factor.weight > 0)
  const factor = (item: (typeof strength.factors)[number]) =>
    `<li><span lang="zh-Hant" class="${elClass(item.element)} chip-el">${esc(item.hanja)}</span>${POSITION_KO[item.position]}${item.layer === 'stem' ? '간' : '지'} · ${item.group}<b>${item.weight}</b></li>`
  return paper(
    '신강신약',
    icon.lamp,
    `
      <div class="strength" role="img" aria-label="${esc(`${strength.label}, ${strength.score}점`)}">
        <div class="strength__track">${zones.map((zone) => `<span class="${zone === strength.label ? 'is-on' : ''}">${zone}</span>`).join('')}</div>
        <span class="strength__marker" style="--x:${Math.max(0, Math.min(100, strength.score))}%"><b>${strength.score}</b></span>
      </div>
      <p class="paper__body">일간을 돕는 글자의 몫이 100 가운데 ${strength.score}라서 <b>${term('topic', '신강신약', strength.label)}</b>${strength.label === '중화' ? '로' : '으로'} 읽었어요. 이런 사주에는 <b>${strength.favorable.join('·')}</b>의 기운이 균형을 잡아 주고, <b>${strength.unfavorable.join('·')}</b>은 덜어 내는 편이 좋아요.</p>
      <details class="strength__why">
        <summary>어떤 글자를 셌나요</summary>
        <div class="strength__cols">
          <div><h3>돕는 글자</h3><ul>${helps.map(factor).join('') || '<li>없음</li>'}</ul></div>
          <div><h3>빼는 글자</h3><ul>${drains.map(factor).join('') || '<li>없음</li>'}</ul></div>
        </div>
      </details>`,
    '일간 자리를 뺀 일곱 글자(시간 모르면 다섯)를 자리마다 다른 무게로 셌어요.',
  )
}

type Luck = { hanja: string; ko: string; tenGodStem: string; tenGodBranch: string; stage: string }

function luckCell(cell: Luck, top: string, current: boolean): string {
  const stem = cell.hanja[0] ?? ''
  const branch = cell.hanja[1] ?? ''
  return `
    <li class="luck${current ? ' is-now' : ''}"${current ? ' aria-current="true"' : ''}>
      <span class="luck__top">${top}</span>
      <span class="luck__god">${esc(cell.tenGodStem)}</span>
      <b class="luck__glyph ${elClass(STEM_EL[stem] ?? '토')}" lang="zh-Hant">${esc(stem)}</b>
      <b class="luck__glyph ${elClass(BRANCH_EL[branch] ?? '토')}" lang="zh-Hant">${esc(branch)}</b>
      <span class="luck__god">${esc(cell.tenGodBranch)}</span>
      <span class="luck__stage">${esc(cell.stage)}</span>
    </li>`
}

const STEM_EL: Record<string, FiveElement> = { 甲: '목', 乙: '목', 丙: '화', 丁: '화', 戊: '토', 己: '토', 庚: '금', 辛: '금', 壬: '수', 癸: '수' }
const BRANCH_EL: Record<string, FiveElement> = { 子: '수', 丑: '토', 寅: '목', 卯: '목', 辰: '토', 巳: '화', 午: '화', 未: '토', 申: '금', 酉: '금', 戌: '토', 亥: '수' }

function luckCard(manse: ManseView, on: string): string {
  const year = Number(on.slice(0, 4))
  const month = Number(on.slice(5, 7))
  const daeun = manse.daeun.pillars.map((cell) => luckCell(cell, `${cell.age}세`, false)).join('')
  const seun = manse.seun.map((cell) => luckCell(cell, `${cell.year}`, cell.year === year)).join('')
  // 절월은 절기에서 바뀐다. 기기 날짜의 달과 같은 칸을 표시만 한다(절기 전후 며칠은 앞 칸일 수 있다).
  const wolun = manse.wolun.months.map((cell) => luckCell(cell, `${cell.month}월`, cell.month === month)).join('')
  return `
    <section class="glass" aria-label="운의 흐름">
      <h2 class="glass__title">${term('topic', '대운', '대운')}<small>${manse.daeun.label} · ${manse.daeun.startAge}세 시작</small></h2>
      <ol class="lucks">${daeun}</ol>
      <h2 class="glass__title">${term('topic', '세운', '세운')}<small>해마다 오는 운</small></h2>
      <ol class="lucks">${seun}</ol>
      <h2 class="glass__title">${term('topic', '월운', '월운')}<small>${manse.wolun.year}년 절월</small></h2>
      <ol class="lucks">${wolun}</ol>
    </section>`
}

function paper(title: string, iconSvg: string, body: string, basis?: string): string {
  return `
    <article class="paper">
      <h2 class="paper__title"><span class="paper__icon">${iconSvg}</span>${esc(title)}</h2>
      ${basis ? `<p class="paper__basis"><b>보기</b><span>${esc(basis)}</span></p>` : ''}
      ${body}
    </article>`
}

const TOPICS = ['사주원국', '천간', '지지', '음양', '오행', '상생상극', '일간', '십성', '지장간', '12운성', '12신살', '공망', '사주관계', '신살과길성', '신강신약', '진태양시']

function renderManse(target: HTMLElement, payload: ManseResponse): void {
  const { manse } = payload
  const chart = payload.charts[0]
  const profile = { element: manse.profile.dayElement as FiveElement, stem: manse.pillars.day.stem.hanja, animal: manse.profile.iljuAnimal.name, nature: manse.profile.nature.tenGod }
  const caveats = chart?.caveats?.length ? `<p class="pillars__note">${chart.caveats.map(esc).join('<br>')}</p>` : ''
  const voids = manse.voidBranches.map((item) => item.hanja).join('')
  target.innerHTML = `
    <div class="result__top">
      <button class="text-btn" type="button" data-back>${icon.back}다시 입력</button>
      <span class="result__tag">만세력</span>
    </div>
    <section class="glass" aria-label="사주 원국">
      <h1 class="glass__title glass__title--lead">사주 원국</h1>
      ${profileChips(profile, true)}
      <p class="manse__nature">${term('topic', '타고난성향', '타고난 성향')}의 근거: ${esc(manse.profile.nature.basis)}</p>
      ${natalTable(columns(manse), { terms: true, caption: '사주 원국: 십성, 천간, 지지, 지장간, 12운성, 12신살' })}
      <p class="manse__legend"><span>+ 양 · − 음</span><span>공망 <b lang="zh-Hant">${esc(voids)}</b></span></p>
      ${caveats}
    </section>
    ${relationsCard(manse)}
    ${sinsalCard(manse)}
    ${elementsCard(manse)}
    ${strengthCard(manse)}
    ${luckCard(manse, payload.on)}
    ${paper('사주 공부', icon.dune, `<ul class="topics">${TOPICS.map((name) => `<li>${term('topic', name, esc(name.replace('사주관계', '합충형파해').replace('신살과길성', '신살과 길성').replace('사주원국', '사주 원국')))}</li>`).join('')}</ul>`, '만세력을 읽는 데 쓰는 말들이에요. 눌러서 읽어 보세요.')}
    <p class="factline">계산: manseryeok(KASI 표) · 진태양시 · 자정 일 경계. 대운은 나이만 보여요.</p>
  `
  target.querySelector('[data-back]')?.addEventListener('click', () => history.back())
  // 세운·월운 띠는 올해·이번 달이 가운데 오게 펼친다.
  requestAnimationFrame(() => {
    target.querySelectorAll<HTMLElement>('.lucks').forEach((strip) => {
      const now = strip.querySelector<HTMLElement>('.is-now')
      if (now) strip.scrollLeft = now.offsetLeft - (strip.clientWidth - now.offsetWidth) / 2
    })
  })
}

/* ── 용어 시트 ─────────────────────────────────────── */

let closeTerm: (() => void) | null = null

async function openTerm(id: string, opener: HTMLElement): Promise<void> {
  closeTerm?.()
  const root = document.createElement('div')
  root.className = 'sheet-root'
  root.innerHTML = `
    <div class="sheet-backdrop" data-close></div>
    <div class="sheet sheet--term" role="dialog" aria-modal="true" aria-labelledby="term-title" tabindex="-1">
      <button class="sheet__close" type="button" data-close aria-label="닫기">${icon.close}</button>
      <h2 class="sheet__title" id="term-title">불러오는 중</h2>
      <div class="term-body" aria-live="polite"></div>
    </div>`
  document.body.append(root)
  const html = document.documentElement
  html.style.overflow = 'hidden'
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') close()
  }
  const close = () => {
    document.removeEventListener('keydown', onKey)
    html.style.overflow = ''
    root.remove()
    closeTerm = null
    opener.focus()
  }
  closeTerm = close
  document.addEventListener('keydown', onKey)
  root.querySelectorAll('[data-close]').forEach((el) => el.addEventListener('click', close))
  root.querySelector<HTMLElement>('.sheet__close')?.focus()

  const title = root.querySelector<HTMLElement>('#term-title')
  const body = root.querySelector<HTMLElement>('.term-body')
  if (!title || !body) return
  try {
    const glossary = await getGlossary()
    const entry = glossary.entries.find((item) => item.id === id)
    if (!entry) {
      title.textContent = id.split(':')[1] ?? id
      body.innerHTML = '<p class="term-body__text">아직 풀이를 준비하지 못한 낱말이에요.</p>'
      return
    }
    title.innerHTML = `${esc(entry.title)}${entry.aside ? ` <small lang="zh-Hant">${esc(entry.aside)}</small>` : ''}`
    body.innerHTML = `
      <ul class="term-body__points">${entry.points.map((point) => `<li>${esc(point)}</li>`).join('')}</ul>
      ${entry.body
        .split(/\n\n+/)
        .map((paragraph) => `<p class="term-body__text">${esc(paragraph)}</p>`)
        .join('')}`
  } catch (caught) {
    title.textContent = '풀이를 열지 못했어요'
    body.innerHTML = `<p class="term-body__text">${esc(caught instanceof ReadingRequestError ? caught.message : '잠시 뒤에 다시 눌러 주세요.')}</p>`
  }
}

/* ── 흐름 ──────────────────────────────────────────── */

type Stage = 'form' | 'loading' | 'result'
function setStage(stage: Stage): void {
  document.querySelectorAll<HTMLElement>('[data-stage]').forEach((el) => {
    el.hidden = el.dataset.stage !== stage
  })
  document.body.dataset.flow = stage
  document.querySelector('.page')?.classList.toggle('has-sticky', stage === 'form')
  window.scrollTo(0, 0)
}

if (form instanceof HTMLFormElement && fields && head && result && loading) {
  head.innerHTML = `
    <div class="theme-head tone-natal">
      ${art('expr-guide', { height: 96, alt: '' })}
      <div class="theme-head__text">
        <h1 class="theme-head__title">만세력</h1>
        <p class="theme-head__sub">원국, 지장간, 12운성, 합충, 신살, 대운까지 한 장에</p>
        <p class="theme-head__price"><span>무료</span><span>낱말을 누르면 풀이가 열려요</span></p>
      </div>
    </div>`
  fields.innerHTML = `
    ${reuseButton()}
    ${personFields()}
    ${placeList}
    <p class="form-error" data-form-error role="alert" hidden></p>`
  wirePerson(form)
  wireReuse(form)
  const errorBox = form.querySelector<HTMLElement>('[data-form-error]')
  let busy = false

  form.addEventListener('submit', (event) => {
    event.preventDefault()
    if (busy) return
    if (errorBox) errorBox.hidden = true
    const bad = validatePerson(form, '', false)
    if (bad) {
      bad.focus()
      mood('listen', '빠진 칸만 채워 줄래요?')
      return
    }
    savePerson(form)
    busy = true
    void (async () => {
      try {
        const person = readPerson(form)
        setStage('loading')
        loading.innerHTML = `<div class="manse__loading">${art('expr-thinking', { height: 120, alt: '' })}<p>만세력을 펼치는 중</p></div>`
        line('만세력을 펼치고 있어요.')
        mood('thinking')
        const payload = await postManse(person, koreanToday())
        renderManse(result, payload)
        history.pushState({ stage: 'result' }, '')
        setStage('result')
        line('낱말을 누르면 뜻을 알려 줘요.')
        mood('idle')
      } catch (caught) {
        setStage('form')
        line('만세력을 펼쳐 볼까요?')
        mood('idle')
        mood('sad', '별이 잠깐 구름에 가렸어요.')
        if (errorBox) {
          const text = document.createElement('span')
          text.textContent = caught instanceof ReadingRequestError ? caught.message : '만세력을 보여 주지 못했어요. 잠시 뒤에 다시 눌러 주세요.'
          errorBox.innerHTML = art('expr-result-soso', { height: 56 })
          errorBox.append(text)
          errorBox.hidden = false
        }
      } finally {
        busy = false
      }
    })()
  })

  result.addEventListener('click', (event) => {
    const button = (event.target as Element | null)?.closest<HTMLElement>('[data-term]')
    if (button?.dataset.term) void openTerm(button.dataset.term, button)
  })

  window.addEventListener('popstate', () => {
    if (document.body.dataset.flow === 'result') {
      setStage('form')
      line('만세력을 펼쳐 볼까요?')
    }
  })

  // 결과 카드의 '만세력으로 자세히 보기'로 오면 지난 입력으로 바로 펼친다.
  if (new URLSearchParams(location.search).get('go') === '1' && !validatePerson(form, '', true)) form.requestSubmit()
}

wireSheetButtons()
