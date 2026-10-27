"use client"

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"

type SoundName = "click" | "soft" | "hover" | "toggle" | "success" | "error" | "scroll" | "open"

type SoundApi = {
  enabled: boolean
  setEnabled: (v: boolean) => void
  play: (name: SoundName) => void
}

const SoundContext = createContext<SoundApi | null>(null)

export function useSound() {
  const ctx = useContext(SoundContext)
  if (!ctx) {
    // Safe no-op fallback so components never crash outside the provider.
    return { enabled: false, setEnabled: () => {}, play: () => {} } as SoundApi
  }
  return ctx
}

export function SoundProvider({ children }: { children: ReactNode }) {
  const [enabled, setEnabled] = useState(true)
  const ctxRef = useRef<AudioContext | null>(null)
  const masterRef = useRef<GainNode | null>(null)
  const noiseRef = useRef<AudioBuffer | null>(null)
  const lastScroll = useRef(0)

  const ensureCtx = useCallback(() => {
    if (typeof window === "undefined") return null
    if (!ctxRef.current) {
      // Safari still exposes the constructor under a vendor prefix. Naming the
    // shape keeps the narrowing instead of discarding every other property.
    const AC =
      window.AudioContext ||
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!AC) return null
      const ctx = new AC()
      const master = ctx.createGain()
      master.gain.value = 0.5
      master.connect(ctx.destination)
      ctxRef.current = ctx
      masterRef.current = master
      // Pre-render a short white-noise buffer for the mechanical "clack".
      const len = Math.floor(ctx.sampleRate * 0.05)
      const buf = ctx.createBuffer(1, len, ctx.sampleRate)
      const data = buf.getChannelData(0)
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2)
      }
      noiseRef.current = buf
    }
    if (ctxRef.current.state === "suspended") ctxRef.current.resume()
    return ctxRef.current
  }, [])

  const noiseBurst = useCallback(
    (ctx: AudioContext, dest: AudioNode, t: number, gain: number, freq: number) => {
      if (!noiseRef.current) return
      const src = ctx.createBufferSource()
      src.buffer = noiseRef.current
      const bp = ctx.createBiquadFilter()
      bp.type = "bandpass"
      bp.frequency.value = freq
      bp.Q.value = 0.9
      const g = ctx.createGain()
      g.gain.setValueAtTime(gain, t)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05)
      src.connect(bp).connect(g).connect(dest)
      src.start(t)
      src.stop(t + 0.06)
    },
    [],
  )

  const tone = useCallback(
    (ctx: AudioContext, dest: AudioNode, t: number, freq: number, dur: number, gain: number, type: OscillatorType = "sine") => {
      const osc = ctx.createOscillator()
      const g = ctx.createGain()
      osc.type = type
      osc.frequency.setValueAtTime(freq, t)
      g.gain.setValueAtTime(0.0001, t)
      g.gain.exponentialRampToValueAtTime(gain, t + 0.006)
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
      osc.connect(g).connect(dest)
      osc.start(t)
      osc.stop(t + dur + 0.02)
    },
    [],
  )

  const play = useCallback(
    (name: SoundName) => {
      if (!enabled) return
      const ctx = ensureCtx()
      const master = masterRef.current
      if (!ctx || !master) return
      const t = ctx.currentTime

      switch (name) {
        case "click": {
          // Crisp mechanical keyboard press: tight noise clack + short high body.
          noiseBurst(ctx, master, t, 0.35, 2600)
          tone(ctx, master, t, 1350, 0.04, 0.12, "square")
          tone(ctx, master, t + 0.005, 520, 0.05, 0.06, "triangle")
          break
        }
        case "soft": {
          noiseBurst(ctx, master, t, 0.16, 1800)
          tone(ctx, master, t, 880, 0.05, 0.05, "sine")
          break
        }
        case "hover": {
          tone(ctx, master, t, 2100, 0.03, 0.03, "sine")
          break
        }
        case "toggle": {
          noiseBurst(ctx, master, t, 0.28, 2200)
          tone(ctx, master, t, 700, 0.06, 0.1, "square")
          break
        }
        case "open": {
          tone(ctx, master, t, 420, 0.18, 0.08, "sine")
          tone(ctx, master, t + 0.04, 720, 0.2, 0.06, "sine")
          tone(ctx, master, t + 0.09, 1080, 0.22, 0.045, "sine")
          break
        }
        case "success": {
          tone(ctx, master, t, 660, 0.12, 0.09, "triangle")
          tone(ctx, master, t + 0.09, 990, 0.16, 0.08, "triangle")
          tone(ctx, master, t + 0.18, 1320, 0.22, 0.06, "sine")
          break
        }
        case "error": {
          tone(ctx, master, t, 300, 0.18, 0.12, "sawtooth")
          tone(ctx, master, t + 0.02, 190, 0.22, 0.1, "sawtooth")
          break
        }
        case "scroll": {
          // Throttle so scrolling produces subtle rhythmic ticks, not a drone.
          const now = performance.now()
          if (now - lastScroll.current < 55) return
          lastScroll.current = now
          noiseBurst(ctx, master, t, 0.05, 3200)
          break
        }
      }
    },
    [enabled, ensureCtx, noiseBurst, tone],
  )

  // Global scroll ticks + first-gesture unlock.
  useEffect(() => {
    const onScroll = () => play("scroll")
    const unlock = () => ensureCtx()
    window.addEventListener("wheel", onScroll, { passive: true })
    window.addEventListener("pointerdown", unlock)
    return () => {
      window.removeEventListener("wheel", onScroll)
      window.removeEventListener("pointerdown", unlock)
    }
  }, [play, ensureCtx])

  const value = useMemo(() => ({ enabled, setEnabled, play }), [enabled, play])

  return <SoundContext.Provider value={value}>{children}</SoundContext.Provider>
}
