"use client"

import { useCallback, useEffect, useRef, useState } from "react"

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export type RecVec = { x: number; y: number }

/** One sampled instant of the board. Drawings are stored per-frame (they are
 *  small arrays) so annotations replay in lock-step with player movement. */
export type RecFrame = {
  t: number // ms since recording start
  players: Record<string, RecVec>
  ball: RecVec
  drawings: unknown[]
  view: "2d" | "3d"
}

export type RecordingMeta = {
  home: string
  away: string
  score?: { home: number; away: number }
  frameCount: number
  hasAudio: boolean
  annotations: number
}

/** A complete, portable recording. `audioDataUrl` is base64 so a downloaded
 *  bundle is fully self-contained (no external blob refs). */
export type PitchRecording = {
  id: string
  title: string
  createdAt: string
  durationMs: number
  fixtureId: string | null
  meta: RecordingMeta
  frames: RecFrame[]
  audioDataUrl?: string
  audioMime?: string
  notes: string
}

/** What the recorder samples from the live board each tick. */
export type FrameSource = () => Omit<RecFrame, "t">

const SAMPLE_MS = 80 // ~12.5fps — smooth replay, tiny payload
const STORE_KEY = "tactical.recordings.v1"

/* ------------------------------------------------------------------ */
/* Persistence (localStorage — per-user, no backend)                   */
/* ------------------------------------------------------------------ */

export function loadRecordings(): PitchRecording[] {
  if (typeof window === "undefined") return []
  try {
    const raw = window.localStorage.getItem(STORE_KEY)
    return raw ? (JSON.parse(raw) as PitchRecording[]) : []
  } catch {
    return []
  }
}

export function saveRecordings(list: PitchRecording[]) {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(STORE_KEY, JSON.stringify(list))
  } catch {
    /* quota — audio bundles can be large; fail soft */
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(r.error)
    r.readAsDataURL(blob)
  })
}

/* ------------------------------------------------------------------ */
/* Recorder hook                                                       */
/* ------------------------------------------------------------------ */

export type RecorderStatus = "idle" | "recording" | "finalizing"
export type MicStatus = "unknown" | "granted" | "denied" | "unavailable"

export function usePitchRecorder(source: FrameSource) {
  const [status, setStatus] = useState<RecorderStatus>("idle")
  const [elapsed, setElapsed] = useState(0)
  const [micStatus, setMicStatus] = useState<MicStatus>("unknown")
  const [error, setError] = useState<string | null>(null)

  const framesRef = useRef<RecFrame[]>([])
  const startedAtRef = useRef(0)
  const rafRef = useRef<number | null>(null)
  const lastSampleRef = useRef(0)
  const sourceRef = useRef(source)
  sourceRef.current = source

  const streamRef = useRef<MediaStream | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])

  const tick = useCallback((now: number) => {
    const t = now - startedAtRef.current
    setElapsed(t)
    if (t - lastSampleRef.current >= SAMPLE_MS) {
      lastSampleRef.current = t
      framesRef.current.push({ t: Math.round(t), ...sourceRef.current() })
    }
    rafRef.current = requestAnimationFrame(tick)
  }, [])

  const start = useCallback(async () => {
    setError(null)
    framesRef.current = []
    chunksRef.current = []
    lastSampleRef.current = -SAMPLE_MS

    // Try microphone — degrade gracefully if blocked (iframe/permission/http).
    let stream: MediaStream | null = null
    try {
      if (typeof navigator !== "undefined" && navigator.mediaDevices?.getUserMedia) {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true })
        streamRef.current = stream
        const mr = new MediaRecorder(stream)
        mr.ondataavailable = (e) => e.data.size > 0 && chunksRef.current.push(e.data)
        mr.start(250)
        recorderRef.current = mr
        setMicStatus("granted")
      } else {
        setMicStatus("unavailable")
      }
    } catch {
      setMicStatus("denied")
      // Continue recording motion without audio.
    }

    startedAtRef.current = performance.now()
    setElapsed(0)
    setStatus("recording")
    rafRef.current = requestAnimationFrame(tick)
  }, [tick])

  const stop = useCallback(async (): Promise<Omit<PitchRecording, "id" | "title" | "createdAt" | "fixtureId" | "meta"> & { frames: RecFrame[] }> => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current)
    rafRef.current = null
    setStatus("finalizing")
    const durationMs = Math.round(performance.now() - startedAtRef.current)

    let audioDataUrl: string | undefined
    let audioMime: string | undefined
    const mr = recorderRef.current
    if (mr && mr.state !== "inactive") {
      const done = new Promise<void>((resolve) => {
        mr.onstop = () => resolve()
      })
      mr.stop()
      await done
      if (chunksRef.current.length) {
        const mime = mr.mimeType || "audio/webm"
        const blob = new Blob(chunksRef.current, { type: mime })
        audioDataUrl = await blobToDataUrl(blob)
        audioMime = mime
      }
    }
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    recorderRef.current = null

    setStatus("idle")
    setElapsed(0)
    return { durationMs, frames: framesRef.current, audioDataUrl, audioMime, notes: "" }
  }, [])

  const cancel = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current)
    rafRef.current = null
    recorderRef.current?.state !== "inactive" && recorderRef.current?.stop()
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    recorderRef.current = null
    framesRef.current = []
    chunksRef.current = []
    setStatus("idle")
    setElapsed(0)
  }, [])

  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current)
      streamRef.current?.getTracks().forEach((t) => t.stop())
    }
  }, [])

  return { status, elapsed, micStatus, error, start, stop, cancel }
}

/* ------------------------------------------------------------------ */
/* Playback helper — find the frame at a given time                    */
/* ------------------------------------------------------------------ */

export function frameAt(frames: RecFrame[], t: number): RecFrame | null {
  if (!frames.length) return null
  if (t <= frames[0].t) return frames[0]
  const last = frames[frames.length - 1]
  if (t >= last.t) return last
  // binary search for the last frame with frame.t <= t
  let lo = 0
  let hi = frames.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (frames[mid].t <= t) lo = mid
    else hi = mid - 1
  }
  return frames[lo]
}

export function fmtClock(ms: number): string {
  const s = Math.floor(ms / 1000)
  const m = Math.floor(s / 60)
  return `${m}:${String(s % 60).padStart(2, "0")}`
}
