import type { TodayFortuneResponse } from '@byeolsamak/contracts'
/** 기다림과 결과 화면의 부품들. 기둥과 오행은 풀이 문장이 아니라 charts에서 읽는다. */
import type { ChartView, PairRelationView, PairView, ReadingResponse, ReadingView } from './api.js'
import { ELEMENTS, columnsOf, elClass, natalTable, profileChips, profileOf } from './chart-table.js'
import { drawShareCard, saveCanvas, shareLink } from './share.js'
import { openPaySheet } from './sheet.js'
import { THEMES, themeById, themeCard, type ThemeId, type ThemeMeta } from './themes.js'
import { art, dateBadge, esc as escRaw, getCharacter, honorific, icon, tidy, type Character } from './ui.js'

/** 풀이 문장은 '손님님'을 고친 뒤 이스케이프한다. */
const esc = (text: string) => escRaw(tidy(text))

/* ── 기다림 ─────────────────────────────────────────── */

const LOADER_STARS: Array<[number, number]> = [
  [20, 112], [58, 72], [98, 98], [134, 46], [172, 80], [206, 32], [238, 68], [262, 24],
]
const LOADER_STEPS: Array<[number, string]> = [
  [0, '귀 쫑긋, 듣는 중이에요'], // 밤눈이가 읽을 때의 첫 문구는 LOADER_FIRST
  [3500, '모래 위에 별을 잇는 중'],
  [10000, '등불 켜는 중'],
  [20000, '긴 풀이를 다듬는 중'],
]

/** 밤눈이(올빼미)에게는 귀가 아니라 눈이 어울린다. */
const LOADER_FIRST: Record<Character, string> = { yeoul: LOADER_STEPS[0]![1], bamnuni: '눈 크게 뜨고, 보는 중이에요', santa: '호호호, 명단을 펼치는 중이에요' }

/** 여울이가 별 여덟 개를 잇는다. 돌려주는 함수로 문구 타이머를 멈춘다. */
export function renderLoader(target: HTMLElement): () => void {
  const lines = LOADER_STARS.slice(1)
    .map(([x, y], i) => {
      const [px, py] = LOADER_STARS[i]!
      return `<line class="ln" style="--i:${i}" x1="${px}" y1="${py}" x2="${x}" y2="${y}" pathLength="1"/>`
    })
    .join('')
  const stars = LOADER_STARS.map(
    ([x, y], i) =>
      `<path class="st" style="--i:${i}" transform="translate(${x} ${y})" d="M0-9q1.600 7.400 9 9-7.400 1.600-9 9-1.600-7.400-9-9 7.400-1.600 9-9z"/>`,
  ).join('')
  target.innerHTML = `
    <div class="loader" role="status">
      <div class="loader__scene">
        <svg class="loader__sky" viewBox="0 0 282 136" aria-hidden="true" focusable="false">${lines}${stars}</svg>
        ${art('expr-thinking', { height: 140, cls: 'loader__yeoul', alt: '턱을 괴고 별을 읽는 여울이' })}
      </div>
      <p class="loader__msg" data-loader-msg>${LOADER_FIRST[getCharacter()]}</p>
      <p class="loader__hint">보통 20~30초 걸려요. 화면을 켜 둔 채로 기다려 주세요.</p>
    </div>`
  const msg = target.querySelector('[data-loader-msg]')
  const timers = LOADER_STEPS.slice(1).map(([at, text]) =>
    window.setTimeout(() => {
      if (msg) msg.textContent = text
    }, at),
  )
  return () => timers.forEach((id) => window.clearTimeout(id))
}

/* ── 결과 부품 ─────────────────────────────────────── */

/** 결과 머리: 밝은 결과면 깡충 뛰는 여울이, 평범하면 다독이는 여울이. 옆에 intro 말풍선. */
function introBubble(text: string, bright: boolean): string {
  const fox = bright
    ? art('expr-result-good', { height: 120, cls: 'say__yeoul', alt: '기뻐서 뛰는 여울이', stage: true })
    : art('expr-result-soso', { height: 120, cls: 'say__yeoul', alt: '가만히 다독이는 여울이', stage: true })
  return `<div class="say">${fox}<p class="bubble bubble--left">${esc(text)}</p></div>`
}

function outroBubble(text: string): string {
  return `<div class="say say--outro"><p class="bubble bubble--right">${esc(text)}</p>${art('expr-greeting', { height: 104, cls: 'say__yeoul', alt: '손을 흔드는 여울이' })}</div>`
}

function summaryHero(text: string): string {
  return `<h1 class="summary" tabindex="-1" data-summary>${esc(text)}</h1>`
}


/** 이름은 응답이 아니라 손님이 방금 적은 값에서 온다. API는 받은 닉네임을 차트에 실어 돌려주지 않는다. */
function pillarsCard(charts: ChartView[], names: string[]): string {
  const single = charts.length === 1
  const people = charts
    .map((chart, index) => {
      const columns = columnsOf(chart)
      const profile = profileOf(chart)
      const elements = ELEMENTS.map((name) => `<li><i class="${elClass(name)} elements__dot" aria-hidden="true"></i><span>${name}</span><b>${chart.elements[name] ?? 0}</b></li>`).join('')
      return `
        <div class="pillars">
          <p class="pillars__name">${icon.star4}<span>${esc(honorific(names[index] ?? '손님'))}의 별 ${chart.pillars.hour ? '여덟' : '여섯'} 개</span></p>
          ${profile ? profileChips(profile) : ''}
          ${columns ? natalTable(columns, { caption: '사주 원국' }) : legacyTiles(chart)}
          ${solarTimeNote(chart)}
          <ul class="elements" aria-label="오행 개수">${elements}</ul>
        </div>`
    })
    .join('')
  const more = single ? `<a class="pillars__more" href="/manse.html?go=1">${icon.star4}<span>만세력으로 자세히 보기</span>${icon.next}</a>` : ''
  return `<section class="glass" aria-label="사주 기둥">${people}${more}</section>`
}

/* ── 궁합: 두 사람 사이 ─────────────────────────────── */

/** 관계 이름을 쉬운 말로. 좋다·나쁘다로 가르지 않고 어떤 맞물림인지만 적는다. */
const PAIR_KIND_NOTE: Record<PairRelationView['kind'], string> = {
  천간합: '두 글자가 묶여 한 기운을 만드는 짝',
  천간충: '두 글자가 서로 밀어내는 짝',
  육합: '서로 끌려 묶이는 짝',
  삼합: '같은 기운으로 모이는 짝',
  반합: '같은 기운으로 모이는 짝',
  방합: '같은 방향의 기운으로 모이는 짝',
  충: '정면으로 마주 부딪는 짝',
  형: '서로 긁으며 다듬는 짝',
  파: '맞물린 것을 흔드는 짝',
  해: '은근히 거슬리기 쉬운 짝',
  원진: '서운함이 쌓이기 쉬운 짝',
}
const CLASH_KINDS = new Set<PairRelationView['kind']>(['천간충', '충', '형', '파', '해', '원진'])
const KIND_ORDER: Array<PairRelationView['kind']> = ['천간합', '육합', '충', '천간충', '반합', '방합', '형', '원진', '파', '해', '삼합']
const SEAT: Record<string, string> = { year: '연', month: '월', day: '일', hour: '시' }
const PILLAR_NAME: Record<string, string> = { year: '연주', month: '월주', day: '일주', hour: '시주' }
const SEAT_RANK: Record<string, number> = { day: 0, month: 1, year: 2, hour: 3 }
/** 그 밖의 맞물림은 몇 개만 보여 준다. 풀이가 기대는 개수(프롬프트)와 같다. */
const PAIR_OTHERS_SHOWN = 4

/** 받침이 있으면 withFinal, 없으면 without. */
function josa(word: string, withFinal: string, without: string): string {
  const code = (word.at(-1) ?? '').charCodeAt(0) - 0xac00
  return code >= 0 && code <= 11171 && code % 28 !== 0 ? `${word}${withFinal}` : `${word}${without}`
}

function relRow(relation: PairRelationView, where: string): string {
  const tone = CLASH_KINDS.has(relation.kind) ? 'clash' : 'join'
  const el = relation.element ? `<small class="${elClass(relation.element)} rel__el">${relation.element}</small>` : ''
  return `
    <li class="rel rel--${tone}">
      <span class="rel__kind">${esc(relation.kind)}</span>
      <span class="rel__chars"><span lang="zh-Hant">${esc(relation.chars.join(' · '))}</span>${el}</span>
      <span class="rel__where">${esc(where)}</span>
      <span class="rel__rule">${esc(relation.ko.join('·'))}, ${PAIR_KIND_NOTE[relation.kind]}이에요.</span>
    </li>`
}

function quietRow(label: string, text: string): string {
  return `<li class="rel rel--quiet"><span class="rel__kind">${esc(label)}</span><span class="rel__rule">${esc(text)}</span></li>`
}

/**
 * 두 사람의 글자를 한 자리씩 짝지은 계산 결과(응답의 pair). 문장은 화면이 정해 둔 말이고 풀이(모델)가 아니다.
 * 미리보기는 미리보기 풀이가 읽은 것(일간끼리, 일지끼리, 채움)만 보여 주고, 띠끼리와 그 밖의 맞물림은 개수만 적는다.
 */
function pairCard(pair: PairView | undefined, names: string[], preview: boolean): string {
  if (!pair) return ''
  const [first, second] = [0, 1].map((index) => honorific(names[index] ?? (index ? '상대' : '손님')))
  const who = (index: 0 | 1) => (index === 0 ? first : second)
  const rows: string[] = []

  const day = pair.dayStem
  if (day) {
    const flow =
      day.flow.kind === '같음'
        ? `두 사람의 중심 기운이 ${josa(day.elements[0], '으로', '로')} 같아요.`
        : `${who(day.flow.from ?? 0)}의 ${josa(day.elements[day.flow.from ?? 0], '이', '가')} ${who(day.flow.from === 1 ? 0 : 1)}의 ${josa(day.elements[day.flow.from === 1 ? 0 : 1], '을', '를')} ${day.flow.kind === '생' ? '북돋는' : '누르는'} 사이예요.`
    const els = day.elements.map((element) => `<small class="${elClass(element)} rel__el">${element}</small>`)
    rows.push(`
      <li class="rel rel--${day.relation ? (CLASH_KINDS.has(day.relation.kind) ? 'clash' : 'join') : 'self'}">
        <span class="rel__kind">${day.relation ? esc(day.relation.kind) : '일간'}</span>
        <span class="rel__chars"><span lang="zh-Hant">${esc(day.chars[0])}</span>${els[0]}<span class="rel__dot" aria-hidden="true">·</span><span lang="zh-Hant">${esc(day.chars[1])}</span>${els[1]}</span>
        <span class="rel__where">일간끼리</span>
        <span class="rel__rule">${esc(flow)} ${esc(first)}에게 ${josa(second, '은', '는')} ${esc(day.tenGods[0])}, ${esc(second)}에게 ${josa(first, '은', '는')} ${esc(josa(day.tenGods[1], '이에요', '예요'))}.</span>
      </li>`)
  } else {
    rows.push(quietRow('일간', '태어난 시각에 따라 일주가 갈려 일간끼리는 보지 않았어요.'))
  }

  const seat = (list: PairRelationView[] | null, label: string, skipped: string) => {
    if (list === null) rows.push(quietRow(label, skipped))
    else if (list.length === 0) rows.push(quietRow(label, '서로 묶이거나 부딪는 짝이 없어요.'))
    else rows.push(...list.map((relation) => relRow(relation, label)))
  }
  seat(pair.dayBranch, '일지끼리', '일주가 갈려 보지 않았어요.')
  if (!preview) seat(pair.yearBranch, '띠끼리', '연주가 갈려 보지 않았어요.')

  // 고르는 순서는 풀이가 받은 것(apps/api의 pickPairOthers)과 같다: 관계의 종류, 일·월이 든 짝, 두 자리의 합, 원래 순서.
  const rank = (relation: PairRelationView) => [
    KIND_ORDER.indexOf(relation.kind),
    Math.min(SEAT_RANK[relation.positions[0]], SEAT_RANK[relation.positions[1]]),
    SEAT_RANK[relation.positions[0]] + SEAT_RANK[relation.positions[1]],
  ]
  const others = pair.others
    .map((relation, index) => ({ relation, index, key: rank(relation) }))
    .sort((x, y) => x.key[0] - y.key[0] || x.key[1] - y.key[1] || x.key[2] - y.key[2] || x.index - y.index)
    .slice(0, preview ? 0 : PAIR_OTHERS_SHOWN)
    .map((item) => item.relation)
  const layer = (relation: PairRelationView) => (relation.layer === 'stem' ? '간' : '지')
  rows.push(...others.map((relation) => relRow(relation, `${SEAT[relation.positions[0]]}${layer(relation)} · ${SEAT[relation.positions[1]]}${layer(relation)}`)))
  const rest = pair.others.length - others.length
  // 미리보기에서 접은 줄: 띠끼리와 그 밖의 맞물림. 전체 풀이가 이 줄들까지 읽는다.
  const locked = preview ? (pair.yearBranch?.length ?? 0) + pair.others.length : 0

  const fills = pair.fills.map(
    (fill) =>
      `<li class="pairfill__item"><i class="${elClass(fill.element)} elements__dot" aria-hidden="true"></i><span>${esc(who(fill.to))}에게 ${fill.level === '없음' ? '없는' : '모자란'} <b>${fill.element}</b>, ${esc(who(fill.to === 0 ? 1 : 0))}에게 ${fill.giverCount}개</span></li>`,
  )
  const skippedOf = (reason: 'unknown' | 'uncertain') =>
    pair.skipped.filter((item) => item.reason === reason).map((item) => `${who(item.who)} ${PILLAR_NAME[item.position]}`)
  const unknown = skippedOf('unknown')
  const uncertain = skippedOf('uncertain')

  return `
    <article class="paper pair" data-testid="pair-card">
      <h2 class="paper__title"><span class="paper__icon">${icon.compass}</span>두 사람 사이</h2>
      <p class="pair__lead">두 사람의 글자를 한 자리씩 짝지어 맞물림을 셌어요. 앞이 ${esc(first)}, 뒤가 ${esc(second)}의 글자예요.</p>
      <ul class="rels">${rows.join('')}</ul>
      ${locked > 0 ? `<p class="pair__more">띠끼리와 그 밖의 자리에서 맞물림이 ${locked}개 더 있어요. 전체 풀이에서 함께 읽어요.</p>` : ''}
      ${!preview && rest > 0 ? `<p class="pair__more">그 밖의 맞물림 ${rest}개는 접어 두었어요.</p>` : ''}
      ${fills.length > 0 ? `<h3 class="pair__sub">서로 채워 주는 기운</h3><ul class="pairfill">${fills.join('')}</ul>` : ''}
      ${unknown.length > 0 ? `<p class="pair__more">${esc(unknown.join(', '))}는 태어난 시간을 몰라 짝짓지 않았어요.</p>` : ''}
      ${uncertain.length > 0 ? `<p class="pair__more">${esc(uncertain.join(', '))}는 계산 방식에 따라 달라질 수 있어 짝짓지 않았어요.</p>` : ''}
    </article>`
}

/** 기둥에 오행·십성이 없는 예전 응답의 네 칸. */
function legacyTiles(chart: ChartView): string {
  const cells: Array<[string, { hanja: string; ko: string } | null]> = [
    ['시주', chart.pillars.hour],
    ['일주', chart.pillars.day],
    ['월주', chart.pillars.month],
    ['연주', chart.pillars.year],
  ]
  const tiles = cells
    .map(([label, pillar]) =>
      pillar
        ? `<li class="pillar"><span class="pillar__label">${label}</span><b class="pillar__hanja" lang="zh-Hant">${esc(pillar.hanja)}</b><span class="pillar__ko">${esc(pillar.ko)}</span></li>`
        : `<li class="pillar pillar--empty"><span class="pillar__label">${label}</span><b class="pillar__hanja" aria-hidden="true">·</b><span class="pillar__ko">모름</span></li>`,
    )
    .join('')
  return `<ul class="pillars__grid">${tiles}</ul>`
}

/**
 * 시진 경계 가까이 태어나면 균시차 하나로 시주(자정 가까이면 일주도)가 갈린다.
 * 경도만 보정하는 다른 만세력과 기둥이 다른 까닭을 한 줄로 적는다. 다른 쪽 값은 응답의 caveats에 있다.
 */
function solarTimeNote(chart: ChartView): string {
  const split = [
    ...(chart.uncertain?.includes('day') ? ['일주'] : []),
    ...(chart.uncertain?.includes('hour') ? ['시주'] : []),
  ]
  if (split.length === 0) return ''
  return `<p class="pillars__note">출생지 경도만 보정하는 만세력에서는 ${split.join('·')}가 다르게 나올 수 있어요. 별사막은 계절마다 달라지는 해의 움직임(균시차)까지 맞춰 읽었어요.</p>`
}

const R = 34
const C = 2 * Math.PI * R

function scoreCard(scores: ReadingView['scores']): string {
  const gauges = scores
    .map((score) => {
      const value = Math.max(0, Math.min(100, Math.round(score.score)))
      return `
        <li class="gauge" role="img" aria-label="${esc(score.label)} ${value}점">
          <svg viewBox="0 0 84 84" aria-hidden="true" focusable="false">
            <circle class="gauge__track" cx="42" cy="42" r="${R}"/>
            <circle class="gauge__value" cx="42" cy="42" r="${R}" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${C.toFixed(1)}" data-offset="${(C * (1 - value / 100)).toFixed(1)}" transform="rotate(-90 42 42)"/>
          </svg>
          <b class="gauge__num" aria-hidden="true">${value}</b>
          <span class="gauge__label" aria-hidden="true">${icon.star}${esc(score.label)}</span>
        </li>`
    })
    .join('')
  return `<section class="glass" aria-label="점수"><ul class="gauges${scores.length === 5 ? ' gauges--five' : ''}">${gauges}</ul></section>`
}

const SECTION_ICONS = [icon.star, icon.moon, icon.dune, icon.lamp, icon.star4, icon.compass]

/** 긴 본편의 칸에는 근거 줄이 있다. 본문과 따로 떼어 어떤 계산값을 보고 읽었는지 먼저 보여 준다. */
function sectionCards(sections: ReadingView['sections'], from = 0): string {
  return sections
    .map(
      (section, i) => `
        <article class="paper">
          <h2 class="paper__title"><span class="paper__icon">${SECTION_ICONS[(from + i) % SECTION_ICONS.length]}</span>${esc(section.title)}</h2>
          ${section.basis ? `<p class="paper__basis"><b>근거</b><span lang="ko">${esc(section.basis)}</span></p>` : ''}
          <p class="paper__body">${esc(section.body)}</p>
        </article>`,
    )
    .join('')
}

const number = new Intl.NumberFormat('ko-KR')

/** 긴 본편이 있는 주제의 미리보기: 잠긴 본편의 차례와 분량을 한 장에 보여 준다. */
function lockedOutline(outline: NonNullable<ReadingResponse['outline']>, title: string): string {
  const rows = outline.sections.map((name, i) => `<span class="toc__row"><i>${i + 1}</i>${esc(name)}</span>`).join('')
  return `
    <button class="locked locked--toc" type="button" data-open-sheet="pay">
      <span class="locked__top"><span class="locked__tag">${icon.lock}잠김</span>${dateBadge(1)}</span>
      <strong class="locked__title">${esc(title)} 본편</strong>
      <span class="locked__desc">칸마다 근거를 밝혀 길게 읽어 드려요. 약 ${number.format(outline.approxChars)}자</span>
      <span class="toc">${rows}</span>
    </button>`
}

function lockedCards(theme: ThemeMeta | undefined, title: string, outline: ReadingResponse['outline']): string {
  if (outline) return lockedOutline(outline, title)
  const items: Array<[string, string]> = [[`${title} 본편`, '원국부터 흐름까지, 길게 읽어 드려요']]
  if (theme?.months) items.push(['열두 달 달력', '달마다 별 개수와 조언 한 줄'])
  items.push(['행운 타일 네 칸', '색 · 방향 · 숫자 · 물건'])
  return items
    .map(
      ([name, desc]) => `
        <button class="locked" type="button" data-open-sheet="pay">
          <span class="locked__top"><span class="locked__tag">${icon.lock}잠김</span>${dateBadge(1)}</span>
          <strong class="locked__title">${esc(name)}</strong>
          <span class="locked__desc">${desc}</span>
          <span class="locked__blur" aria-hidden="true"><i></i><i></i></span>
        </button>`,
    )
    .join('')
}

const starsOf = (score: number) => Math.max(1, Math.min(5, Math.round(score / 20)))

/** long이면 달마다 서너 문장이라 옆으로 넘기는 띠 대신 아래로 읽는 목록으로 그린다. */
function monthStrip(months: NonNullable<ReadingView['months']>, long = false): string {
  if (months.length < 2) return ''
  const cards = [...months]
    .sort((a, b) => a.month - b.month)
    .map((month) => {
      const n = starsOf(month.score)
      const stars = Array.from({ length: 5 }, (_, i) => `<span class="${i < n ? 'on' : ''}">${icon.star}</span>`).join('')
      if (long) {
        return `
        <li class="month month--long">
          <span class="month__head"><span class="month__no">${month.month}월</span><strong class="month__key">${esc(month.keyword)}</strong><span class="month__stars" role="img" aria-label="별 ${n}개">${stars}</span></span>
          <span class="month__body">${esc(month.body)}</span>
        </li>`
      }
      return `
        <li class="month">
          <span class="month__no">${month.month}월</span>
          <span class="month__stars" role="img" aria-label="별 ${n}개">${stars}</span>
          <strong class="month__key">${esc(month.keyword)}</strong>
          <span class="month__body">${esc(month.body)}</span>
        </li>`
    })
    .join('')
  return `
    <section class="months" aria-labelledby="months-title">
      <h2 class="section-title" id="months-title">2027 열두 달</h2>
      ${long ? `<ul class="months__list">${cards}</ul>` : `<ul class="months__strip" tabindex="0" aria-label="열두 달 카드, 옆으로 넘겨 보세요">${cards}</ul>`}
    </section>`
}

function luckyTiles(lucky: ReadingView['lucky']): string {
  const tiles: Array<[string, string, string, string]> = [
    ['색', lucky.color, icon.drop, 'natal'],
    ['방향', lucky.direction, icon.compass, 'compat'],
    ['숫자', String(lucky.number), icon.star, 'newyear'],
    ['물건', lucky.item, icon.lamp, 'love'],
  ]
  return `
    <section aria-labelledby="lucky-title">
      <h2 class="section-title" id="lucky-title">${lucky.note ? '행운과 습관' : '행운 타일'}</h2>
      <ul class="lucky">
        ${tiles.map(([label, value, ico, tone]) => `<li class="lucky__tile tone-${tone}"><span class="lucky__icon">${ico}</span><span class="lucky__label">${label}</span><b class="lucky__value">${esc(value)}</b></li>`).join('')}
      </ul>
      ${lucky.note ? `<p class="paper paper--note paper__body">${esc(lucky.note)}</p>` : ''}
    </section>`
}

function shareBlock(full: boolean): string {
  return full
    ? `
      <section class="sharecard" aria-labelledby="share-title">
        <h2 class="section-title" id="share-title">공유 카드</h2>
        <canvas class="sharecard__canvas" width="1080" height="1350" role="img" aria-label="이름과 한 줄 요약이 담긴 공유 카드"></canvas>
        <div class="sharecard__actions">
          <button class="btn btn--sand" type="button" data-testid="share" data-save-card>${icon.share}이미지 저장</button>
          <button class="btn btn--ghost" type="button" data-share-link>링크 보내기</button>
        </div>
      </section>`
    : `<div class="share-row"><button class="btn btn--ghost" type="button" data-testid="share" data-share-link>${icon.share}친구한테도 별 이어 주기</button></div>`
}

function otherThemes(current: ThemeId): string {
  const cards = THEMES.filter((theme) => theme.id !== current)
    .slice(0, 2)
    .map((theme) => themeCard(theme))
    .join('')
  return `
    <section aria-labelledby="others-title">
      <h2 class="section-title" id="others-title">다른 별도 볼까요?</h2>
      <div class="theme-grid">${cards}</div>
    </section>`
}

/* ── 결과 화면 ─────────────────────────────────────── */

/** 결과를 그리고, 종합 톤이 밝은지(점수 평균 70 이상) 돌려준다. */
/** names는 payload.charts와 같은 순서의 닉네임이다(입력 폼에서 읽은 값). */
export function renderResult(target: HTMLElement, payload: ReadingResponse, themeId: ThemeId, names: string[]): boolean {
  const theme = themeById(themeId)
  const { reading } = payload
  const preview = payload.preview
  const scores = reading.scores.map((score) => score.score)
  const bright = scores.length === 0 || scores.reduce((sum, n) => sum + n, 0) / scores.length >= 70
  const sample = payload.sample
    ? '<p class="notice">예시 풀이예요. 모델 키가 없어 고정된 문장으로 보여 드려요.</p>'
    : ''
  // 긴 본편: 머리에는 열쇠말 셋을 두고, 총평은 첫 카드로 내린다. '좋은 때와 조심할 때'는 열두 달 바로 아래에 둔다.
  const keywords = reading.keywords?.length ? reading.keywords.join(' · ') : null
  const headline = keywords ?? reading.summary
  const afterMonths = keywords ? reading.sections.filter((section) => section.id === 'timing') : []
  const beforeMonths = reading.sections.filter((section) => !afterMonths.includes(section))
  const overview = keywords ? sectionCards([{ id: 'summary', title: '총평', body: reading.summary }]) : ''
  const full = () =>
    monthStrip(reading.months ?? [], keywords !== null) +
    sectionCards(afterMonths, 1 + beforeMonths.length) +
    luckyTiles(reading.lucky)
  target.innerHTML = `
    <div class="result__top">
      <button class="text-btn" type="button" data-back>${icon.back}다시 입력</button>
      <span class="result__tag">${esc(payload.title)} · ${preview ? '미리보기' : '전체 풀이'}</span>
    </div>
    ${sample}
    ${introBubble(reading.intro, bright)}
    ${summaryHero(headline)}
    ${scoreCard(reading.scores)}
    ${pillarsCard(payload.charts, names)}
    ${overview}
    ${pairCard(payload.pair, names, preview)}
    ${sectionCards(beforeMonths, overview ? 1 : 0)}
    ${preview ? lockedCards(theme, payload.title, payload.outline) : full()}
    ${outroBubble(reading.outro)}
    <p class="factline">${esc(reading.factLine)}</p>
    ${shareBlock(!preview)}
    ${otherThemes(themeId)}
    ${preview ? `<div class="sticky-cta"><button class="btn btn--cta" type="button" data-testid="cta-unlock" data-open-sheet="pay">${icon.date}대추야자 1알(990원)로 전체 보기</button></div>` : ''}
  `
  document.querySelector('.page')?.classList.toggle('has-sticky', preview)

  target.querySelectorAll<HTMLElement>('[data-open-sheet]').forEach((el) => {
    el.addEventListener('click', () => openPaySheet('pay', el))
  })
  target.querySelector('[data-back]')?.addEventListener('click', () => history.back())
  target.querySelectorAll('[data-share-link]').forEach((el) => el.addEventListener('click', () => void shareLink()))

  const canvas = target.querySelector<HTMLCanvasElement>('.sharecard__canvas')
  if (canvas) {
    const name = payload.charts.map((_, index) => honorific(names[index] ?? '손님')).join(' · ')
    void drawShareCard(canvas, { name, title: payload.title, summary: tidy(headline) })
    target.querySelector('[data-save-card]')?.addEventListener('click', () => saveCanvas(canvas, `byeolsamak-${themeId}.png`))
  }

  // 게이지 0 → 값. 모션을 끈 기기에서는 전환 없이 바로 찬다.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      target.querySelectorAll<SVGCircleElement>('.gauge__value').forEach((el) => {
        el.style.strokeDashoffset = el.dataset.offset ?? '0'
      })
    }),
  )
  return bright
}

export function renderTodayResult(target: HTMLElement, payload: TodayFortuneResponse): void {
  const { line, body, basis, action } = payload.reading
  const sections = payload.reading.sections ?? [
    { id: 'body', title: '오늘의 흐름', body },
    { id: 'action', title: '오늘 해볼 일', body: action },
  ]
  target.innerHTML = `
    <div class="result__top">
      <button class="text-btn" type="button" data-back>${icon.back}다시 입력</button>
      <span class="result__tag">${esc(payload.title)} · ${esc(payload.on)}</span>
    </div>
    ${payload.sample ? '<p class="notice">고정 문장으로 만든 예시 풀이예요.</p>' : ''}
    ${summaryHero(line)}
    ${sectionCards(sections.map((section, index) => index === 0 ? { ...section, basis } : section))}
    ${sections.length ? '' : `<p class="factline">${esc(basis)}</p>`}
    ${payload.preview ? `<div class="sticky-cta"><button class="btn btn--cta" type="button" data-testid="cta-unlock">${icon.date}대추야자 1알(990원)로 전체 보기</button></div>` : ''}
  `
  document.querySelector('.page')?.classList.toggle('has-sticky', payload.preview)
  target.querySelector('[data-back]')?.addEventListener('click', () => history.back())
  const unlock = target.querySelector<HTMLButtonElement>('[data-testid="cta-unlock"]')
  unlock?.addEventListener('click', () => openPaySheet('pay', unlock))
}
