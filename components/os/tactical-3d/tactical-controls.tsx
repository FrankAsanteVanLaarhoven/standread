"use client"

import { useFrame } from "@react-three/fiber"
import { useEffect, useRef } from "react"
import * as THREE from "three"
import { toTokenCoords, toWorld } from "@/lib/tactical/geometry"
import type { ScenePlayer } from "./stadium-scene"

const MOVE_SPEED = 30 // world units / second at full deflection
const DEADZONE = 0.16

export interface TacticalControlsProps {
  enabled: boolean
  selectedId: string | null
  players: ScenePlayer[]
  onMovePlayer: (id: string, x: number, y: number) => void
  onSelect: (id: string | null) => void
  /** Reports gamepad connection state up to the UI. */
  onGamepad?: (connected: boolean, label: string | null) => void
}

/**
 * In-Canvas driver for keyboard + gamepad control of the SELECTED player.
 * Movement is camera-relative (stick/keys up = away from the camera) so it
 * feels like a console football game regardless of orbit angle.
 */
export function TacticalControls({ enabled, selectedId, players, onMovePlayer, onSelect, onGamepad }: TacticalControlsProps) {
  const keys = useRef<Set<string>>(new Set())
  const selRef = useRef(selectedId)
  const playersRef = useRef(players)
  const enabledRef = useRef(enabled)
  const moveRef = useRef(onMovePlayer)
  const selectRef = useRef(onSelect)
  const padIndex = useRef<number | null>(null)
  const prevBumpers = useRef<{ l: boolean; r: boolean }>({ l: false, r: false })

  selRef.current = selectedId
  playersRef.current = players
  enabledRef.current = enabled
  moveRef.current = onMovePlayer
  selectRef.current = onSelect

  // Cycle selection through the roster (used by Tab and shoulder buttons).
  function cycle(dir: 1 | -1) {
    const list = playersRef.current
    if (!list.length) return
    const idx = list.findIndex((p) => p.playerId === selRef.current)
    const next = (idx + dir + list.length) % list.length
    selectRef.current(list[next].playerId)
  }

  useEffect(() => {
    function typingTarget() {
      const el = document.activeElement as HTMLElement | null
      return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable)
    }
    function down(e: KeyboardEvent) {
      if (typingTarget()) return
      const k = e.key.toLowerCase()
      if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", "tab"].includes(k)) {
        if (k === "tab") {
          e.preventDefault()
          cycle(e.shiftKey ? -1 : 1)
          return
        }
        if (k.startsWith("arrow")) e.preventDefault()
        keys.current.add(k)
      }
    }
    function up(e: KeyboardEvent) {
      keys.current.delete(e.key.toLowerCase())
    }
    function onConnect(e: GamepadEvent) {
      padIndex.current = e.gamepad.index
      onGamepad?.(true, e.gamepad.id)
    }
    function onDisconnect() {
      padIndex.current = null
      onGamepad?.(false, null)
    }
    window.addEventListener("keydown", down)
    window.addEventListener("keyup", up)
    window.addEventListener("gamepadconnected", onConnect)
    window.addEventListener("gamepaddisconnected", onDisconnect)
    // Pick up an already-connected pad.
    const existing = navigator.getGamepads?.().find((g) => g)
    if (existing) {
      padIndex.current = existing.index
      onGamepad?.(true, existing.id)
    }
    return () => {
      window.removeEventListener("keydown", down)
      window.removeEventListener("keyup", up)
      window.removeEventListener("gamepadconnected", onConnect)
      window.removeEventListener("gamepaddisconnected", onDisconnect)
    }
  }, [onGamepad])

  useFrame((state, dt) => {
    if (!enabledRef.current) return
    let ix = 0
    let iy = 0

    const k = keys.current
    if (k.has("a") || k.has("arrowleft")) ix -= 1
    if (k.has("d") || k.has("arrowright")) ix += 1
    if (k.has("w") || k.has("arrowup")) iy -= 1
    if (k.has("s") || k.has("arrowdown")) iy += 1

    // Gamepad: left stick moves, shoulder buttons cycle selection (edge-detected).
    if (padIndex.current !== null) {
      const gp = navigator.getGamepads?.()[padIndex.current]
      if (gp) {
        const lx = gp.axes[0] ?? 0
        const ly = gp.axes[1] ?? 0
        if (Math.abs(lx) > DEADZONE) ix += lx
        if (Math.abs(ly) > DEADZONE) iy += ly
        const lb = gp.buttons[4]?.pressed ?? false
        const rb = gp.buttons[5]?.pressed ?? false
        if (lb && !prevBumpers.current.l) cycle(-1)
        if (rb && !prevBumpers.current.r) cycle(1)
        prevBumpers.current = { l: lb, r: rb }
      }
    }

    if (ix === 0 && iy === 0) return
    const id = selRef.current
    if (!id) return
    const p = playersRef.current.find((pp) => pp.playerId === id)
    if (!p) return

    // Camera-relative basis projected onto the ground plane.
    const fwd = new THREE.Vector3()
    state.camera.getWorldDirection(fwd)
    fwd.y = 0
    fwd.normalize()
    const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize()

    const mag = Math.min(1, Math.hypot(ix, iy))
    const delta = new THREE.Vector3().addScaledVector(right, ix).addScaledVector(fwd, -iy)
    if (delta.lengthSq() > 0) delta.normalize().multiplyScalar(MOVE_SPEED * mag * dt)

    const [wx, wz] = toWorld(p.x, p.y)
    const { x, y } = toTokenCoords(wx + delta.x, wz + delta.z)
    moveRef.current(id, x, y)
  })

  return null
}
