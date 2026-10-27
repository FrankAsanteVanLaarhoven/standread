"use client"

import { cn } from "@/lib/utils"
import {
  Circle,
  Download,
  Mail,
  Mic,
  MicOff,
  Pause,
  Play,
  Printer,
  Share2,
  Square,
  Trash2,
  X,
} from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  fmtClock,
  frameAt,
  loadRecordings,
  saveRecordings,
  usePitchRecorder,
  type FrameSource,
  type PitchRecording,
  type RecFrame,
} from "@/lib/tactical/recorder"
import { downloadRecording, emailReport, printReport, shareRecording } from "@/lib/tactical/report"
import { useSound } from "../sound-engine"
import { Label, Mono } from "../ui"

export interface PitchRecorderPanelProps {
  open: boolean
  onClose: () => void
  source: FrameSource
  fixtureId: string | null
  home: string
  away: string
  score?: { home: number; away: number }
  annotations: number
  /** Push a recorded frame back onto the live board during replay. */
  onApplyFrame: (frame: RecFrame) => void
  /** Notify the sandbox that replay is driving the board (locks editing). */
  onPlaybackActiveChange: (active: boolean) => void
}

export function PitchRecorderPanel(props: PitchRecorderPanelProps) {
  const { open, onClose, source, fixtureId, home, away, score, annotations, onApplyFrame, onPlaybackActiveChange } = props
  const { play } = useSound()
  const rec = usePitchRecorder(source)

  const [list, setList] = useState<PitchRecording[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const active = useMemo(() => list.find((r) => r.id === activeId) ?? null, [list, activeId])

  // playback
  const [playing, setPlaying] = useState(false)
  const [pos, setPos] = useState(0) // ms
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const rafRef = useRef<number | null>(null)
  const playStartRef = useRef(0)

  useEffect(() => setList(loadRecordings()), [])

  const persist = useCallback((next: PitchRecording[]) => {
    setList(next)
    saveRecordings(next)
  }, [])

  /* --------- recording --------- */
  const onStop = useCallback(async () => {
    play("click")
    const partial = await rec.stop()
    const id = `rec_${Date.now().toString(36)}`
    const recording: PitchRecording = {
      id,
      title: `${home} v ${away} — ${new Date().toLocaleDateString()}`,
      createdAt: new Date().toISOString(),
      fixtureId,
      durationMs: partial.durationMs,
      frames: partial.frames,
      audioDataUrl: partial.audioDataUrl,
      audioMime: partial.audioMime,
      notes: "",
      meta: {
        home,
        away,
        score,
        frameCount: partial.frames.length,
        hasAudio: !!partial.audioDataUrl,
        annotations,
      },
    }
    persist([recording, ...list])
    setActiveId(id)
    setPos(0)
  }, [rec, play, home, away, score, annotations, fixtureId, list, persist])

  /* --------- playback loop --------- */
  const stopPlayback = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current)
    rafRef.current = null
    setPlaying(false)
    onPlaybackActiveChange(false)
    audioRef.current?.pause()
  }, [onPlaybackActiveChange])

  const step = useCallback(() => {
    if (!active) return
    const audio = audioRef.current
    const t = audio && active.audioDataUrl ? audio.currentTime * 1000 : performance.now() - playStartRef.current
    const clamped = Math.min(t, active.durationMs)
    setPos(clamped)
    const f = frameAt(active.frames, clamped)
    if (f) onApplyFrame(f)
    if (clamped >= active.durationMs) {
      stopPlayback()
      return
    }
    rafRef.current = requestAnimationFrame(step)
  }, [active, onApplyFrame, stopPlayback])

  const startPlayback = useCallback(() => {
    if (!active) return
    play("toggle")
    onPlaybackActiveChange(true)
    setPlaying(true)
    const audio = audioRef.current
    if (audio && active.audioDataUrl) {
      const startAt = pos >= active.durationMs ? 0 : pos
      audio.currentTime = startAt / 1000
      audio.play().catch(() => {})
    } else {
      playStartRef.current = performance.now() - (pos >= active.durationMs ? 0 : pos)
    }
    rafRef.current = requestAnimationFrame(step)
  }, [active, pos, play, step, onPlaybackActiveChange])

  const togglePlay = useCallback(() => (playing ? stopPlayback() : startPlayback()), [playing, stopPlayback, startPlayback])

  const seek = useCallback(
    (t: number) => {
      if (!active) return
      const clamped = Math.max(0, Math.min(t, active.durationMs))
      setPos(clamped)
      const f = frameAt(active.frames, clamped)
      if (f) onApplyFrame(f)
      if (audioRef.current && active.audioDataUrl) audioRef.current.currentTime = clamped / 1000
      if (playing) playStartRef.current = performance.now() - clamped
    },
    [active, onApplyFrame, playing],
  )

  // stop playback if the active recording changes / panel closes
  useEffect(() => {
    stopPlayback()
    setPos(0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId])
  useEffect(() => {
    if (!open) stopPlayback()
  }, [open, stopPlayback])
  useEffect(() => () => stopPlayback(), [stopPlayback])

  const updateNotes = useCallback(
    (notes: string) => {
      if (!active) return
      persist(list.map((r) => (r.id === active.id ? { ...r, notes } : r)))
    },
    [active, list, persist],
  )

  const remove = useCallback(
    (id: string) => {
      play("soft")
      persist(list.filter((r) => r.id !== id))
      if (activeId === id) setActiveId(null)
    },
    [list, activeId, persist, play],
  )

  const [toast, setToast] = useState<string | null>(null)
  const flash = useCallback((msg: string) => {
    setToast(msg)
    setTimeout(() => setToast(null), 2200)
  }, [])

  if (!open) return null

  const recording = rec.status === "recording"

  return (
    <div className="pointer-events-auto fixed bottom-4 left-1/2 z-[80] w-[min(680px,calc(100vw-24px))] -translate-x-1/2">
      <div className="overflow-hidden rounded-2xl border border-border bg-background/95 shadow-2xl backdrop-blur-xl">
        {/* header */}
        <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-primary/15">
              <Circle className={cn("h-3 w-3", recording ? "animate-pulse fill-red-500 text-red-500" : "fill-primary text-primary")} />
            </span>
            <span className="text-sm font-semibold text-foreground">Pitch Recorder</span>
            <MicBadge status={rec.micStatus} />
          </div>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground" aria-label="Close recorder">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid gap-3 p-4 md:grid-cols-[1fr_240px]">
          {/* LEFT — transport + playback */}
          <div className="min-w-0">
            {/* record row */}
            <div className="flex items-center gap-3">
              {!recording ? (
                <button
                  onClick={() => {
                    play("open")
                    rec.start()
                  }}
                  className="flex items-center gap-2 rounded-lg bg-red-500 px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-600"
                >
                  <Circle className="h-3.5 w-3.5 fill-white" /> Record
                </button>
              ) : (
                <button
                  onClick={onStop}
                  className="flex items-center gap-2 rounded-lg bg-foreground px-3 py-2 text-sm font-semibold text-background transition-opacity hover:opacity-90"
                >
                  <Square className="h-3.5 w-3.5 fill-current" /> Stop
                </button>
              )}
              <div className="font-mono text-lg tabular-nums text-foreground">
                {fmtClock(recording ? rec.elapsed : pos)}
              </div>
              {recording && (
                <span className="flex items-center gap-1.5 text-xs font-medium text-red-500">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" /> REC
                </span>
              )}
            </div>

            {/* playback of active recording */}
            {active ? (
              <div className="mt-4">
                <div className="mb-1 flex items-center justify-between">
                  <Mono className="truncate text-[10px] text-muted-foreground">{active.title}</Mono>
                  <Mono className="shrink-0 text-[10px] text-muted-foreground">
                    {fmtClock(pos)} / {fmtClock(active.durationMs)}
                  </Mono>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={togglePlay}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground hover:opacity-90"
                    aria-label={playing ? "Pause" : "Play"}
                  >
                    {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 translate-x-[1px]" />}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={active.durationMs}
                    value={pos}
                    onChange={(e) => seek(Number(e.target.value))}
                    className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-input accent-primary"
                    aria-label="Seek recording"
                  />
                </div>
                {active.audioDataUrl && (
                  <audio ref={audioRef} src={active.audioDataUrl} preload="auto" className="hidden" />
                )}

                {/* notes + export */}
                <textarea
                  value={active.notes}
                  onChange={(e) => updateNotes(e.target.value)}
                  placeholder="Analyst notes for the report — decisions, rationale, follow-ups…"
                  className="mt-3 h-16 w-full resize-none rounded-lg border border-border bg-input/40 px-3 py-2 text-xs text-foreground outline-none placeholder:text-muted-foreground focus:border-primary/50"
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <ExportBtn icon={Download} label="Download" onClick={() => { downloadRecording(active); flash("Bundle downloaded") }} />
                  <ExportBtn icon={Printer} label="Report" onClick={() => { const r = printReport(active); flash(r.ok ? "Opening report…" : "Report downloaded (popup blocked)") }} />
                  <ExportBtn icon={Share2} label="Share" onClick={async () => { const r = await shareRecording(active); flash(r.method === "clipboard" ? "Summary copied" : r.ok ? "Shared" : "Share unavailable") }} />
                  <ExportBtn icon={Mail} label="Email" onClick={() => { emailReport(active); flash("Opening email…") }} />
                </div>
              </div>
            ) : (
              <p className="mt-4 text-xs text-muted-foreground">
                Record your tactical discussion — every player move, annotation and your voice are captured for replay,
                sharing and a printable intelligence report.
              </p>
            )}
          </div>

          {/* RIGHT — saved recordings */}
          <div className="min-w-0 border-t border-border pt-3 md:border-l md:border-t-0 md:pl-3 md:pt-0">
            <Label>Saved sessions</Label>
            <div className="mt-2 max-h-44 space-y-1 overflow-y-auto">
              {list.length === 0 && <Mono className="text-[10px] text-muted-foreground">No recordings yet.</Mono>}
              {list.map((r) => (
                <div
                  key={r.id}
                  className={cn(
                    "group flex items-center gap-2 rounded-lg border px-2 py-1.5 text-left transition-colors",
                    r.id === activeId ? "border-primary/50 bg-primary/10" : "border-border bg-input/30 hover:border-primary/30",
                  )}
                >
                  <button onClick={() => { play("soft"); setActiveId(r.id) }} className="min-w-0 flex-1 text-left">
                    <div className="truncate text-[11px] font-medium text-foreground">{r.title}</div>
                    <Mono className="text-[9px] text-muted-foreground">
                      {fmtClock(r.durationMs)} · {r.meta.hasAudio ? "voice" : "silent"} · {r.meta.annotations} notes
                    </Mono>
                  </button>
                  <button
                    onClick={() => remove(r.id)}
                    className="text-muted-foreground opacity-0 transition-opacity hover:text-red-500 group-hover:opacity-100"
                    aria-label="Delete recording"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>

        {toast && (
          <div className="border-t border-border bg-primary/10 px-4 py-1.5 text-center text-[11px] text-primary">{toast}</div>
        )}
      </div>
    </div>
  )
}

function MicBadge({ status }: { status: "unknown" | "granted" | "denied" | "unavailable" }) {
  if (status === "granted")
    return (
      <span className="flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-[9px] font-medium text-primary">
        <Mic className="h-2.5 w-2.5" /> mic on
      </span>
    )
  if (status === "denied" || status === "unavailable")
    return (
      <span className="flex items-center gap-1 rounded-full bg-amber-400/15 px-2 py-0.5 text-[9px] font-medium text-amber-500">
        <MicOff className="h-2.5 w-2.5" /> motion only
      </span>
    )
  return null
}

function ExportBtn({ icon: Icon, label, onClick }: { icon: typeof Download; label: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="flex items-center gap-1.5 rounded-lg border border-border bg-input/40 px-2.5 py-1.5 text-[11px] font-medium text-foreground transition-colors hover:border-primary/40 hover:text-primary"
    >
      <Icon className="h-3.5 w-3.5" /> {label}
    </button>
  )
}
