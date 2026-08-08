"use client"

import { useMemo } from "react"
import * as THREE from "three"
import type { PitchTheme } from "@/lib/tactical/fantasy"
import { PITCH_LENGTH, PITCH_MARGIN, PITCH_WIDTH } from "@/lib/tactical/geometry"

/**
 * The playing surface: a single plane textured with mown stripes + regulation
 * markings, drawn to a canvas so the lines stay crisp at any camera distance.
 */
export function PitchMesh({ theme }: { theme: PitchTheme }) {
  const texture = useMemo(() => makePitchTexture(theme), [theme])

  const totalL = PITCH_LENGTH + PITCH_MARGIN * 2
  const totalW = PITCH_WIDTH + PITCH_MARGIN * 2

  return (
    <group>
      {/* Grass surround (solid, below the marked pitch) */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]} receiveShadow>
        <planeGeometry args={[totalL, totalW]} />
        <meshStandardMaterial color={theme.grass} roughness={1} metalness={0} />
      </mesh>
      {/* Marked pitch */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow>
        <planeGeometry args={[PITCH_LENGTH, PITCH_WIDTH]} />
        <meshStandardMaterial map={texture} roughness={0.95} metalness={0} />
      </mesh>
    </group>
  )
}

function makePitchTexture(theme: PitchTheme): THREE.CanvasTexture {
  const W = 1680
  const H = 1088
  const canvas = document.createElement("canvas")
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext("2d")!

  // Mown stripes along the length.
  const stripes = 18
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? theme.grass : theme.grassStripe
    ctx.fillRect((i / stripes) * W, 0, W / stripes + 1, H)
  }

  // Markings.
  const scale = W / PITCH_LENGTH
  ctx.strokeStyle = theme.line
  ctx.lineWidth = Math.max(2, W / 500)
  ctx.globalAlpha = 0.92
  const m = 10 // inner inset in px

  // Outer boundary
  ctx.strokeRect(m, m, W - m * 2, H - m * 2)
  // Halfway line
  ctx.beginPath()
  ctx.moveTo(W / 2, m)
  ctx.lineTo(W / 2, H - m)
  ctx.stroke()
  // Centre circle + spot
  ctx.beginPath()
  ctx.arc(W / 2, H / 2, 9.15 * scale, 0, Math.PI * 2)
  ctx.stroke()
  dot(ctx, W / 2, H / 2, scale)

  // Penalty + goal boxes, spots, arcs on both ends.
  drawBox(ctx, "left", W, H, scale, m)
  drawBox(ctx, "right", W, H, scale, m)

  const tex = new THREE.CanvasTexture(canvas)
  tex.anisotropy = 8
  tex.needsUpdate = true
  return tex
}

function dot(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number) {
  ctx.save()
  ctx.fillStyle = ctx.strokeStyle
  ctx.beginPath()
  ctx.arc(x, y, Math.max(2, 0.35 * scale), 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

function drawBox(
  ctx: CanvasRenderingContext2D,
  side: "left" | "right",
  W: number,
  H: number,
  scale: number,
  m: number,
) {
  const penW = 16.5 * scale
  const penH = 40.3 * scale
  const goalW = 5.5 * scale
  const goalH = 18.3 * scale
  const spot = 11 * scale
  const cy = H / 2
  if (side === "left") {
    ctx.strokeRect(m, cy - penH / 2, penW, penH)
    ctx.strokeRect(m, cy - goalH / 2, goalW, goalH)
    dot(ctx, m + spot, cy, scale)
    ctx.beginPath()
    ctx.arc(m + spot, cy, 9.15 * scale, -Math.PI / 2.6, Math.PI / 2.6)
    ctx.stroke()
  } else {
    ctx.strokeRect(W - m - penW, cy - penH / 2, penW, penH)
    ctx.strokeRect(W - m - goalW, cy - goalH / 2, goalW, goalH)
    dot(ctx, W - m - spot, cy, scale)
    ctx.beginPath()
    ctx.arc(W - m - spot, cy, 9.15 * scale, Math.PI - Math.PI / 2.6, Math.PI + Math.PI / 2.6)
    ctx.stroke()
  }
}
