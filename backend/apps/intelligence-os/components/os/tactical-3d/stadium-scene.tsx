"use client"

import { ContactShadows, OrbitControls, Stars } from "@react-three/drei"
import { useThree, type ThreeEvent } from "@react-three/fiber"
import { useEffect, useMemo, useRef } from "react"
import * as THREE from "three"
import type { Kit, PitchTheme } from "@/lib/tactical/fantasy"
import { PITCH_LENGTH, PITCH_WIDTH, toTokenCoords } from "@/lib/tactical/geometry"
import { CameraRig, type CameraMode , type OrbitControlsHandle } from "./camera-rig"
import { PitchMesh } from "./pitch-mesh"
import { PlayerChip3D } from "./player-chip-3d"
import { StadiumBackdrop } from "./stadium-structures"

export interface ScenePlayer {
  playerId: string
  x: number
  y: number
  team: "home" | "away"
  number: number
  name: string
  rating?: number
}

export interface StadiumSceneProps {
  players: ScenePlayer[]
  ball: { x: number; y: number }
  homeKit: Kit
  awayKit: Kit
  theme: PitchTheme
  showRatings: boolean
  selectedId: string | null
  spotlightId: string | null
  editable: boolean
  onSelect: (id: string | null) => void
  onMovePlayer: (id: string, x: number, y: number) => void
  onMoveBall: (x: number, y: number) => void
  /** Software renderer (e.g. SwiftShader): drop shadows + heavy render targets. */
  lowPower?: boolean
  /** Active cinematic camera. */
  cameraMode: CameraMode
  /** Real fixture context for the scoreboard + benches. */
  homeShort: string
  awayShort: string
  score: { home: number; away: number }
  clockLabel: string
  homeSubs: number[]
  awaySubs: number[]
}

type DragTarget = { kind: "player"; id: string } | { kind: "ball" } | null

export function StadiumScene(props: StadiumSceneProps) {
  const {
    players,
    ball,
    homeKit,
    awayKit,
    theme,
    showRatings,
    selectedId,
    spotlightId,
    editable,
    lowPower,
    cameraMode,
    homeShort,
    awayShort,
    score,
    clockLabel,
    homeSubs,
    awaySubs,
  } = props
  const { camera, gl } = useThree()
  const controlsRef = useRef<OrbitControlsHandle | null>(null)
  const dragRef = useRef<DragTarget>(null)
  const plane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), [])
  const raycaster = useMemo(() => new THREE.Raycaster(), [])

  // Window-level pointer handling so a drag keeps tracking even when the cursor
  // leaves the grabbed object. Orbit is disabled for the duration of a drag.
  useEffect(() => {
    const dom = gl.domElement
    function ndcFrom(e: PointerEvent) {
      const r = dom.getBoundingClientRect()
      return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
    }
    function onMove(e: PointerEvent) {
      const target = dragRef.current
      if (!target) return
      raycaster.setFromCamera(ndcFrom(e), camera)
      const pt = new THREE.Vector3()
      if (!raycaster.ray.intersectPlane(plane, pt)) return
      const { x, y } = toTokenCoords(pt.x, pt.z)
      if (target.kind === "ball") props.onMoveBall(x, y)
      else props.onMovePlayer(target.id, x, y)
    }
    function onUp() {
      if (dragRef.current && controlsRef.current) controlsRef.current.enabled = true
      dragRef.current = null
    }
    window.addEventListener("pointermove", onMove)
    window.addEventListener("pointerup", onUp)
    return () => {
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("pointerup", onUp)
    }
  }, [camera, gl, plane, raycaster, props])

  function beginDrag(target: DragTarget, e: ThreeEvent<PointerEvent>) {
    e.stopPropagation()
    if (target?.kind === "player") props.onSelect(target.id)
    if (!editable) return
    dragRef.current = target
    if (controlsRef.current) controlsRef.current.enabled = false
  }

  const [bwx, bwz] = [(ball.x / 100 - 0.5) * PITCH_LENGTH, (ball.y / 100 - 0.5) * PITCH_WIDTH]
  const hasSpotlight = spotlightId !== null

  return (
    <>
      <color attach="background" args={[theme.background]} />
      {theme.night && !lowPower && <Stars radius={220} depth={60} count={1400} factor={4} fade speed={1} />}
      <hemisphereLight args={[theme.night ? "#8fb4ff" : "#cfe8ff", theme.grass, 0.75 * theme.lightMul]} />
      <ambientLight intensity={(lowPower ? 0.7 : 0.45) * theme.lightMul} />
      <directionalLight
        castShadow={!lowPower}
        position={[40, 80, 30]}
        intensity={1.5 * theme.lightMul}
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-camera-left={-90}
        shadow-camera-right={90}
        shadow-camera-top={70}
        shadow-camera-bottom={-70}
      />

      <PitchMesh theme={theme} />
      <Goals theme={theme} />

      <StadiumBackdrop
        theme={theme}
        homeKit={homeKit}
        awayKit={awayKit}
        homeShort={homeShort}
        awayShort={awayShort}
        homeName={homeShort}
        awayName={awayShort}
        score={score}
        clockLabel={clockLabel}
        homeSubs={homeSubs}
        awaySubs={awaySubs}
        lowPower={lowPower}
      />

      {/* Click empty grass to deselect */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, -0.01, 0]}
        onPointerDown={(_e) => {
          if (dragRef.current) return
          props.onSelect(null)
        }}
      >
        <planeGeometry args={[PITCH_LENGTH + 40, PITCH_WIDTH + 40]} />
        <meshBasicMaterial transparent opacity={0} />
      </mesh>

      {players.map((p) => (
        <PlayerChip3D
          key={p.playerId}
          x={p.x}
          y={p.y}
          kit={p.team === "home" ? homeKit : awayKit}
          name={p.name}
          number={p.number}
          rating={p.rating}
          showRating={showRatings}
          selected={selectedId === p.playerId}
          dimmed={hasSpotlight && spotlightId !== p.playerId}
          onPointerDown={(e) => beginDrag({ kind: "player", id: p.playerId }, e)}
        />
      ))}

      {/* Ball */}
      <mesh position={[bwx, 0.8, bwz]} castShadow onPointerDown={(e) => beginDrag({ kind: "ball" }, e)}>
        <sphereGeometry args={[0.85, 24, 24]} />
        <meshStandardMaterial color="#f4fbf6" roughness={0.3} metalness={0.1} />
      </mesh>

      {!lowPower && <ContactShadows position={[0, 0.01, 0]} opacity={0.5} scale={140} blur={2} far={12} />}

      <OrbitControls
        ref={controlsRef}
        makeDefault
        enablePan
        minDistance={30}
        maxDistance={260}
        maxPolarAngle={Math.PI / 2.05}
        target={[0, 0, 0]}
      />
      <CameraRig mode={cameraMode} controlsRef={controlsRef} />
    </>
  )
}

/** Simple goal frames at both ends for spatial grounding. */
function Goals({ theme }: { theme: PitchTheme }) {
  const half = PITCH_LENGTH / 2
  return (
    <>
      <GoalFrame x={-half} color={theme.line} />
      <GoalFrame x={half} color={theme.line} />
    </>
  )
}

function GoalFrame({ x, color }: { x: number; color: string }) {
  const w = 7.32
  const h = 2.44
  const post = 0.18
  return (
    <group position={[x, 0, 0]}>
      <mesh position={[0, h / 2, -w / 2]}>
        <boxGeometry args={[post, h, post]} />
        <meshStandardMaterial color={color} />
      </mesh>
      <mesh position={[0, h / 2, w / 2]}>
        <boxGeometry args={[post, h, post]} />
        <meshStandardMaterial color={color} />
      </mesh>
      <mesh position={[0, h, 0]}>
        <boxGeometry args={[post, post, w]} />
        <meshStandardMaterial color={color} />
      </mesh>
    </group>
  )
}
