'use client'

import { useEffect, useRef, useState } from 'react'

type StudioProduct = 'SHOWCASE_REEL' | 'BALANCED_SCOUTING_REEL' | 'COMPLETE_ACTION_REEL'
type VisualizationMode =
  | 'ORIGINAL_FOOTAGE'
  | 'OBSERVED_RECONSTRUCTION'
  | 'ESTIMATED_RECONSTRUCTION'
  | 'TACTICAL_SIMULATION'
type ReplayMode = 'v1' | 'v2' | 'v3'

interface StudioChapter {
  key: string
  label: string
  startS: number
  endS: number
  startTimecode: string
  endTimecode: string
  durationS: number
  clipIds: string[]
  includesLimitations: boolean
}

interface StudioClip {
  clipId: string
  fixtureId: string
  chapterKey: string
  label: string
  durationS: number
  sourceProvider: string
  observedAt: string
  confidence: number
  rightsGranted: boolean
  derivativeTrailerAllowed: boolean
  trackingRightsGranted: boolean
  isUnsuccessful: boolean
}

interface StudioComposeResponse {
  allowed: boolean
  dataProvenance?: string
  player?: {
    playerId: string
    name: string
    club: string
    position: string
    age: number
    leagueCode: string
  }
  product?: StudioProduct
  productNotice?: string
  visualizationMode?: VisualizationMode
  epistemicClass?: string
  includesLimitations?: boolean
  totalDurationS?: number
  clipCount?: number
  chapters?: StudioChapter[]
  clips?: StudioClip[]
  ffmpegEdl?: {
    format: string
    renderStatus: string
    videoOutputUrl: string | null
    segments: Array<{
      order: number
      clipId: string
      inMs: number
      outMs: number
      durationS: number
    }>
  }
  rightsSummary?: {
    allFootageRightsCleared: boolean
    allDerivativeTrailerRightsCleared: boolean
    allTrackingRightsCleared: boolean
    unlicensedProbeIncluded: boolean
  }
  epistemicNotice?: string
  error?: string
  detail?: string
}

interface ReplayFrame {
  tick: number
  authorityHash: string
  holder: { side: string; id: string } | null
  ball: { x: number; y: number; z: number }
  players: Array<{ id: string; side: string; x: number; z: number; yaw: number }>
  events: Array<{ tick: number; kind: string; playerId: string }>
}

interface ReplayResponse {
  mode: ReplayMode
  dataProvenance: string
  rulesVersion: string
  m22GateStatus: string
  playerCount: number
  totalTicks: number
  sampledFrameCount: number
  initialStateHash: string
  finalStateHash: string
  expectedFinalStateHash: string
  parityVerified: boolean
  frames: ReplayFrame[]
}

const PLAYER_OPTIONS = [
  { id: 'sr-sc-cb-1', label: 'K. Mensah-Addo (CB)' },
  { id: 'sr-sc-dm-1', label: 'A. Kone (DM)' },
  { id: 'sr-sc-w-1', label: 'V. Santos (WINGER)' },
  { id: 'sr-sc-st-1', label: 'D. Eze (STRIKER)' },
  { id: 'sr-sc-gk-1', label: 'R. Oliveira (GK)' },
]

const CHAPTER_COLORS = [
  'bg-slate-600',
  'bg-cyan-500',
  'bg-sky-500',
  'bg-emerald-500',
  'bg-teal-500',
  'bg-indigo-500',
  'bg-amber-500',
  'bg-slate-500',
]

const PRODUCT_BADGE_MAP: Record<string, string> = {
  PROMOTIONAL_SHOWCASE_NOT_OBJECTIVE_SCOUTING: 'border-amber-500/50 bg-amber-500/15 text-amber-300',
  BALANCED_EVIDENCE_INCLUDES_LIMITATIONS: 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300',
  COMPLETE_AVAILABLE_ACTION_SEQUENCE: 'border-cyan-500/50 bg-cyan-500/15 text-cyan-300',
}

function ReplayPitch({ frame }: { frame: ReplayFrame }) {
  // Canonical Standread pitch: Sim.z in [-52.5, 52.5] is pitch length, Sim.x in [-34, 34] is pitch width.
  // Map -Sim.z left->right so home (+z) defends the left goal and attacks toward -z (right goal).
  const w = 680
  const h = 440
  const pad = 28
  const sx = (z: number) => pad + ((-z + 52.5) / 105) * (w - pad * 2)
  const sy = (x: number) => pad + ((x + 34) / 68) * (h - pad * 2)

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className="w-full rounded-xl border border-slate-800 bg-emerald-950/50"
      data-testid="studio-replay-pitch"
    >
      {/* Turf stripes */}
      {Array.from({ length: 10 }).map((_, i) => (
        <rect
          key={i}
          x={pad + (i * (w - pad * 2)) / 10}
          y={pad}
          width={(w - pad * 2) / 10}
          height={h - pad * 2}
          fill={i % 2 === 0 ? 'rgba(16,185,129,0.08)' : 'rgba(6,78,59,0.12)'}
        />
      ))}
      {/* Pitch outline & markings */}
      <rect x={pad} y={pad} width={w - pad * 2} height={h - pad * 2} fill="none" stroke="rgba(226,232,240,0.45)" strokeWidth="1.5" />
      <line x1={w / 2} y1={pad} x2={w / 2} y2={h - pad} stroke="rgba(226,232,240,0.45)" strokeWidth="1.5" />
      <circle cx={w / 2} cy={h / 2} r="54" fill="none" stroke="rgba(226,232,240,0.4)" strokeWidth="1.5" />
      <rect x={pad} y={sy(-20.16)} width={sx(36) - pad} height={sy(20.16) - sy(-20.16)} fill="none" stroke="rgba(226,232,240,0.4)" strokeWidth="1.2" />
      <rect x={sx(-36)} y={sy(-20.16)} width={w - pad - sx(-36)} height={sy(20.16) - sy(-20.16)} fill="none" stroke="rgba(226,232,240,0.4)" strokeWidth="1.2" />

      {/* Players */}
      {frame.players.map((p) => {
        const cx = sx(p.z)
        const cy = sy(p.x)
        const isHome = p.side === 'home'
        // facingYaw = atan2(-vx, -vz) => -vz = cos(yaw) along screen +X, vx = -sin(yaw) along screen +Y
        const tx = cx + Math.cos(p.yaw) * 11
        const ty = cy - Math.sin(p.yaw) * 11
        return (
          <g key={p.id} data-player-side={p.side}>
            <line x1={cx} y1={cy} x2={tx} y2={ty} stroke={isHome ? '#67e8f9' : '#fda4af'} strokeWidth="1.8" />
            <circle
              cx={cx}
              cy={cy}
              r={frame.holder?.id === p.id ? 7.5 : 6}
              fill={isHome ? '#06b6d4' : '#e11d48'}
              stroke={frame.holder?.id === p.id ? '#fde047' : '#0f172a'}
              strokeWidth={frame.holder?.id === p.id ? 2 : 1.2}
            />
          </g>
        )
      })}

      {/* Ball */}
      <circle
        cx={sx(frame.ball.z)}
        cy={sy(frame.ball.x)}
        r={4.2}
        fill="#f8fafc"
        stroke="#0f172a"
        strokeWidth="1.4"
      />
    </svg>
  )
}

export function StudioReplayDesk() {
  // Section A: Trailer Studio state
  const [playerId, setPlayerId] = useState<string>('sr-sc-cb-1')
  const [product, setProduct] = useState<StudioProduct>('BALANCED_SCOUTING_REEL')
  const [visualizationMode, setVisualizationMode] = useState<VisualizationMode>('ORIGINAL_FOOTAGE')
  const [includeUnrightedProbe, setIncludeUnrightedProbe] = useState<boolean>(false)
  const [composeStatus, setComposeStatus] = useState<number>(200)
  const [studio, setStudio] = useState<StudioComposeResponse | null>(null)
  const [studioLoading, setStudioLoading] = useState<boolean>(false)
  const [showEdl, setShowEdl] = useState<boolean>(false)
  const composeReqRef = useRef(0)

  // Section B: Replay Inspector state
  const [replayMode, setReplayMode] = useState<ReplayMode>('v1')
  const [replay, setReplay] = useState<ReplayResponse | null>(null)
  const [replayError, setReplayError] = useState<string | null>(null)
  const [replayLoading, setReplayLoading] = useState<boolean>(false)
  const [frameIdx, setFrameIdx] = useState<number>(0)
  const [playing, setPlaying] = useState<boolean>(false)
  const replayReqRef = useRef(0)

  useEffect(() => {
    const reqId = ++composeReqRef.current
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      setStudioLoading(true)
      try {
        const res = await fetch('/api/v1/studio/compose', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            playerId,
            product,
            visualizationMode,
            includeUnrightedProbe,
          }),
        })
        const json = (await res.json()) as StudioComposeResponse
        if (reqId !== composeReqRef.current) return
        setComposeStatus(res.status)
        setStudio(json)
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return
        if (reqId !== composeReqRef.current) return
        setComposeStatus(500)
        setStudio({ allowed: false, error: 'NETWORK_ERROR', detail: 'Unable to reach /api/v1/studio/compose' })
      } finally {
        if (reqId === composeReqRef.current) setStudioLoading(false)
      }
    }, 150)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [playerId, product, visualizationMode, includeUnrightedProbe])

  useEffect(() => {
    const reqId = ++replayReqRef.current
    const controller = new AbortController()
    setPlaying(false)
    setReplayLoading(true)
    setReplayError(null)
    fetch(`/api/v1/studio/replay?mode=${encodeURIComponent(replayMode)}`, { signal: controller.signal })
      .then(async (res) => {
        const json = (await res.json()) as ReplayResponse & { error?: string }
        if (reqId !== replayReqRef.current) return
        if (!res.ok) {
          setReplayError(json.error ?? `HTTP ${res.status}`)
          return
        }
        setReplay(json)
        setFrameIdx(0)
      })
      .catch((err) => {
        if ((err as { name?: string })?.name === 'AbortError') return
        if (reqId !== replayReqRef.current) return
        setReplayError('Unable to load /api/v1/studio/replay')
      })
      .finally(() => {
        if (reqId === replayReqRef.current) setReplayLoading(false)
      })
    return () => controller.abort()
  }, [replayMode])

  useEffect(() => {
    if (!playing || !replay || replay.frames.length === 0) return
    const handle = window.setInterval(() => {
      setFrameIdx((prev) => (prev + 1) % replay.frames.length)
    }, 140)
    return () => window.clearInterval(handle)
  }, [playing, replay])

  const activeFrame = replay?.frames[Math.min(frameIdx, Math.max(0, (replay?.frames.length ?? 1) - 1))] ?? null

  return (
    <div className="mx-auto max-w-[1440px] space-y-6 px-4 py-6 sm:px-6">
      {/* Header Banner */}
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold text-slate-100">Studio Trailer Composer & Historical Match Replay</h1>
          <p className="text-sm text-slate-400">
            Position-adaptive 120–180s rights-gated player dossier EDL composer paired with deterministic V1/V2/V3
            canonical match replay inspection.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 font-mono text-[10px] uppercase tracking-wider">
          <span className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-amber-300">
            SYNTHETIC LAB FIXTURE
          </span>
          <span className="rounded border border-cyan-500/40 bg-cyan-500/10 px-2 py-1 text-cyan-300">
            EDL READY (FFMPEG NOT INSTALLED)
          </span>
          <span className="rounded border border-rose-500/40 bg-rose-500/10 px-2 py-1 text-rose-300">
            M2.2 GATE UNRESOLVED
          </span>
        </div>
      </div>

      {/* Section A — Automated Player Trailer Studio */}
      <section className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-mono text-xs uppercase tracking-wider text-cyan-300">Section A — Automated Player Trailer Studio</h2>
            <p className="text-xs text-slate-400">Select player, editorial product, and epistemic visualization mode.</p>
          </div>
          {studioLoading && <span className="font-mono text-[10px] text-cyan-400">Composing EDL…</span>}
        </div>

        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-xs">
          <label className="flex items-center gap-2">
            <span className="font-mono text-[10px] uppercase text-slate-400">Player</span>
            <select
              value={playerId}
              onChange={(e) => setPlayerId(e.target.value)}
              className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
            >
              {PLAYER_OPTIONS.map((p) => (
                <option key={p.id} value={p.id}>{p.label}</option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2">
            <span className="font-mono text-[10px] uppercase text-slate-400">Product</span>
            <select
              value={product}
              onChange={(e) => setProduct(e.target.value as StudioProduct)}
              data-testid="studio-product-select"
              className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
            >
              <option value="BALANCED_SCOUTING_REEL">Balanced Scouting Reel</option>
              <option value="SHOWCASE_REEL">Showcase Reel (Promotional)</option>
              <option value="COMPLETE_ACTION_REEL">Complete Action Reel</option>
            </select>
          </label>
          <label className="flex items-center gap-2">
            <span className="font-mono text-[10px] uppercase text-slate-400">Mode</span>
            <select
              value={visualizationMode}
              onChange={(e) => setVisualizationMode(e.target.value as VisualizationMode)}
              className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
            >
              <option value="ORIGINAL_FOOTAGE">Original Footage</option>
              <option value="OBSERVED_RECONSTRUCTION">Observed Reconstruction</option>
              <option value="ESTIMATED_RECONSTRUCTION">Estimated Reconstruction</option>
              <option value="TACTICAL_SIMULATION">Tactical Simulation</option>
            </select>
          </label>
          <label className="flex cursor-pointer items-center gap-2 rounded border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-rose-200">
            <input
              type="checkbox"
              checked={includeUnrightedProbe}
              onChange={(e) => setIncludeUnrightedProbe(e.target.checked)}
              data-testid="studio-probe-403"
            />
            <span className="font-mono text-[10px] uppercase">Probe Unlicensed Broadcast Clip (Expect 403)</span>
          </label>
        </div>

        {composeStatus === 403 && studio && !studio.allowed && (
          <div
            data-testid="studio-rights-denied"
            className="rounded-lg border border-rose-500/50 bg-rose-500/15 p-4 font-mono text-xs text-rose-200"
          >
            <div className="font-semibold text-rose-100">HTTP 403 — FAIL-CLOSED RIGHTS GATE BLOCKED COMPOSE</div>
            <div className="mt-1">Error: {studio.error} · Reason: {studio.detail}</div>
            <div className="mt-1 text-[10px] text-rose-300">Zero video URLs or EDL segments emitted. Uncheck the probe to restore rights-cleared lab composition.</div>
          </div>
        )}

        {composeStatus !== 200 && composeStatus !== 403 && studio && (
          <div
            data-testid="studio-compose-error"
            className="rounded-lg border border-amber-500/50 bg-amber-500/15 p-4 font-mono text-xs text-amber-200"
          >
            <div className="font-semibold text-amber-100">HTTP {composeStatus} — STUDIO COMPOSE ERROR</div>
            <div className="mt-1">Error: {studio.error ?? 'UNKNOWN_ERROR'} · Detail: {studio.detail ?? 'No details provided'}</div>
          </div>
        )}

        {composeStatus === 200 && studio && studio.allowed && studio.chapters && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] uppercase">
                <span className={`rounded border px-2 py-1 ${PRODUCT_BADGE_MAP[studio.productNotice ?? ''] ?? 'border-slate-700 text-slate-300'}`}>
                  {studio.productNotice}
                </span>
                <span className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-300">
                  {studio.epistemicClass}
                </span>
                <span className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-cyan-300">
                  {studio.clipCount} clips · {studio.totalDurationS?.toFixed(0)}s total
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowEdl((v) => !v)}
                className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1 font-mono text-[10px] uppercase text-slate-200 hover:bg-slate-700"
              >
                {showEdl ? 'Hide FFmpeg EDL JSON' : 'Show FFmpeg EDL JSON'}
              </button>
            </div>

            {/* 180s Timeline Bar */}
            <div className="space-y-2" data-testid="studio-timeline">
              <div className="flex h-10 w-full overflow-hidden rounded-lg border border-slate-800 bg-slate-950">
                {studio.chapters.map((ch, idx) => {
                  const pct = (ch.durationS / Math.max(1, studio.totalDurationS ?? 180)) * 100
                  const bg = ch.includesLimitations ? 'bg-amber-500/80' : CHAPTER_COLORS[idx % CHAPTER_COLORS.length]
                  return (
                    <div
                      key={ch.key}
                      style={{ width: `${pct}%` }}
                      title={`${ch.label} (${ch.startTimecode}–${ch.endTimecode}, ${ch.durationS}s)`}
                      className={`${bg} flex flex-col items-center justify-center overflow-hidden border-r border-slate-950/70 px-1 text-[9px] font-mono text-slate-950`}
                    >
                      <span className="truncate font-semibold">{ch.durationS}s</span>
                    </div>
                  )
                })}
              </div>
              <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-4">
                {studio.chapters.map((ch) => (
                  <div key={ch.key} className="rounded border border-slate-800 bg-slate-950/70 px-2.5 py-1.5 text-[11px]">
                    <div className="flex items-center justify-between font-mono text-[10px] text-cyan-300">
                      <span>{ch.startTimecode}–{ch.endTimecode}</span>
                      <span>{ch.includesLimitations ? 'LIMITATION' : `${ch.durationS}s`}</span>
                    </div>
                    <div className="truncate text-slate-200">{ch.label}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Clip Provenance Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 font-mono text-[10px] uppercase text-slate-400">
                  <tr>
                    <th className="py-2 pr-3">Clip ID</th>
                    <th className="py-2 pr-3">Chapter</th>
                    <th className="py-2 pr-3">Provider</th>
                    <th className="py-2 pr-3 text-right">Conf</th>
                    <th className="py-2 pr-3">Rights</th>
                    <th className="py-2 pr-3">Type</th>
                    <th className="py-2 text-right">Dur</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {studio.clips?.map((clip) => (
                    <tr key={clip.clipId}>
                      <td className="py-1.5 pr-3 font-mono text-[11px] text-slate-200">{clip.clipId}</td>
                      <td className="py-1.5 pr-3 text-slate-300">{clip.label}</td>
                      <td className="py-1.5 pr-3 font-mono text-[10px] text-slate-400">{clip.sourceProvider}</td>
                      <td className="py-1.5 pr-3 text-right font-mono text-slate-200">{clip.confidence.toFixed(2)}</td>
                      <td className="py-1.5 pr-3 font-mono text-[10px] text-emerald-300">
                        {clip.rightsGranted && clip.derivativeTrailerAllowed ? 'CLEARED' : 'BLOCKED'}
                      </td>
                      <td className="py-1.5 pr-3 font-mono text-[10px]">
                        <span className={clip.isUnsuccessful ? 'text-amber-300' : 'text-cyan-300'}>
                          {clip.isUnsuccessful ? 'LIMITATION' : 'POSITIVE'}
                        </span>
                      </td>
                      <td className="py-1.5 text-right font-mono text-slate-200">{clip.durationS}s</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {showEdl && studio.ffmpegEdl && (
              <pre className="max-h-60 overflow-auto rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-[10px] text-slate-300">
                {JSON.stringify(studio.ffmpegEdl, null, 2)}
              </pre>
            )}
            <p className="font-mono text-[10px] text-slate-500">{studio.epistemicNotice}</p>
          </div>
        )}
      </section>

      {/* Section B — Deterministic Historical Match Replay Inspector */}
      <section className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-mono text-xs uppercase tracking-wider text-emerald-300">
              Section B — Deterministic Historical Match Replay Inspector
            </h2>
            <p className="text-xs text-slate-400">
              Replays canonical V1 frozen fixture and deterministic V2/V3 simulation schedules with per-tick FNV-1a verification.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5 font-mono text-[11px]">
            {([
              ['v1', 'V1 Frozen M1.1'],
              ['v2', 'V2 M1.3 (5-Player)'],
              ['v3', 'V3 M2.1 (22-Player)'],
            ] as Array<[ReplayMode, string]>).map(([m, lbl]) => (
              <button
                key={m}
                type="button"
                data-testid={`replay-mode-${m}`}
                onClick={() => setReplayMode(m)}
                className={
                  replayMode === m
                    ? 'rounded bg-emerald-500/20 px-2.5 py-1 text-emerald-200 ring-1 ring-emerald-400/50'
                    : 'rounded bg-slate-800 px-2.5 py-1 text-slate-300 hover:bg-slate-700'
                }
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        {replayError && (
          <div className="rounded border border-rose-500/40 bg-rose-500/10 p-3 font-mono text-xs text-rose-300">
            Error: {replayError}
          </div>
        )}

        {replayLoading && <div className="font-mono text-xs text-cyan-400">Replaying canonical fixture…</div>}

        {replay && activeFrame && (
          <div className="grid gap-4 lg:grid-cols-12">
            <div className="space-y-3 lg:col-span-8">
              <ReplayPitch frame={activeFrame} />
              <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-xs">
                <button
                  type="button"
                  onClick={() => setPlaying((p) => !p)}
                  className="rounded border border-cyan-500/40 bg-cyan-500/15 px-3 py-1 font-mono text-[11px] text-cyan-200 hover:bg-cyan-500/25"
                >
                  {playing ? 'Pause' : 'Play'}
                </button>
                <input
                  type="range"
                  min={0}
                  max={Math.max(0, replay.frames.length - 1)}
                  value={frameIdx}
                  onChange={(e) => {
                    setPlaying(false)
                    setFrameIdx(Number(e.target.value))
                  }}
                  className="flex-1 accent-cyan-400"
                />
                <span className="font-mono text-[11px] text-slate-200">
                  Tick {activeFrame.tick} / {replay.totalTicks}
                </span>
              </div>
            </div>

            <div className="space-y-3 lg:col-span-4">
              <div className="space-y-2 rounded-lg border border-slate-800 bg-slate-950/80 p-3 font-mono text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Rules Version</span>
                  <span className="text-cyan-300">{replay.rulesVersion}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Authority Hash</span>
                  <span data-testid="studio-replay-hash" className="text-emerald-300">{activeFrame.authorityHash}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Actors</span>
                  <span className="text-slate-200">{activeFrame.players.length}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Final Hash</span>
                  <span className="text-slate-300">{replay.finalStateHash}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Parity Check</span>
                  <span className={replay.parityVerified ? 'text-emerald-300' : 'text-rose-300'}>
                    {replay.parityVerified ? 'PARITY VERIFIED' : 'HASH MISMATCH'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Ball (x, y, z)</span>
                  <span className="text-slate-200">
                    {activeFrame.ball.x.toFixed(2)}, {activeFrame.ball.y.toFixed(2)}, {activeFrame.ball.z.toFixed(2)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">M2.2 Gate</span>
                  <span className="text-amber-300">{replay.m22GateStatus}</span>
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 font-mono text-[10px] text-slate-400">
                <div className="mb-1 uppercase text-slate-300">Tick Events ({activeFrame.events.length})</div>
                {activeFrame.events.length === 0 ? (
                  <div>No events emitted on this sampled tick.</div>
                ) : (
                  <ul className="space-y-1">
                    {activeFrame.events.slice(-4).map((ev, i) => (
                      <li key={i} className="text-cyan-200">t={ev.tick} · {ev.kind} · {ev.playerId}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  )
}

