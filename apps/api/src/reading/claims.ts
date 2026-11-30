import { allowedHanja, factLine, type Chart } from '@byeolsamak/saju-engine'
import type { Reading } from './schema.js'

const HANJA_GANJI = /[甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥]/g
const LABELED = /(연주|월주|일주|시주)\s+([甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥])/g
const ELEMENTS = /(오행)\s+목\s+(\d+)\s+화\s+(\d+)\s+토\s+(\d+)\s+금\s+(\d+)\s+수\s+(\d+)/g

export function expectedFactLine(charts: Chart[]): string {
  if (charts.length === 1) return factLine(charts[0], true)
  return `${factLine(charts[0], false)} || ${factLine(charts[1], true)}`
}

export function checkClaims(reading: Reading, charts: Chart[]): { ok: true } | { ok: false; reason: string } {
  const expected = expectedFactLine(charts)
  if (reading.factLine !== expected) {
    return { ok: false, reason: 'factLine이 계산 결과와 다릅니다.' }
  }
  const text = collectText(reading)
  const allowed = allowedHanja(charts)
  const unknown = [...text.matchAll(HANJA_GANJI)].map((match) => match[0]).filter((ganji) => !allowed.has(ganji))
  if (unknown.length > 0) {
    return { ok: false, reason: `차트에 없는 간지: ${[...new Set(unknown)].join(', ')}` }
  }
  for (const match of text.matchAll(LABELED)) {
    const label = match[1]
    const ganji = match[2]
    const owners = charts.filter((chart) => pillarHanja(chart, label) === ganji)
    if (label === '시주' && ganji && charts.every((chart) => chart.pillars.hour === null)) {
      return { ok: false, reason: '시간을 모르는 차트에 시주를 썼습니다.' }
    }
    if (owners.length === 0 && !(label === '시주' && charts.some((chart) => chart.pillars.hour?.hanja === ganji))) {
      return { ok: false, reason: `${label} ${ganji}가 계산 결과와 다릅니다.` }
    }
  }
  for (const match of text.matchAll(ELEMENTS)) {
    const counts = {
      목: Number(match[2]),
      화: Number(match[3]),
      토: Number(match[4]),
      금: Number(match[5]),
      수: Number(match[6]),
    }
    const fits = charts.some(
      (chart) =>
        chart.elements.목 === counts.목 &&
        chart.elements.화 === counts.화 &&
        chart.elements.토 === counts.토 &&
        chart.elements.금 === counts.금 &&
        chart.elements.수 === counts.수,
    )
    if (!fits) return { ok: false, reason: '오행 개수가 계산 결과와 다릅니다.' }
  }
  return { ok: true }
}

function pillarHanja(chart: Chart, label: string): string | null {
  if (label === '연주') return chart.pillars.year.hanja
  if (label === '월주') return chart.pillars.month.hanja
  if (label === '일주') return chart.pillars.day.hanja
  if (label === '시주') return chart.pillars.hour?.hanja ?? null
  return null
}

function collectText(reading: Reading): string {
  const parts = [
    reading.intro,
    reading.summary,
    reading.outro,
    reading.factLine,
    ...reading.sections.flatMap((section) => [section.title, section.body]),
    ...reading.scores.flatMap((score) => [score.label, score.note ?? '']),
    reading.lucky.color,
    reading.lucky.direction,
    reading.lucky.item,
    ...(reading.months ?? []).flatMap((month) => [month.keyword, month.body]),
  ]
  return parts.join('\n')
}
