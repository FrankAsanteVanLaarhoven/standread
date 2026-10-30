"use client"

import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Component, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { Group, Vector3 } from 'three'
import { toStadiumWorld } from '@/lib/league/simulation-space'
import { FrameProfile } from './play-profile'
import type { SimulationReader } from '@/lib/league/play-session'
import { playerPose, RIG } from '@/lib/league/player-pose'
import { PITCH_THEMES, DEFAULT_HOME_KIT, DEFAULT_AWAY_KIT } from '@/lib/tactical/fantasy'
import { PitchMesh } from '../tactical-3d/pitch-mesh'
import { StadiumBackdrop } from '../tactical-3d/stadium-structures'

export type PlayCamera = 'broadcast' | 'tactical' | 'player'
const theme = PITCH_THEMES[2]

class CanvasBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    return this.state.failed ? <p role="alert" className="p-6">The 3D renderer could not start. Switch to 2D to keep playing, or reload to retry.</p> : this.props.children
  }
}

/** Original articulated model: animation poses are derived from simulation ticks. */
function Footballer({ session, id, home }: { session: SimulationReader; id: string; home: boolean }) {
  const root = useRef<Group>(null), leftLeg = useRef<Group>(null), rightLeg = useRef<Group>(null)
  const leftKnee = useRef<Group>(null), rightKnee = useRef<Group>(null)
  const leftBoot = useRef<Group>(null), rightBoot = useRef<Group>(null), torso = useRef<Group>(null)
  const leftArm = useRef<Group>(null), rightArm = useRef<Group>(null), indicator = useRef<Group>(null)
  useFrame(() => {
    const state = session.state
    const player = playerPose(state, id, session.cues[id])
    if (!root.current) return
    root.current.position.set(player.x, player.y, player.z)
    root.current.rotation.y = player.yaw
    for (const [hip, knee, boot, pose] of [[leftLeg, leftKnee, leftBoot, player.left], [rightLeg, rightKnee, rightBoot, player.right]] as const) {
      if (hip.current) { hip.current.rotation.x = pose.hip; hip.current.position.y = RIG.hipY + player.bob }
      if (knee.current) knee.current.rotation.x = pose.knee
      if (boot.current) boot.current.rotation.x = pose.ankle
    }
    if (torso.current) { torso.current.rotation.x = player.lean; torso.current.rotation.z = player.twist; torso.current.position.y = player.bob }
    if (leftArm.current) leftArm.current.rotation.x = player.leftArm
    if (rightArm.current) rightArm.current.rotation.x = player.rightArm
    if (indicator.current) indicator.current.visible = state.controlledId === id
  })
  const kit = home ? '#6cff72' : '#5296ff'
  return <group ref={root} name={`player-${id}`}>
    <group ref={torso}><mesh position={[0, 1.17, 0]} castShadow><capsuleGeometry args={[0.23, 0.35, 4, 8]} /><meshStandardMaterial color={kit} /></mesh>
    <mesh position={[0, 1.7, 0]} castShadow><sphereGeometry args={[0.16, 12, 10]} /><meshStandardMaterial color={home ? '#a86e4b' : '#d9ac83'} /></mesh>
    <mesh position={[0, 1.8, 0.02]}><sphereGeometry args={[0.145, 10, 8]} /><meshStandardMaterial color="#201c19" /></mesh>
    </group>
    {[-1, 1].map(side => <group key={`leg-${side}`} ref={side < 0 ? leftLeg : rightLeg} position={[side * 0.13, RIG.hipY, 0]}>
      <mesh position={[0, -RIG.upper / 2, 0]} castShadow><capsuleGeometry args={[0.09, RIG.upper - 0.18, 3, 6]} /><meshStandardMaterial color="#13242b" /></mesh>
      <group ref={side < 0 ? leftKnee : rightKnee} position={[0, -RIG.upper, 0]}>
        <mesh position={[0, -RIG.lower / 2, 0]} castShadow><capsuleGeometry args={[0.07, RIG.lower - 0.14, 3, 6]} /><meshStandardMaterial color={kit} /></mesh>
        <group ref={side < 0 ? leftBoot : rightBoot} name={`boot-${id}-${side}`} position={[0, -RIG.lower, 0]}>
          <mesh position={[0, 0, -0.05]} castShadow><boxGeometry args={[0.14, 0.10, 0.28]} /><meshStandardMaterial color="#f5f6ed" /></mesh>
        </group>
      </group>
    </group>)}
    {[-1, 1].map(side => <group key={`arm-${side}`} ref={side < 0 ? leftArm : rightArm} position={[side * 0.3, 1.4, 0]}>
      <mesh position={[side * 0.035, -0.24, 0]} castShadow><capsuleGeometry args={[0.065, 0.37, 3, 6]} /><meshStandardMaterial color={home ? '#a86e4b' : '#d9ac83'} /></mesh>
    </group>)}
    <group ref={indicator}><mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.025, 0]}><ringGeometry args={[0.5, 0.62, 24]} /><meshBasicMaterial color="#d4ff5b" /></mesh></group>
  </group>
}

function Scene({ session, mode }: { session: SimulationReader; mode: PlayCamera }) {
  const ball = useRef<Group>(null)
  const { camera } = useThree()
  const desired = useRef(new Vector3()), look = useRef(new Vector3())
  useFrame((_, delta) => {
    const state = session.state
    const ballPosition = toStadiumWorld(state.ball)
    if (ball.current) { ball.current.position.set(ballPosition.x, ballPosition.y, ballPosition.z); ball.current.rotation.z = -(state.interaction?.roll ?? 0) }
    const body = state.bodies[state.controlledId]
    const player = { ...toStadiumWorld(body), yaw: body.yaw - Math.PI / 2 }
    if (mode === 'tactical') { desired.current.set(0, 96, 0.01); look.current.set(0, 0, 0) }
    else if (mode === 'player') {
      desired.current.set(player.x + Math.sin(player.yaw) * 9, 5.5, player.z + Math.cos(player.yaw) * 9)
      look.current.set(player.x, 1, player.z)
    } else { desired.current.set(player.x * 0.5 - 12, 28, player.z * 0.3 + 42); look.current.set(player.x * 0.7, 0, player.z * 0.7) }
    camera.position.lerp(desired.current, 1 - Math.exp(-6 * delta))
    camera.lookAt(look.current)
  })
  return <>
    <color attach="background" args={['#101923']} />
    <hemisphereLight args={['#d4eaff', '#1c3220', 1.7]} />
    <directionalLight position={[20, 55, 35]} intensity={2} castShadow shadow-mapSize={[1024, 1024]} shadow-camera-left={-60} shadow-camera-right={60} shadow-camera-top={60} shadow-camera-bottom={-60} />
    <PitchMesh theme={theme} />
    <Suspense fallback={null}><StadiumBackdrop showOfficials={false} theme={theme} homeKit={DEFAULT_HOME_KIT} awayKit={DEFAULT_AWAY_KIT} homeShort="TRAINING" awayShort="VISITORS" homeName="Standread Training" awayName="Training opponents" score={{ home: 0, away: 0 }} clockLabel="TRAINING" homeSubs={[]} awaySubs={[]} lowPower /></Suspense>
    {[-52.5, 52.5].map(x => <group key={x} position={[x, 0, 0]}>
      {[-3.66, 3.66].map(z => <mesh key={z} position={[0, 1.22, z]}><boxGeometry args={[0.12, 2.44, 0.12]} /><meshStandardMaterial color="white" /></mesh>)}
      <mesh position={[0, 2.44, 0]}><boxGeometry args={[0.12, 0.12, 7.32]} /><meshStandardMaterial color="white" /></mesh>
    </group>)}
    {session.state.setup.players.map(player => <Footballer key={player.id} id={player.id} home={player.side === 'home'} session={session} />)}
    <group ref={ball} name="training-ball"><mesh castShadow><sphereGeometry args={[0.11, 16, 12]} /><meshStandardMaterial color="#fafafa" roughness={0.65} /></mesh><mesh><icosahedronGeometry args={[0.111, 0]} /><meshStandardMaterial color="#172126" wireframe /></mesh></group>
    <FrameProfile session={session} />
  </>
}

export default function PlayStadium({ session, camera }: { session: SimulationReader; camera: PlayCamera }) {
  const [supported, setSupported] = useState<boolean | null>(null)
  const removeListener = useRef<(() => void) | null>(null)
  useEffect(() => {
    // Canvas-element fallback children are invisible when Canvas exists but WebGL
    // does not. Check WebGL2 explicitly before asking Three to construct a renderer.
    try {
      const context = document.createElement('canvas').getContext('webgl2')
      setSupported(Boolean(context))
      context?.getExtension('WEBGL_lose_context')?.loseContext()
    } catch { setSupported(false) }
    return () => { removeListener.current?.() }
  }, [])
  if (supported === null) return <p className="p-6" role="status">Checking 3D graphics support…</p>
  if (!supported) return <p className="p-6" role="alert">WebGL is unavailable. Switch to 2D to keep playing, or reload to retry your graphics connection.</p>
  return <CanvasBoundary><Canvas shadows dpr={[1, 1.5]} camera={{ position: [-12, 28, 42], fov: 50, near: 0.1, far: 350 }} onCreated={({ gl }) => {
    const lost = () => setSupported(false)
    gl.domElement.addEventListener('webglcontextlost', lost)
    removeListener.current = () => gl.domElement.removeEventListener('webglcontextlost', lost)
  }} aria-label="Playable 3D training stadium">
    <Scene session={session} mode={camera} />
  </Canvas></CanvasBoundary>
}
