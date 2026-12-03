/** 공유: 링크 보내기와 1080×1350 공유 카드(캔버스). 색은 tokens.css에서 읽는다. */

const token = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim()

export function toast(message: string): void {
  document.querySelector('.toast')?.remove()
  const el = document.createElement('p')
  el.className = 'toast'
  el.setAttribute('role', 'status')
  el.textContent = message
  document.body.append(el)
  window.setTimeout(() => el.remove(), 2600)
}

export async function shareLink(): Promise<void> {
  const data = {
    title: '별사막',
    text: '생일만 알려 주면 여울이가 별을 이어 줘요. 미리보기는 무료예요.',
    url: `${location.origin}/`,
  }
  try {
    if (navigator.share) {
      await navigator.share(data)
      return
    }
    await navigator.clipboard.writeText(data.url)
    toast('링크를 복사했어요. 친구한테 붙여 넣어 주세요.')
  } catch (caught) {
    if (caught instanceof DOMException && caught.name === 'AbortError') return
    toast(`복사가 안 됐어요. 주소는 ${data.url} 이에요.`)
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error(`그림을 못 불렀어요: ${src}`))
    img.src = src
  })
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word
    if (ctx.measureText(next).width <= maxWidth) {
      line = next
      continue
    }
    if (line) lines.push(line)
    line = word
    // 띄어쓰기 없는 긴 낱말은 글자 단위로 자른다
    while (ctx.measureText(line).width > maxWidth) {
      let cut = line.length - 1
      while (cut > 1 && ctx.measureText(line.slice(0, cut)).width > maxWidth) cut--
      lines.push(line.slice(0, cut))
      line = line.slice(cut)
    }
  }
  if (line) lines.push(line)
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines)
    kept[maxLines - 1] = `${kept[maxLines - 1]!.replace(/.$/, '')}…`
    return kept
  }
  return lines
}

function star4(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath()
  ctx.moveTo(x, y - r)
  ctx.quadraticCurveTo(x + r * 0.18, y - r * 0.18, x + r, y)
  ctx.quadraticCurveTo(x + r * 0.18, y + r * 0.18, x, y + r)
  ctx.quadraticCurveTo(x - r * 0.18, y + r * 0.18, x - r, y)
  ctx.quadraticCurveTo(x - r * 0.18, y - r * 0.18, x, y - r)
  ctx.fill()
}

export interface ShareCardData {
  /** '님'까지 붙인 이름 */
  name: string
  title: string
  summary: string
}

/** 밤 배경, 여울이, 이름, 한 줄 요약, 주소. */
export async function drawShareCard(canvas: HTMLCanvasElement, data: ShareCardData): Promise<void> {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const W = canvas.width
  const H = canvas.height
  const display = '"Jua", "Pretendard Variable", sans-serif'
  const body = '"Pretendard Variable", Pretendard, sans-serif'
  await Promise.all([document.fonts.load(`72px ${display}`, data.name + data.summary), document.fonts.load(`600 36px ${body}`, data.title)]).catch(() => undefined)

  const sky = ctx.createLinearGradient(0, 0, 0, H)
  sky.addColorStop(0, token('--c-void'))
  sky.addColorStop(0.5, token('--c-night-1'))
  sky.addColorStop(1, token('--c-night'))
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, W, H)

  // 점 별: 자리는 고정이다(저장할 때마다 같은 그림)
  ctx.fillStyle = token('--c-sand-2')
  for (let i = 0; i < 46; i++) {
    const x = (i * 197 + 61) % W
    const y = (i * 131 + 37) % 350
    ctx.globalAlpha = 0.35 + ((i * 7) % 6) / 10
    ctx.beginPath()
    ctx.arc(x, y, 1.5 + (i % 3), 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.globalAlpha = 1

  // 별자리 선
  const points: Array<[number, number]> = [[120, 250], [250, 170], [400, 230], [530, 130], [700, 210]]
  ctx.strokeStyle = token('--c-constellation')
  ctx.lineWidth = 4
  ctx.beginPath()
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
  ctx.stroke()
  ctx.fillStyle = token('--c-gold')
  points.forEach(([x, y], i) => star4(ctx, x, y, i % 2 ? 22 : 16))

  // 초승달: 작은 캔버스에서 원을 파낸 뒤 올린다
  const moon = document.createElement('canvas')
  moon.width = moon.height = 140
  const mctx = moon.getContext('2d')
  if (mctx) {
    mctx.fillStyle = token('--c-gold')
    mctx.beginPath()
    mctx.arc(70, 70, 64, 0, Math.PI * 2)
    mctx.fill()
    mctx.globalCompositeOperation = 'destination-out'
    mctx.beginPath()
    mctx.arc(98, 44, 56, 0, Math.PI * 2)
    mctx.fill()
    ctx.drawImage(moon, 850, 110)
  }

  // 언덕 2겹
  ctx.fillStyle = token('--c-dune-2')
  ctx.beginPath()
  ctx.moveTo(0, 1010)
  ctx.bezierCurveTo(260, 900, 520, 900, 760, 990)
  ctx.bezierCurveTo(900, 1040, 1000, 1000, W, 960)
  ctx.lineTo(W, H)
  ctx.lineTo(0, H)
  ctx.fill()
  ctx.fillStyle = token('--c-dune-1')
  ctx.beginPath()
  ctx.moveTo(0, 1120)
  ctx.bezierCurveTo(300, 1060, 560, 1130, 800, 1070)
  ctx.bezierCurveTo(920, 1040, 1010, 1060, W, 1090)
  ctx.lineTo(W, H)
  ctx.lineTo(0, H)
  ctx.fill()

  try {
    const fox = await loadImage('/yeoul/hero@3x.webp')
    const height = 400
    const width = (fox.naturalWidth / fox.naturalHeight) * height
    ctx.drawImage(fox, 1010 - width, 690, width, height)
  } catch {
    /* 그림이 없어도 글자는 남긴다 */
  }

  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = token('--c-gold')
  ctx.font = `600 38px ${body}`
  ctx.fillText(data.title, 90, 420)
  ctx.fillStyle = token('--c-sand')
  ctx.font = `76px ${display}`
  ctx.fillText(wrapLines(ctx, `${data.name}의 별`, 900, 1)[0] ?? '', 90, 520)

  ctx.fillStyle = token('--c-sand-2')
  ctx.font = `52px ${display}`
  wrapLines(ctx, data.summary, 880, 4).forEach((line, i) => ctx.fillText(line, 90, 640 + i * 76))

  ctx.fillStyle = token('--c-sand')
  ctx.font = `64px ${display}`
  ctx.fillText('별사막', 90, 1230)
  ctx.fillStyle = token('--c-muted-on-night')
  ctx.font = `500 34px ${body}`
  ctx.fillText('byeolsamak.com · 미리보기 무료', 90, 1284)
}

export function saveCanvas(canvas: HTMLCanvasElement, filename: string): void {
  canvas.toBlob((blob) => {
    if (!blob) {
      toast('이미지를 만들지 못했어요.')
      return
    }
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    document.body.append(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    toast('공유 카드를 저장했어요.')
  }, 'image/png')
}
