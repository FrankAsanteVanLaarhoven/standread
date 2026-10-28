"use client"

import { Text } from "@react-three/drei"
import { useLayoutEffect, useMemo, useRef } from "react"
import * as THREE from "three"
import type { Kit, PitchTheme } from "@/lib/tactical/fantasy"
import { PITCH_LENGTH, PITCH_WIDTH } from "@/lib/tactical/geometry"

const HALF_X = PITCH_LENGTH / 2 // 52.5 — goal-to-goal
const HALF_Z = PITCH_WIDTH / 2 // 34 — touchline-to-touchline
const GAP = 15 // grass + ad-board surround before a stand begins (keeps the full pitch, goals & corner flags clear of the stands)
const STAND_DEPTH = 30
const STAND_HEIGHT = 24

/* ------------------------------------------------------------------ */
/* Crowd — one InstancedMesh per stand, coloured specks on a rake      */
/* ------------------------------------------------------------------ */

function Crowd({
  rows,
  cols,
  width,
  tint,
  lowPower,
}: {
  rows: number
  cols: number
  width: number
  tint: THREE.Color
  lowPower?: boolean
}) {
  const ref = useRef<THREE.InstancedMesh>(null)
  const count = rows * cols

  const data = useMemo(() => {
    const m = new THREE.Matrix4()
    const mats: THREE.Matrix4[] = []
    const cols3: THREE.Color[] = []
    const base = tint.clone()
    for (let r = 0; r < rows; r++) {
      const back = rows === 1 ? 0 : r / (rows - 1)
      for (let c = 0; c < cols; c++) {
        const lx = (cols === 1 ? 0 : c / (cols - 1) - 0.5) * width + (Math.random() - 0.5) * 0.6
        const ly = 2 + back * STAND_HEIGHT + (Math.random() - 0.5) * 0.3
        const lz = 2 + back * STAND_DEPTH
        m.makeTranslation(lx, ly, lz)
        mats.push(m.clone())
        // Speckle: blend the team tint toward a random neutral so the crowd
        // reads as a real mixed stand, not a flat colour block.
        const mix = 0.35 + Math.random() * 0.5
        const speck = base
          .clone()
          .lerp(new THREE.Color(Math.random() * 0.9 + 0.1, Math.random() * 0.9 + 0.1, Math.random() * 0.9 + 0.1), mix)
        cols3.push(speck)
      }
    }
    return { mats, cols3 }
  }, [rows, cols, width, tint])

  useLayoutEffect(() => {
    const mesh = ref.current
    if (!mesh) return
    for (let i = 0; i < count; i++) {
      mesh.setMatrixAt(i, data.mats[i])
      mesh.setColorAt(i, data.cols3[i])
    }
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  }, [data, count])

  return (
    <instancedMesh ref={ref} args={[undefined, undefined, count]} frustumCulled={false}>
      <boxGeometry args={[0.55, 0.7, 0.55]} />
      <meshStandardMaterial roughness={0.9} metalness={0} emissive={lowPower ? tint : "#000000"} emissiveIntensity={lowPower ? 0.15 : 0} />
    </instancedMesh>
  )
}

/* ------------------------------------------------------------------ */
/* Stand — raked deck + back wall + crowd, placed & rotated            */
/* ------------------------------------------------------------------ */

function Stand({
  width,
  position,
  rotationY,
  tint,
  deckColor,
  lowPower,
}: {
  width: number
  position: [number, number, number]
  rotationY: number
  tint: THREE.Color
  deckColor: string
  lowPower?: boolean
}) {
  const rake = Math.atan2(STAND_HEIGHT, STAND_DEPTH)
  const deckLen = Math.sqrt(STAND_HEIGHT * STAND_HEIGHT + STAND_DEPTH * STAND_DEPTH)
  const cols = Math.max(10, Math.round(width / 1.15))
  const rows = lowPower ? 6 : 12

  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      {/* sloped seating deck */}
      <mesh position={[0, STAND_HEIGHT / 2, STAND_DEPTH / 2 + 1]} rotation={[-rake, 0, 0]} receiveShadow>
        <boxGeometry args={[width + 4, 1.4, deckLen]} />
        <meshStandardMaterial color={deckColor} roughness={0.95} />
      </mesh>
      {/* back wall */}
      <mesh position={[0, STAND_HEIGHT / 2 + 1, STAND_DEPTH + 1.5]}>
        <boxGeometry args={[width + 4, STAND_HEIGHT + 2, 1.5]} />
        <meshStandardMaterial color={deckColor} roughness={1} />
      </mesh>
      {/* roof lip */}
      <mesh position={[0, STAND_HEIGHT + 3, STAND_DEPTH * 0.7]}>
        <boxGeometry args={[width + 6, 0.6, STAND_DEPTH * 0.5]} />
        <meshStandardMaterial color={deckColor} roughness={0.7} metalness={0.2} />
      </mesh>
      {!lowPower || rows <= 6 ? <Crowd rows={rows} cols={cols} width={width} tint={tint} lowPower={lowPower} /> : null}
    </group>
  )
}

/* ------------------------------------------------------------------ */
/* Bench — dugout with numbered substitute figures (generic, honest)   */
/* ------------------------------------------------------------------ */

function SubFigure({ x, kit, number, lowPower }: { x: number; kit: Kit; number: number; lowPower?: boolean }) {
  return (
    <group position={[x, 0, 0]}>
      {/* seat */}
      <mesh position={[0, 0.9, 0]}>
        <boxGeometry args={[1.1, 0.25, 1.1]} />
        <meshStandardMaterial color="#0c1017" roughness={1} />
      </mesh>
      {/* torso (kit bib) */}
      <mesh position={[0, 1.7, 0.05]} castShadow={!lowPower}>
        <boxGeometry args={[0.9, 1.1, 0.7]} />
        <meshStandardMaterial color={kit.primary} roughness={0.7} />
      </mesh>
      {/* head */}
      <mesh position={[0, 2.55, 0.05]} castShadow={!lowPower}>
        <sphereGeometry args={[0.34, 12, 12]} />
        <meshStandardMaterial color="#caa07a" roughness={0.8} />
      </mesh>
      {!lowPower && (
        <Text position={[0, 1.75, 0.42]} fontSize={0.5} color={kit.print} anchorX="center" anchorY="middle">
          {String(number)}
        </Text>
      )}
    </group>
  )
}

function Bench({
  centerX,
  kit,
  label,
  numbers,
  lowPower,
}: {
  centerX: number
  kit: Kit
  label: string
  numbers: number[]
  lowPower?: boolean
}) {
  const z = HALF_Z + 3.6 // just outside the touchline, main-stand side
  const width = numbers.length * 1.5 + 2
  return (
    <group position={[centerX, 0, z]}>
      {/* platform */}
      <mesh position={[0, 0.4, 0]} receiveShadow>
        <boxGeometry args={[width, 0.8, 3.2]} />
        <meshStandardMaterial color="#11161f" roughness={1} />
      </mesh>
      {/* translucent roof */}
      <mesh position={[0, 3.4, -0.4]} rotation={[-0.18, 0, 0]}>
        <boxGeometry args={[width, 0.2, 3.4]} />
        <meshStandardMaterial color="#1b2431" transparent opacity={0.55} roughness={0.4} metalness={0.3} />
      </mesh>
      {/* roof supports */}
      <mesh position={[-width / 2 + 0.4, 2, 1]}>
        <boxGeometry args={[0.2, 3.4, 0.2]} />
        <meshStandardMaterial color="#2a3546" />
      </mesh>
      <mesh position={[width / 2 - 0.4, 2, 1]}>
        <boxGeometry args={[0.2, 3.4, 0.2]} />
        <meshStandardMaterial color="#2a3546" />
      </mesh>
      {numbers.map((n, i) => (
        <SubFigure key={n} x={(i - (numbers.length - 1) / 2) * 1.5} kit={kit} number={n} lowPower={lowPower} />
      ))}
      {!lowPower && (
        <Text position={[0, 4.4, 1.8]} fontSize={0.9} color={kit.primary} anchorX="center" anchorY="middle">
          {label}
        </Text>
      )}
    </group>
  )
}

/* ------------------------------------------------------------------ */
/* Scoreboard — big screen at the far end, real names + score + clock  */
/* ------------------------------------------------------------------ */

function Scoreboard({
  homeShort,
  awayShort,
  score,
  clockLabel,
}: {
  homeShort: string
  awayShort: string
  score: { home: number; away: number }
  clockLabel: string
}) {
  const z = -(HALF_Z + GAP + STAND_DEPTH * 0.5)
  return (
    <group position={[0, STAND_HEIGHT + 6, z]}>
      {/* screen bezel */}
      <mesh>
        <boxGeometry args={[46, 13, 1.2]} />
        <meshStandardMaterial color="#05070a" roughness={0.6} metalness={0.4} />
      </mesh>
      {/* emissive panel */}
      <mesh position={[0, 0, 0.7]}>
        <planeGeometry args={[44, 11]} />
        <meshBasicMaterial color="#0a0f14" />
      </mesh>
      <Text position={[0, 1.4, 0.75]} fontSize={5.2} color="#eafff2" anchorX="center" anchorY="middle" letterSpacing={0.05}>
        {`${homeShort}  ${score.home} - ${score.away}  ${awayShort}`}
      </Text>
      <Text position={[0, -3.6, 0.75]} fontSize={2.1} color="#5ef2a0" anchorX="center" anchorY="middle" letterSpacing={0.1}>
        {clockLabel}
      </Text>
    </group>
  )
}

/* ------------------------------------------------------------------ */
/* Pitch furniture — corner flags + match officials                    */
/* ------------------------------------------------------------------ */

function CornerFlag({ position }: { position: [number, number, number] }) {
  return (
    <group position={position}>
      <mesh position={[0, 1.2, 0]} castShadow>
        <cylinderGeometry args={[0.06, 0.06, 2.4, 8]} />
        <meshStandardMaterial color="#e8eef2" roughness={0.6} />
      </mesh>
      <mesh position={[0.42, 2.05, 0]}>
        <boxGeometry args={[0.8, 0.5, 0.04]} />
        <meshStandardMaterial color="#f5d90a" emissive="#7a6b00" emissiveIntensity={0.25} side={THREE.DoubleSide} />
      </mesh>
    </group>
  )
}

/** Standing official figure (referee / assistant referee). */
function Official({ position, kit, lowPower }: { position: [number, number, number]; kit: string; lowPower?: boolean }) {
  return (
    <group position={position}>
      {/* shorts / legs */}
      <mesh position={[0, 0.55, 0]} castShadow={!lowPower}>
        <boxGeometry args={[0.56, 1.05, 0.36]} />
        <meshStandardMaterial color="#12151b" roughness={1} />
      </mesh>
      {/* jersey */}
      <mesh position={[0, 1.5, 0]} castShadow={!lowPower}>
        <boxGeometry args={[0.64, 0.95, 0.42]} />
        <meshStandardMaterial color={kit} roughness={0.65} />
      </mesh>
      {/* head */}
      <mesh position={[0, 2.2, 0]} castShadow={!lowPower}>
        <sphereGeometry args={[0.27, 12, 12]} />
        <meshStandardMaterial color="#caa07a" roughness={0.85} />
      </mesh>
    </group>
  )
}

function PitchFurniture({ lowPower, showOfficials = true }: { lowPower?: boolean; showOfficials?: boolean }) {
  const REF = "#161a1f" // referee — near-black
  const AR = "#f2e400" // assistant referees — fluoro yellow
  const FOURTH = "#e85d2a" // fourth official — orange
  return (
    <group>
      {/* Corner flags at the four goal-line / touchline intersections */}
      <CornerFlag position={[HALF_X, 0, HALF_Z]} />
      <CornerFlag position={[HALF_X, 0, -HALF_Z]} />
      <CornerFlag position={[-HALF_X, 0, HALF_Z]} />
      <CornerFlag position={[-HALF_X, 0, -HALF_Z]} />

      {showOfficials && <>
      {/* Referee — diagonal, off-centre */}
      <Official position={[9, 0, -7]} kit={REF} lowPower={lowPower} />
      {/* Assistant referees (linesmen) — opposite touchlines, near halfway */}
      <Official position={[16, 0, HALF_Z - 1]} kit={AR} lowPower={lowPower} />
      <Official position={[-16, 0, -(HALF_Z - 1)]} kit={AR} lowPower={lowPower} />
      {/* Fourth official — technical area between the benches */}
      <Official position={[0, 0, HALF_Z + 1.6]} kit={FOURTH} lowPower={lowPower} />
      </>}
    </group>
  )
}

/* ------------------------------------------------------------------ */
/* Public composite                                                    */
/* ------------------------------------------------------------------ */

export interface StadiumBackdropProps {
  showOfficials?: boolean
  theme: PitchTheme
  homeKit: Kit
  awayKit: Kit
  homeShort: string
  awayShort: string
  homeName: string
  awayName: string
  score: { home: number; away: number }
  clockLabel: string
  /** Bench shirt numbers (generic bench slots — not claimed as real identities). */
  homeSubs: number[]
  awaySubs: number[]
  lowPower?: boolean
}

export function StadiumBackdrop(props: StadiumBackdropProps) {
  const { theme, homeKit, awayKit, homeShort, awayShort, score, clockLabel, homeSubs, awaySubs, lowPower } = props

  const endWidth = PITCH_WIDTH + GAP * 2
  const sideWidth = PITCH_LENGTH + GAP * 2
  const deck = theme.night ? "#141a24" : "#20272f"
  const neutralTint = useMemo(() => new THREE.Color(theme.night ? "#6b7686" : "#9aa6b4"), [theme.night])
  const homeTint = useMemo(() => new THREE.Color(homeKit.primary), [homeKit.primary])
  const awayTint = useMemo(() => new THREE.Color(awayKit.primary), [awayKit.primary])

  return (
    <group>
      {/* West end — home crowd. rotationY = -90° so the deck rakes AWAY from the
          pitch (toward -x) and the crowd faces IN toward the field. */}
      <Stand
        width={endWidth}
        position={[-(HALF_X + GAP), 0, 0]}
        rotationY={-Math.PI / 2}
        tint={homeTint}
        deckColor={deck}
        lowPower={lowPower}
      />
      {/* East end — away crowd. rotationY = +90° so the deck rakes AWAY from the
          pitch (toward +x) and the crowd faces IN toward the field. */}
      <Stand
        width={endWidth}
        position={[HALF_X + GAP, 0, 0]}
        rotationY={Math.PI / 2}
        tint={awayTint}
        deckColor={deck}
        lowPower={lowPower}
      />
      {/* North side — main stand (faces the broadcast camera), neutral */}
      <Stand
        width={sideWidth}
        position={[0, 0, HALF_Z + GAP]}
        rotationY={0}
        tint={neutralTint}
        deckColor={deck}
        lowPower={lowPower}
      />
      {/* South side — neutral, holds the scoreboard */}
      <Stand
        width={sideWidth}
        position={[0, 0, -(HALF_Z + GAP)]}
        rotationY={Math.PI}
        tint={neutralTint}
        deckColor={deck}
        lowPower={lowPower}
      />

      {/* Corner flags + match officials so every on-pitch position reads */}
      <PitchFurniture lowPower={lowPower} showOfficials={props.showOfficials} />

      {/* Benches on the main-stand touchline */}
      <Bench centerX={-16} kit={homeKit} label={homeShort} numbers={homeSubs} lowPower={lowPower} />
      <Bench centerX={16} kit={awayKit} label={awayShort} numbers={awaySubs} lowPower={lowPower} />

      <Scoreboard homeShort={homeShort} awayShort={awayShort} score={score} clockLabel={clockLabel} />
    </group>
  )
}
