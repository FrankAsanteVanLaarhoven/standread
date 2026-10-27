"use client"

import { useEffect, useRef } from "react"

const GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789{}[]()<>/#%&*+-=:;,.?"
const BG = "#0c100e"
const FIELD = "rgba(154, 170, 158, 0.16)"
const BODY = "rgba(236, 242, 234, 0.96)"
const STRIKE = "rgba(196, 255, 214, 1)"

type V = { x: number; y: number }
type Body = {
  head: V
  neck: V
  hip: V
  elbowL: V
  handL: V
  elbowR: V
  handR: V
  kneeL: V
  footL: V
  kneeR: V
  footR: V
  ball: V
}
type Frame = { t: number; body: Body }

const POINTS = [
  "head",
  "neck",
  "hip",
  "elbowL",
  "handL",
  "elbowR",
  "handR",
  "kneeL",
  "footL",
  "kneeR",
  "footR",
  "ball",
] as const

function v(x: number, y: number): V {
  return { x, y }
}

function body(parts: number[]): Body {
  const out = {} as Body
  POINTS.forEach((key, i) => {
    out[key] = v(parts[i * 2], parts[i * 2 + 1])
  })
  return out
}

/**
 * Slow-motion bicycle over the boot. The order is the real one: a dip, an
 * arm swing, both feet leaving the ground, the body laying back, the lead
 * leg chambering, the striking leg whipping through, then the ball dropping
 * into the top corner while the body is still in the air.
 */
const BICYCLE: Frame[] = [
  {
    t: 0,
    body: body([
      0.06, 1.76, 0.02, 1.54, 0, 0.96,
      -0.18, 1.3, -0.08, 1.04, 0.24, 1.28, 0.14, 1.02,
      -0.08, 0.5, -0.02, 0.04, 0.12, 0.5, 0.18, 0.04,
      1.05, 1.72,
    ]),
  },
  {
    t: 0.14,
    body: body([
      -0.02, 1.56, -0.02, 1.34, 0.02, 0.78,
      -0.24, 1.12, -0.16, 0.84, 0.22, 1.16, 0.12, 0.88,
      -0.22, 0.38, 0.02, 0, 0.28, 0.38, 0.08, 0,
      0.88, 1.88,
    ]),
  },
  {
    t: 0.28,
    body: body([
      -0.22, 1.76, -0.06, 1.6, 0.04, 1.05,
      -0.34, 1.78, -0.22, 2.04, 0.16, 1.82, 0.28, 2.06,
      -0.06, 0.62, -0.02, 0.18, 0.22, 0.64, 0.12, 0.22,
      0.7, 2.02,
    ]),
  },
  {
    t: 0.42,
    body: body([
      -0.52, 1.48, -0.32, 1.58, 0.08, 1.14,
      -0.55, 1.32, -0.72, 1.08, -0.05, 1.72, 0.12, 1.92,
      -0.08, 1.55, -0.38, 1.88, 0.32, 0.78, 0.18, 0.38,
      0.52, 2.12,
    ]),
  },
  {
    t: 0.56,
    body: body([
      -0.64, 1.12, -0.46, 1.28, 0.12, 1.18,
      -0.7, 1.02, -0.88, 0.76, -0.18, 1.48, 0.02, 1.64,
      -0.05, 1.58, -0.38, 1.86, 0.32, 1.58, 0.08, 1.96,
      0.4, 2.22,
    ]),
  },
  {
    t: 0.7,
    body: body([
      -0.62, 1.04, -0.44, 1.2, 0.14, 1.16,
      -0.66, 0.96, -0.84, 0.7, -0.16, 1.42, 0.04, 1.58,
      -0.08, 1.52, -0.46, 1.74, 0.22, 1.58, 0.32, 2.02,
      0.52, 2.22,
    ]),
  },
  {
    t: 0.84,
    body: body([
      -0.6, 0.84, -0.4, 1.02, 0.16, 1.02,
      -0.62, 0.78, -0.78, 0.52, -0.12, 1.24, 0.08, 1.44,
      -0.08, 1.42, -0.42, 1.7, 0.3, 1.48, 0.48, 1.88,
      1.55, 1.92,
    ]),
  },
  {
    t: 1,
    body: body([
      -0.56, 0.7, -0.36, 0.88, 0.18, 0.92,
      -0.58, 0.64, -0.72, 0.38, -0.08, 1.08, 0.1, 1.28,
      -0.02, 1.32, -0.36, 1.6, 0.34, 1.36, 0.52, 1.74,
      2.72, 1.52,
    ]),
  },
]

/** The keeper holds his line through contact, then dives short of the corner. */
const KEEPER: Frame[] = [
  {
    t: 0,
    body: body([
      2.2, 1.48, 2.22, 1.26, 2.26, 0.72,
      2, 1.05, 1.9, 0.82, 2.46, 1.08, 2.56, 0.86,
      2.1, 0.36, 2.04, 0.02, 2.44, 0.38, 2.52, 0.02,
      2.26, 0.72,
    ]),
  },
  {
    t: 0.7,
    body: body([
      2.24, 1.42, 2.24, 1.22, 2.26, 0.66,
      1.98, 1.02, 1.88, 0.78, 2.5, 1.06, 2.62, 0.88,
      2.08, 0.32, 2.02, 0.02, 2.46, 0.34, 2.54, 0.02,
      2.26, 0.66,
    ]),
  },
  {
    t: 0.84,
    body: body([
      2.54, 1.22, 2.38, 1.08, 2, 0.68,
      2.12, 0.88, 1.98, 0.64, 2.58, 1.22, 2.72, 1.36,
      1.72, 0.46, 1.8, 0.08, 1.78, 0.58, 1.66, 0.22,
      2, 0.68,
    ]),
  },
  {
    t: 1,
    body: body([
      2.74, 1, 2.55, 0.86, 2.2, 0.7,
      2.28, 0.68, 2.1, 0.44, 2.78, 1.08, 2.62, 1.32,
      1.82, 0.48, 1.66, 0.12, 1.78, 0.62, 1.66, 0.22,
      2.2, 0.7,
    ]),
  },
]

const GOAL = { x0: 1.62, x1: 2.96, y1: 1.78 }

function smooth(t: number) {
  const x = Math.min(1, Math.max(0, t))
  return x * x * (3 - 2 * x)
}

function mix(a: Body, b: Body, t: number): Body {
  const out = {} as Body
  for (const key of POINTS) {
    out[key] = v(a[key].x + (b[key].x - a[key].x) * t, a[key].y + (b[key].y - a[key].y) * t)
  }
  return out
}

function sample(frames: Frame[], t: number): Body {
  const time = Math.min(1, Math.max(0, t))
  for (let i = 0; i < frames.length - 1; i++) {
    const a = frames[i]
    const b = frames[i + 1]
    if (time <= b.t) {
      const span = b.t - a.t || 1
      return mix(a.body, b.body, smooth((time - a.t) / span))
    }
  }
  return frames[frames.length - 1].body
}

function glyphAt(index: number, tick: number) {
  return GLYPHS[(index * 17 + tick) % GLYPHS.length]
}

const POST = "rgba(232, 240, 234, 0.94)"
const NET = "rgba(176, 196, 184, 0.5)"

function sceneBox() {
  let minX = GOAL.x0 - 0.16
  let maxX = GOAL.x1 + 0.16
  let maxY = GOAL.y1 + 0.12
  for (const frames of [BICYCLE, KEEPER]) {
    for (const frame of frames) {
      for (const key of POINTS) {
        if (key === "ball" && frames === KEEPER) continue
        const p = frame.body[key]
        const pad = key === "ball" ? 0.28 : 0.4
        minX = Math.min(minX, p.x - pad)
        maxX = Math.max(maxX, p.x + pad)
        maxY = Math.max(maxY, p.y + pad)
      }
    }
  }
  return { minX, maxX, maxY }
}

const SCENE = sceneBox()

/**
 * Boot field in the Inception treatment: dim monospace glyphs, and one
 * airborne bicycle kick drawn in the brighter glyphs. The ball leaves the
 * foot and finishes in the top corner. A goal frame and a diving keeper
 * sit on the same ground line.
 */
export function MatrixSplash() {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext("2d")
    if (!ctx) return
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    let raf = 0
    let stopped = false
    const started = performance.now()
    const field = document.createElement("canvas")
    const fieldCtx = field.getContext("2d")
    const mask = document.createElement("canvas")
    const maskCtx = mask.getContext("2d", { willReadFrequently: true })
    if (!fieldCtx || !maskCtx) return
    let fieldCols = 0
    let fieldCell = 11
    let paintedFont = ""

    const paintFieldCell = (x: number, y: number, tick: number) => {
      const index = y * fieldCols + x
      fieldCtx.fillStyle = BG
      fieldCtx.fillRect(x * fieldCell, y * fieldCell, fieldCell + 0.5, fieldCell + 0.5)
      fieldCtx.fillStyle = FIELD
      fieldCtx.fillText(glyphAt(index, tick), x * fieldCell + fieldCell / 2, y * fieldCell + fieldCell / 2)
    }

    const stamp = (
      pose: Body,
      origin: number,
      ground: number,
      scale: number,
      cell: number,
      cols: number,
      rows: number,
      tick: number,
      gloves = false,
    ) => {
      let minX = Infinity
      let minY = Infinity
      let maxX = -Infinity
      let maxY = -Infinity
      const project = (p: V) => ({
        x: origin + p.x * scale,
        y: ground - p.y * scale,
      })
      for (const key of POINTS) {
        if (key === "ball") continue
        const s = project(pose[key])
        minX = Math.min(minX, s.x)
        minY = Math.min(minY, s.y)
        maxX = Math.max(maxX, s.x)
        maxY = Math.max(maxY, s.y)
      }
      const pad = 0.5 * scale
      minX -= pad
      minY -= pad
      maxX += pad
      maxY += pad
      const mw = Math.max(2, Math.ceil(maxX - minX))
      const mh = Math.max(2, Math.ceil(maxY - minY))
      mask.width = mw
      mask.height = mh
      maskCtx.fillStyle = "#ffffff"
      const X = (p: V) => project(p).x - minX
      const Y = (p: V) => project(p).y - minY
      const taper = (a: V, b: V, w0: number, w1: number) => {
        const ax = X(a)
        const ay = Y(a)
        const bx = X(b)
        const by = Y(b)
        const dx = bx - ax
        const dy = by - ay
        const len = Math.hypot(dx, dy) || 1
        const ux = -dy / len
        const uy = dx / len
        const r0 = Math.max(2.5, w0 * scale)
        const r1 = Math.max(2.5, w1 * scale)
        maskCtx.beginPath()
        maskCtx.moveTo(ax + ux * r0, ay + uy * r0)
        maskCtx.lineTo(bx + ux * r1, by + uy * r1)
        maskCtx.lineTo(bx - ux * r1, by - uy * r1)
        maskCtx.lineTo(ax - ux * r0, ay - uy * r0)
        maskCtx.closePath()
        maskCtx.fill()
        maskCtx.beginPath()
        maskCtx.arc(ax, ay, r0, 0, Math.PI * 2)
        maskCtx.fill()
        maskCtx.beginPath()
        maskCtx.arc(bx, by, r1, 0, Math.PI * 2)
        maskCtx.fill()
      }
      const footShape = (knee: V, ankle: V) => {
        const dx = ankle.x - knee.x
        const dy = ankle.y - knee.y
        const len = Math.hypot(dx, dy) || 1
        const ux = dx / len
        const uy = dy / len
        const heel = v(ankle.x - ux * 0.08, ankle.y - uy * 0.04)
        const toe = v(ankle.x + ux * 0.26, ankle.y + uy * 0.08)
        taper(heel, ankle, 0.065, 0.09)
        taper(ankle, toe, 0.09, 0.04)
      }
      const dx = pose.neck.x - pose.hip.x
      const dy = pose.neck.y - pose.hip.y
      const len = Math.hypot(dx, dy) || 1
      const bx = -dy / len
      const by = dx / len
      const waist = v(pose.hip.x + dx * 0.4, pose.hip.y + dy * 0.4)
      const chest = v(pose.hip.x + dx * 0.7 - bx * 0.05, pose.hip.y + dy * 0.7 - by * 0.05)
      const shoulderL = v(pose.neck.x + bx * 0.14, pose.neck.y + by * 0.14)
      const shoulderR = v(pose.neck.x - bx * 0.14, pose.neck.y - by * 0.14)

      taper(pose.hip, pose.kneeL, 0.17, 0.1)
      taper(pose.kneeL, pose.footL, 0.11, 0.055)
      taper(pose.hip, pose.kneeR, 0.17, 0.1)
      taper(pose.kneeR, pose.footR, 0.11, 0.055)
      taper(pose.kneeL, pose.kneeL, 0.075, 0.075)
      taper(pose.kneeR, pose.kneeR, 0.075, 0.075)
      footShape(pose.kneeL, pose.footL)
      footShape(pose.kneeR, pose.footR)
      taper(shoulderL, pose.elbowL, 0.085, 0.065)
      taper(pose.elbowL, pose.handL, 0.06, 0.042)
      taper(shoulderR, pose.elbowR, 0.085, 0.065)
      taper(pose.elbowR, pose.handR, 0.06, 0.042)
      taper(pose.handL, pose.handL, gloves ? 0.07 : 0.045, gloves ? 0.07 : 0.045)
      taper(pose.handR, pose.handR, gloves ? 0.07 : 0.045, gloves ? 0.07 : 0.045)
      taper(pose.hip, waist, 0.2, 0.145)
      taper(waist, pose.neck, 0.16, 0.2)
      taper(chest, chest, 0.13, 0.13)
      taper(shoulderL, shoulderR, 0.11, 0.11)
      taper(pose.neck, pose.head, 0.085, 0.1)
      const hx = X(pose.head)
      const hy = Y(pose.head)
      const nx = X(pose.neck)
      const ny = Y(pose.neck)
      maskCtx.beginPath()
      maskCtx.ellipse(hx, hy, 0.2 * scale, 0.15 * scale, Math.atan2(hy - ny, hx - nx), 0, Math.PI * 2)
      maskCtx.fill()
      taper(
        v(pose.head.x * 0.62 + pose.neck.x * 0.38 - bx * 0.05, pose.head.y * 0.62 + pose.neck.y * 0.38 - by * 0.05),
        v(pose.head.x * 0.62 + pose.neck.x * 0.38 - bx * 0.05, pose.head.y * 0.62 + pose.neck.y * 0.38 - by * 0.05),
        0.07,
        0.07,
      )

      const data = maskCtx.getImageData(0, 0, mw, mh).data
      const x0 = Math.max(0, Math.floor(minX / cell))
      const x1 = Math.min(cols - 1, Math.ceil(maxX / cell))
      const y0 = Math.max(0, Math.floor(minY / cell))
      const y1 = Math.min(rows - 1, Math.ceil(maxY / cell))
      for (let gy = y0; gy <= y1; gy++) {
        for (let gx = x0; gx <= x1; gx++) {
          let alpha = 0
          let red = 0
          let green = 0
          for (const ox of [0.32, 0.68]) {
            for (const oy of [0.32, 0.68]) {
              const ix = Math.round(gx * cell + cell * ox - minX)
              const iy = Math.round(gy * cell + cell * oy - minY)
              if (ix < 0 || iy < 0 || ix >= mw || iy >= mh) continue
              const i = (iy * mw + ix) * 4
              if (data[i + 3] > alpha) {
                alpha = data[i + 3]
                red = data[i]
                green = data[i + 1]
              }
            }
          }
          if (alpha < 36) continue
          ctx.globalAlpha = 1
          ctx.fillStyle = BG
          ctx.fillRect(gx * cell, gy * cell, cell + 0.5, cell + 0.5)
          ctx.globalAlpha = alpha > 150 ? 1 : 0.62
          ctx.fillStyle = green > red + 40 ? STRIKE : BODY
          ctx.fillText(glyphAt(gy * cols + gx, tick), gx * cell + cell / 2, gy * cell + cell / 2)
        }
      }
      ctx.globalAlpha = 1
    }

    const draw = (now: number) => {
      if (stopped) return
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const width = canvas.clientWidth
      const height = canvas.clientHeight
      if (width < 2 || height < 2) {
        raf = requestAnimationFrame(draw)
        return
      }
      const pxW = Math.floor(width * dpr)
      const pxH = Math.floor(height * dpr)
      if (canvas.width !== pxW || canvas.height !== pxH) {
        canvas.width = pxW
        canvas.height = pxH
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const cell = width < 720 ? 8 : 11
      const cols = Math.ceil(width / cell)
      const rows = Math.ceil(height / cell)
      const tick = reduce ? 4 : Math.floor(now / 70)
      const fontFamily = getComputedStyle(canvas).fontFamily || "ui-monospace, monospace"
      if (field.width !== width || field.height !== height || fieldCell !== cell || paintedFont !== fontFamily) {
        field.width = width
        field.height = height
        fieldCols = cols
        fieldCell = cell
        paintedFont = fontFamily
        fieldCtx.font = `${Math.floor(cell * 0.82)}px ${fontFamily}`
        fieldCtx.textAlign = "center"
        fieldCtx.textBaseline = "middle"
        fieldCtx.fillStyle = BG
        fieldCtx.fillRect(0, 0, width, height)
        for (let y = 0; y < rows; y++) {
          for (let x = 0; x < cols; x++) paintFieldCell(x, y, 1)
        }
      } else if (!reduce) {
        for (let n = 0; n < 90; n++) {
          paintFieldCell(Math.floor(Math.random() * cols), Math.floor(Math.random() * rows), tick)
        }
      }
      ctx.drawImage(field, 0, 0, width, height)
      ctx.font = `${Math.floor(cell * 0.82)}px ${fontFamily}`
      ctx.textAlign = "center"
      ctx.textBaseline = "middle"

      const elapsed = reduce ? 1 : Math.min(1, (now - started) / 8200)
      const narrow = width < 720
      const marginTop = narrow ? 18 : 24
      const marginBottom = narrow ? 168 : 104
      const spanX = SCENE.maxX - SCENE.minX
      const scale = Math.min((width - (narrow ? 12 : 48)) / spanX, (height - marginTop - marginBottom) / SCENE.maxY)
      const origin = width / 2 - ((SCENE.minX + SCENE.maxX) / 2) * scale
      const ground = height - marginBottom
      const worldX = (x: number) => origin + x * scale
      const worldY = (y: number) => ground - y * scale
      const paintCell = (gx: number, gy: number, color: string, alpha: number) => {
        if (gx < 0 || gy < 0 || gx >= cols || gy >= rows) return
        ctx.globalAlpha = 1
        ctx.fillStyle = BG
        ctx.fillRect(gx * cell, gy * cell, cell + 0.5, cell + 0.5)
        ctx.globalAlpha = alpha
        ctx.fillStyle = color
        ctx.fillText(glyphAt(gy * cols + gx, tick), gx * cell + cell / 2, gy * cell + cell / 2)
      }
      const left = worldX(GOAL.x0)
      const right = worldX(GOAL.x1)
      const top = worldY(GOAL.y1)
      const bottom = worldY(0)
      const netX0 = Math.max(0, Math.floor(left / cell))
      const netX1 = Math.min(cols - 1, Math.ceil(right / cell))
      const netY0 = Math.max(0, Math.floor(top / cell))
      const netY1 = Math.min(rows - 1, Math.ceil(bottom / cell))
      for (let gy = netY0; gy <= netY1; gy++) {
        for (let gx = netX0; gx <= netX1; gx++) {
          const cx = gx * cell + cell / 2
          const cy = gy * cell + cell / 2
          if (cx <= left + cell || cx >= right - cell || cy <= top + cell || cy >= bottom - cell) continue
          if ((gx + gy) % 3 !== 0) continue
          paintCell(gx, gy, NET, 0.85)
        }
      }
      const paintSegment = (ax: number, ay: number, bx: number, by: number, halfM: number) => {
        const xA = worldX(ax)
        const yA = worldY(ay)
        const xB = worldX(bx)
        const yB = worldY(by)
        const reach = Math.max(cell * 0.65, halfM * scale)
        const pad = reach + cell
        const gx0 = Math.max(0, Math.floor((Math.min(xA, xB) - pad) / cell))
        const gx1 = Math.min(cols - 1, Math.ceil((Math.max(xA, xB) + pad) / cell))
        const gy0 = Math.max(0, Math.floor((Math.min(yA, yB) - pad) / cell))
        const gy1 = Math.min(rows - 1, Math.ceil((Math.max(yA, yB) + pad) / cell))
        const abx = xB - xA
        const aby = yB - yA
        const ab2 = abx * abx + aby * aby || 1
        for (let gy = gy0; gy <= gy1; gy++) {
          for (let gx = gx0; gx <= gx1; gx++) {
            const px = gx * cell + cell / 2
            const py = gy * cell + cell / 2
            const t = Math.max(0, Math.min(1, ((px - xA) * abx + (py - yA) * aby) / ab2))
            const dx = px - (xA + abx * t)
            const dy = py - (yA + aby * t)
            if (dx * dx + dy * dy > reach * reach) continue
            paintCell(gx, gy, POST, 1)
          }
        }
      }
      paintSegment(GOAL.x0, 0, GOAL.x0, GOAL.y1, 0.07)
      paintSegment(GOAL.x1, 0, GOAL.x1, GOAL.y1, 0.07)
      paintSegment(GOAL.x0, GOAL.y1, GOAL.x1, GOAL.y1, 0.07)
      const kicker = sample(BICYCLE, elapsed)
      const keeper = sample(KEEPER, elapsed)
      stamp(keeper, origin, ground, scale, cell, cols, rows, tick, true)
      stamp(kicker, origin, ground, scale, cell, cols, rows, tick)
      const ballX = worldX(kicker.ball.x)
      const ballY = worldY(kicker.ball.y)
      const ballR = 0.18 * scale
      const bx0 = Math.max(0, Math.floor((ballX - ballR) / cell))
      const bx1 = Math.min(cols - 1, Math.ceil((ballX + ballR) / cell))
      const by0 = Math.max(0, Math.floor((ballY - ballR) / cell))
      const by1 = Math.min(rows - 1, Math.ceil((ballY + ballR) / cell))
      for (let gy = by0; gy <= by1; gy++) {
        for (let gx = bx0; gx <= bx1; gx++) {
          const dx = gx * cell + cell / 2 - ballX
          const dy = gy * cell + cell / 2 - ballY
          if (dx * dx + dy * dy > ballR * ballR) continue
          paintCell(gx, gy, STRIKE, 1)
        }
      }
      ctx.globalAlpha = 1
      if (!reduce) raf = requestAnimationFrame(draw)
    }

    raf = requestAnimationFrame(draw)
    return () => {
      stopped = true
      cancelAnimationFrame(raf)
    }
  }, [])

  return <canvas ref={ref} className="absolute inset-0 h-full w-full font-mono" aria-hidden="true" />
}
