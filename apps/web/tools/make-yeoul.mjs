#!/usr/bin/env node
// 여울이 포즈 SVG를 한 얼굴로 찍어 낸다. 얼굴은 apps/web/public/mascot.svg의 비율과 색이 기준이다.
// 사용: node apps/web/tools/make-yeoul.mjs   → apps/web/public/yeoul/*.svg
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const out = resolve(dirname(fileURLToPath(import.meta.url)), '../public/yeoul')
mkdirSync(out, { recursive: true })

const FUR = '#E8D5AE'
const CREAM = '#F6EBD3'
const DATE = '#7B3F24'
const EYE = '#1F2340'
const GOLD = '#F2C46B'
const EMBER = '#C8653A'
const SHADE = '#DCC597' // 털 그림자. 다리와 꼬리가 몸에서 떨어져 보이게 하는 한 톤

const star5 = (cx, cy, r, fill = GOLD) => {
  const pts = []
  for (let i = 0; i < 10; i++) {
    const rad = (Math.PI / 5) * i - Math.PI / 2
    const len = i % 2 ? r * 0.46 : r
    pts.push(`${(cx + Math.cos(rad) * len).toFixed(1)},${(cy + Math.sin(rad) * len).toFixed(1)}`)
  }
  return `<polygon points="${pts.join(' ')}" fill="${fill}" stroke="${fill}" stroke-width="${(r * 0.22).toFixed(1)}" stroke-linejoin="round"/>`
}
const star4 = (cx, cy, r, fill = GOLD) =>
  `<path d="M${cx} ${cy - r}q${r * 0.18} ${r * 0.82} ${r} ${r}q-${r * 0.82} ${r * 0.18}-${r} ${r}q-${r * 0.18}-${r * 0.82}-${r}-${r}q${r * 0.82}-${r * 0.18} ${r}-${r}z" fill="${fill}"/>`

// 얼굴. 머리 중심 (100, 80). 귀는 사막여우답게 크게.
function head({ eyes = 'open', rot = 0, ears = 1, starOn = true } = {}) {
  const eye =
    eyes === 'closed'
      ? `<path d="M78 77q6 5 12 0M110 77q6 5 12 0" fill="none" stroke="${EYE}" stroke-width="2.800" stroke-linecap="round"/>`
      : `<circle cx="84" cy="76" r="5.400" fill="${EYE}"/><circle cx="116" cy="76" r="5.400" fill="${EYE}"/><circle cx="85.800" cy="74.200" r="1.700" fill="${GOLD}"/><circle cx="117.800" cy="74.200" r="1.700" fill="${GOLD}"/>`
  const earT = ears === 1 ? '' : ` transform="translate(100 62) scale(1 ${ears}) translate(-100 -62)"`
  return `<g${rot ? ` transform="rotate(${rot} 100 112)"` : ''}>
<g${earT} stroke-linejoin="round"><path d="M46 64L60 10l26 50zM154 64L140 10l-26 50z" fill="${FUR}" stroke="${FUR}" stroke-width="6"/><path d="M55 56l7-30 14 28zM145 56l-7-30-14 28z" fill="${DATE}" stroke="${DATE}" stroke-width="3" opacity=".55"/></g>
<ellipse cx="100" cy="80" rx="46" ry="40" fill="${FUR}"/>
<ellipse cx="100" cy="91" rx="22" ry="16" fill="${CREAM}"/>
<circle cx="69" cy="90" r="6" fill="${EMBER}" opacity=".26"/><circle cx="131" cy="90" r="6" fill="${EMBER}" opacity=".26"/>
${eye}
<ellipse cx="100" cy="85.500" rx="3.400" ry="2.500" fill="${DATE}"/>
<path d="M94 91.500c4 4.500 8 4.500 12 0" fill="none" stroke="${DATE}" stroke-width="2.400" stroke-linecap="round"/>
${starOn ? star5(151, 30, 10) : ''}
</g>`
}

// 꼬리. up이면 더 치켜든다.
const tail = (up = false) =>
  up
    ? `<path d="M128 198c38 8 68-16 64-56-2-18-27-20-31-4 5 22-9 36-35 34z" fill="${FUR}"/><path d="M192 142c-2-18-27-20-31-4 10-6 22-4 31 4z" fill="${DATE}"/>`
    : `<path d="M128 202c42 8 72-10 68-46-2-18-27-20-31-4 4 18-11 28-37 26z" fill="${FUR}"/><path d="M196 156c-2-18-27-20-31-4 10-6 22-4 31 4z" fill="${DATE}"/>`

const BODY = `<path d="M100 120c-31 0-44 31-44 58 0 19 17 28 44 28s44-9 44-28c0-27-13-58-44-58z" fill="${FUR}"/>
<ellipse cx="100" cy="172" rx="24" ry="26" fill="${CREAM}"/>
<ellipse cx="68" cy="201" rx="15" ry="8" fill="${SHADE}"/><ellipse cx="132" cy="201" rx="15" ry="8" fill="${SHADE}"/>`

const leg = (x) => `<path d="M${x} 166v32" fill="none" stroke="${FUR}" stroke-width="15" stroke-linecap="round"/><ellipse cx="${x}" cy="201" rx="9" ry="6" fill="${CREAM}"/>`
const arm = (x1, y1, x2, y2) =>
  `<path d="M${x1} ${y1}L${x2} ${y2}" fill="none" stroke="${FUR}" stroke-width="14" stroke-linecap="round"/><circle cx="${x2}" cy="${y2}" r="7.500" fill="${CREAM}"/>`

const wrap = (body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 220">\n${body}\n</svg>\n`

const hugArms = arm(70, 156, 84, 174) + arm(130, 156, 116, 174)

const poses = {
  // 히어로: 얌전히 앉아 있다
  sit: () => tail() + BODY + leg(87) + leg(113) + head(),

  // 입력: 귀 쫑긋, 고개 갸웃
  listen: () =>
    tail() + BODY + leg(87) + leg(113) + head({ rot: -7, ears: 1.14 }) +
    `<path d="M22 44q-8 10-2 22M10 36q-12 18-3 38" fill="none" stroke="${GOLD}" stroke-width="3.400" stroke-linecap="round"/>`,

  // 기다림: 앞발로 별을 잇는다
  connect: () =>
    `<path d="M36 100L14 70 30 40 8 20" fill="none" stroke="${FUR}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" opacity=".7"/>` +
    star4(14, 70, 7) + star4(30, 40, 6) + star4(8, 20, 5) +
    tail() + BODY + leg(113) + arm(74, 152, 42, 108) + star4(36, 100, 11) + head({ rot: -4 }),

  // 결과 outro: 꼬리 흔들며 인사
  wave: () =>
    `<path d="M193 122q7 12 3 26M183 114q4 6 4 12" fill="none" stroke="${GOLD}" stroke-width="3.400" stroke-linecap="round"/>` +
    tail(true) + BODY + leg(113) + arm(74, 152, 42, 116) + head({ rot: 4 }) +
    `<path d="M28 96q-6 8-2 18M40 92q-3 5-2 10" fill="none" stroke="${GOLD}" stroke-width="3.400" stroke-linecap="round"/>`,

  // 결제: 대추야자를 들고 있다
  date: () =>
    tail() + BODY +
    `<path d="M100 154c0-6 3-10 8-12" fill="none" stroke="${DATE}" stroke-width="3" stroke-linecap="round"/><ellipse cx="100" cy="172" rx="13" ry="18" fill="${DATE}"/><path d="M94 162c-3 5-3.500 11-2 17" fill="none" stroke="${FUR}" stroke-width="3" stroke-linecap="round" opacity=".7"/>` +
    hugArms + head(),

  // 연애·궁합: 하트를 안는다
  heart: () =>
    tail(true) + BODY +
    `<path d="M100 196c-17-12-25-21-25-32 0-8 6-14 13-14 5 0 9 3 12 8 3-5 7-8 12-8 7 0 13 6 13 14 0 11-8 20-25 32z" fill="${EMBER}"/><path d="M84 162c-2 3-2 7 0 10" fill="none" stroke="${CREAM}" stroke-width="3" stroke-linecap="round" opacity=".7"/>` +
    arm(68, 158, 80, 178) + arm(132, 158, 120, 178) + head(),

  // 신년운세: 별을 안는다
  star: () =>
    tail() + BODY + star5(100, 170, 27) + arm(66, 158, 79, 180) + arm(134, 158, 121, 180) + head() +
    star4(24, 120, 8) + star4(178, 96, 6),

  // 타고난 사주: 초승달에 기댄다
  moon: () =>
    `<mask id="m"><rect width="200" height="220" fill="#fff"/><circle cx="130" cy="78" r="78"/></mask><circle cx="100" cy="112" r="96" fill="${GOLD}" mask="url(#m)"/>` +
    `<g transform="translate(34 44) scale(.78)">` + tail() + BODY + leg(87) + leg(113) + head({ rot: 5 }) + `</g>`,

  // 빈 상태·오류: 웅크려 잔다
  sleep: () =>
    `<ellipse cx="112" cy="174" rx="70" ry="32" fill="${FUR}"/>` +
    `<path d="M178 176c-4 30-62 34-98 22" fill="none" stroke="${SHADE}" stroke-width="22" stroke-linecap="round"/><path d="M90 201l-11-3" fill="none" stroke="${DATE}" stroke-width="22" stroke-linecap="round"/>` +
    `<g transform="translate(-22 62) scale(.86)">` + head({ eyes: 'closed', rot: -10, starOn: false }) + `</g>` +
    `<path d="M150 100h14l-14 16h14M172 74h10l-10 12h10" fill="none" stroke="${GOLD}" stroke-width="3.400" stroke-linecap="round" stroke-linejoin="round"/>`,
}

for (const [name, draw] of Object.entries(poses)) {
  const svg = wrap(draw()).replace(/(\d+\.\d*?[1-9])0+(?=[^\d])/g, '$1').replace(/(\d+)\.0+(?=[^\d])/g, '$1')
  writeFileSync(`${out}/${name}.svg`, svg)
  console.log(`${name}.svg ${svg.length}B`)
}
