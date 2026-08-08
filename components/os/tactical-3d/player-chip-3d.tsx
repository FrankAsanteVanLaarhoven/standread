"use client"

import { Billboard, Text } from "@react-three/drei"
import { useRef } from "react"
import type { ThreeEvent } from "@react-three/fiber"
import { useFrame } from "@react-three/fiber"
import * as THREE from "three"
import type { Kit } from "@/lib/tactical/fantasy"
import { toWorld } from "@/lib/tactical/geometry"


export interface Chip3DProps {
  x: number
  y: number
  kit: Kit
  name: string
  number: number
  rating?: number
  showRating: boolean
  selected: boolean
  dimmed: boolean
  onPointerDown: (e: ThreeEvent<PointerEvent>) => void
}

export function PlayerChip3D({
  x,
  y,
  kit,
  name,
  number,
  rating,
  showRating,
  selected,
  dimmed,
  onPointerDown,
}: Chip3DProps) {
  const [wx, wz] = toWorld(x, y)
  const groupRef = useRef<THREE.Group>(null)
  const ringRef = useRef<THREE.Mesh>(null)

  // Selected chip gently lifts + its halo ring pulses.
  useFrame((state) => {
    const g = groupRef.current
    if (!g) return
    const targetY = selected ? 0.55 : 0
    g.position.y += (targetY - g.position.y) * 0.2
    if (ringRef.current && selected) {
      const s = 1 + Math.sin(state.clock.elapsedTime * 4) * 0.06
      ringRef.current.scale.set(s, s, s)
    }
  })

  const opacity = dimmed ? 0.28 : 1

  return (
    <group ref={groupRef} position={[wx, 0, wz]}>
      {/* Selection halo */}
      {selected && (
        <mesh ref={ringRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]}>
          <ringGeometry args={[2.7, 3.3, 48]} />
          <meshBasicMaterial color={kit.primary} transparent opacity={0.9} side={THREE.DoubleSide} />
        </mesh>
      )}

      {/* Disc body — the clickable token */}
      <mesh castShadow position={[0, 0.25, 0]} onPointerDown={onPointerDown}>
        <cylinderGeometry args={[2.4, 2.4, 0.5, 40]} />
        <meshStandardMaterial
          color={kit.primary}
          roughness={0.45}
          metalness={0.15}
          transparent={dimmed}
          opacity={opacity}
          emissive={selected ? kit.primary : "#000000"}
          emissiveIntensity={selected ? 0.5 : 0}
        />
      </mesh>
      {/* Secondary rim */}
      <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[2.4, 2.9, 40]} />
        <meshStandardMaterial color={kit.secondary} transparent opacity={opacity} roughness={0.6} />
      </mesh>

      {/* Number printed flat on top of the disc */}
      <Text
        position={[0, 0.52, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        fontSize={2.7}
        color={kit.print}
        anchorX="center"
        anchorY="middle"
        fillOpacity={opacity}
      >
        {String(number)}
      </Text>

      {/* Billboarded nameplate above the chip */}
      <Billboard position={[0, 4.4, 0]}>
        <Text
          fontSize={1.7}
          color="#ffffff"
          anchorX="center"
          anchorY="middle"
          outlineWidth={0.06}
          outlineColor="#05070a"
          fillOpacity={opacity}
        >
          {name}
        </Text>
        {showRating && typeof rating === "number" && (
          <group position={[0, -1.7, 0]}>
            <mesh>
              <planeGeometry args={[2.2, 1.4]} />
              <meshBasicMaterial color={kit.primary} transparent opacity={dimmed ? 0.3 : 0.95} />
            </mesh>
            <Text position={[0, 0, 0.01]} fontSize={0.95} color={kit.print} anchorX="center" anchorY="middle">
              {String(rating)}
            </Text>
          </group>
        )}
      </Billboard>
    </group>
  )
}
