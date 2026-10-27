"use client"

import { OrbitControls } from "@react-three/drei"
import { useFrame, useThree } from "@react-three/fiber"
import { useEffect, useRef } from "react"
import * as THREE from "three"

export type CameraMode = "broadcast" | "eagle" | "drone" | "bench" | "free"

/**
 * The handle drei's `OrbitControls` exposes.
 *
 * Derived from the component rather than hand-written or typed `any`: the same
 * ref is handed to `<OrbitControls>` itself, so any structural type narrow
 * enough to describe what this rig touches is too narrow to satisfy that — and
 * a bespoke one would drift the moment drei changed. This one cannot.
 */
export type OrbitControlsHandle = React.ComponentRef<typeof OrbitControls>

export const CAMERA_MODES: { id: CameraMode; label: string }[] = [
  { id: "broadcast", label: "Broadcast" },
  { id: "eagle", label: "Eagle-eye" },
  { id: "drone", label: "Drone" },
  { id: "bench", label: "Bench cam" },
  { id: "free", label: "Free orbit" },
]

interface Pose {
  pos: [number, number, number]
  look: [number, number, number]
  /** Whether to hand control back to OrbitControls once the fly-to completes. */
  release: boolean
}

const POSES: Record<Exclude<CameraMode, "drone" | "free">, Pose> = {
  // Classic TV angle from the main (north, +Z) stand.
  broadcast: { pos: [0, 40, 104], look: [0, 2, 0], release: true },
  // Straight-down tactical view — held (top-down fights OrbitControls limits).
  eagle: { pos: [0, 172, 0.01], look: [0, 0, 0], release: false },
  // Low, close on the main-stand touchline benches.
  bench: { pos: [-2, 9, 58], look: [-12, 3, 34], release: false },
}

/**
 * Drives the camera for the cinematic presets. `free` hands full control to
 * OrbitControls; `drone` continuously orbits; the rest fly to a fixed pose and
 * (optionally) release control back to the user.
 */
export function CameraRig({
  mode,
  controlsRef,
}: {
  mode: CameraMode
  /** The drei `OrbitControls` handle. Only the two members this rig
   *  touches are named, so a change to either is a type error here. */
  controlsRef: React.RefObject<OrbitControlsHandle | null>
}) {
  const { camera } = useThree()
  const droneAngle = useRef(Math.PI * 0.25)
  const animating = useRef(false)
  const target = useRef(new THREE.Vector3())
  const look = useRef(new THREE.Vector3())
  const release = useRef(true)

  useEffect(() => {
    const controls = controlsRef.current
    if (mode === "free") {
      if (controls) controls.enabled = true
      animating.current = false
      return
    }
    if (mode === "drone") {
      animating.current = false
      if (controls) controls.enabled = false
      return
    }
    const pose = POSES[mode]
    target.current.set(...pose.pos)
    look.current.set(...pose.look)
    release.current = pose.release
    animating.current = true
    if (controls) controls.enabled = false
  }, [mode, controlsRef])

  useFrame((_, dt) => {
    const controls = controlsRef.current

    if (mode === "drone") {
      droneAngle.current += dt * 0.16
      const r = 122
      const h = 60
      const desired = new THREE.Vector3(Math.cos(droneAngle.current) * r, h, Math.sin(droneAngle.current) * r)
      camera.position.lerp(desired, 0.06)
      if (controls) {
        controls.target.lerp(new THREE.Vector3(0, 2, 0), 0.1)
        controls.update()
      } else {
        camera.lookAt(0, 2, 0)
      }
      return
    }

    if (mode === "free") return

    if (animating.current) {
      camera.position.lerp(target.current, 0.08)
      if (controls) {
        controls.target.lerp(look.current, 0.12)
        controls.update()
      }
      if (camera.position.distanceTo(target.current) < 1.5) {
        animating.current = false
        if (controls) controls.enabled = release.current
      }
    }
  })

  return null
}
