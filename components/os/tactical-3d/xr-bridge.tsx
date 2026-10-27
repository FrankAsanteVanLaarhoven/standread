"use client"

import { useThree } from "@react-three/fiber"
import { useEffect } from "react"
import type { WebGLRenderer } from "three"

/** Hands the existing stadium renderer to the headset controls. It does not draw a second pitch. */
export function XrBridge({ onReady }: { onReady: (gl: WebGLRenderer) => void }) {
  const gl = useThree((state) => state.gl)
  useEffect(() => {
    onReady(gl)
  }, [gl, onReady])
  return null
}
