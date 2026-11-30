#!/usr/bin/env node
// 별사막 화면 스크린샷. 390×844(모바일)과 1280×800(데스크톱).
// 사용: node .claude/skills/byeolsamak-design/scripts/screenshot.mjs [baseUrl] [label]
//   baseUrl 기본값 http://localhost:5173  (저장소 루트에서 LLM_PROVIDER=mock npm run dev — API :3000 과 Vite :5173 을 같이 띄운다)
//   label   기본값 현재 시각. 결과는 design-shots/<label>/ 에 저장
// 준비: npm i -D playwright && npx playwright install chromium
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium, devices } from 'playwright'

const base = (process.argv[2] ?? 'http://localhost:5173').replace(/\/$/, '')
const label = process.argv[3] ?? new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')
const out = `design-shots/${label}`
mkdirSync(out, { recursive: true })

const VIEWPORTS = {
  m390: { ...devices['iPhone 13'], viewport: { width: 390, height: 844 } },
  d1280: { viewport: { width: 1280, height: 800 } },
}
const PAGES = [
  ['landing', '/'],
  ['read-newyear', '/read.html?theme=new-year-2027'],
  ['read-christmas', '/read.html?theme=christmas-love'],
  ['compatibility', '/compatibility.html'],
]

// data-testid가 있으면 그걸 쓰고, 없으면 지금 마크업으로 찾는다.
const pick = async (page, ids) => {
  for (const s of ids) if (await page.locator(s).count()) return page.locator(s).first()
  return null
}

const report = []
const browser = await chromium.launch()
for (const [vpName, vp] of Object.entries(VIEWPORTS)) {
  const ctx = await browser.newContext({ ...vp, locale: 'ko-KR', reducedMotion: 'reduce' })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

  for (const [name, path] of PAGES) {
    await page.goto(base + path, { waitUntil: 'networkidle' })
    await page.screenshot({ path: `${out}/${vpName}-${name}.png` })
    await page.screenshot({ path: `${out}/${vpName}-${name}-full.png`, fullPage: true })
    // 1화면 검사: 주 CTA가 첫 화면 안에 있는가
    const cta = await pick(page, ['[data-testid=cta-preview]', 'form button[type=submit]'])
    const box = cta ? await cta.boundingBox() : null
    const h = page.viewportSize().height
    report.push({ vp: vpName, page: name, ctaVisibleAboveFold: !!box && box.y + box.height <= h, scrollHeight: await page.evaluate(() => document.documentElement.scrollHeight) })
  }

  // 상단 중앙 여울이: 탭 → poke + 말풍선
  const yeoul = { vp: vpName, page: 'yeoul' }
  const moodOf = () => page.locator('[data-testid=yeoul]').getAttribute('data-mood').catch(() => null)
  await page.goto(base + '/', { waitUntil: 'networkidle' })
  if (await page.locator('[data-testid=yeoul]').count()) {
    yeoul.idle = await moodOf()
    await page.locator('[data-testid=yeoul]').click()
    await page.waitForTimeout(250)
    yeoul.poke = await moodOf()
    yeoul.pokeSay = await page.locator('[data-testid=yeoul-say]').textContent()
    await page.screenshot({ path: `${out}/${vpName}-yeoul-poke.png` })
    await page.evaluate(() => window.scrollTo(0, 600))
    await page.waitForTimeout(2200)
    await page.screenshot({ path: `${out}/${vpName}-yeoul-scrolled.png` })
  }

  // 미리보기 흐름: 입력 → 결과 → (있으면) 결제 시트
  await page.goto(`${base}/read.html?theme=new-year-2027`, { waitUntil: 'networkidle' })
  const nick = await pick(page, ['[data-testid=nickname]', 'input[name=nickname]'])
  if (nick) await nick.fill('윤민')
  const date = await pick(page, ['[data-testid=birth-date]', 'input[name=date]'])
  if (date) (await date.getAttribute('type')) === 'date' ? await date.fill('1996-05-14') : await date.fill('19960514')
  const time = await pick(page, ['[data-testid=birth-time]', 'input[name=time]'])
  if (time && (await time.isVisible())) (await time.getAttribute('type')) === 'time' ? await time.fill('09:30') : await time.fill('0930')
  const place = await pick(page, ['input[name=place]'])
  if (place && (await place.isVisible()) && !(await place.inputValue())) await place.fill('서울')
  yeoul.listen = await moodOf()
  await page.screenshot({ path: `${out}/${vpName}-flow-1-filled.png` })
  const submit = await pick(page, ['[data-testid=cta-preview]', 'form button[type=submit]'])
  const t0 = Date.now()
  await submit?.click()
  await page.waitForTimeout(400)
  yeoul.thinking = await moodOf()
  await page.screenshot({ path: `${out}/${vpName}-flow-2-loading.png` })
  await page.screenshot({ path: `${out}/${vpName}-yeoul-thinking.png` })
  const ok = await page.waitForSelector('[data-testid=result]:not([hidden]), #result:not([hidden])', { timeout: 60000 }).then(() => true, () => false)
  await page.waitForTimeout(300)
  yeoul.happy = await moodOf()
  await page.screenshot({ path: `${out}/${vpName}-yeoul-happy.png` })
  await page.waitForTimeout(2600) // happy와 말풍선이 끝난 뒤의 미리보기
  await page.screenshot({ path: `${out}/${vpName}-flow-3-preview.png` })
  await page.screenshot({ path: `${out}/${vpName}-flow-3-preview-full.png`, fullPage: true })
  const unlock = await pick(page, ['[data-testid=cta-unlock]'])
  if (unlock && (await unlock.isEnabled())) {
    await unlock.click()
    await page.waitForTimeout(600)
    yeoul.date = await moodOf()
    await page.screenshot({ path: `${out}/${vpName}-flow-4-paysheet.png` })
  }
  report.push({ vp: vpName, page: 'flow', resultShown: ok, ms: Date.now() - t0, paySheet: !!unlock, errors })
  report.push(yeoul)
  await ctx.close()
}
await browser.close()
writeFileSync(`${out}/report.json`, JSON.stringify(report, null, 2))
console.log(JSON.stringify(report, null, 2))
console.log(`\n저장: ${out}/`)
