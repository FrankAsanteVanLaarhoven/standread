'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

interface SimPlayer {
  id: string
  side: 'home' | 'away'
  role?: string
  x: number
  z: number
  vx: number
  vz: number
  yaw: number
}

interface SimSnapshot {
  type: 'state_snapshot'
  proto: string
  rulesVersion: string
  sessionId: string
  tick: number
  authorityHash: string
  paused?: boolean
  holder?: { side: string; id: string } | null
  ball: { x: number; y: number; z: number }
  players: SimPlayer[]
}

const RULES_MODES = [
  { key: 'standread-football-m1.1-v1', label: 'V1 (M1.1)' },
  { key: 'standread-football-m1.3-v2', label: 'V2 (M1.3)' },
  { key: 'standread-football-m2.1-v3', label: 'V3 (22-Player)' },
]

export function SimTelemetryStudio() {
  const [wsUrl, setWsUrl] = useState('ws://127.0.0.1:8787/sim')
  const [status, setStatus] = useState<'disconnected' | 'connecting' | 'connected'>('disconnected')
  const [snap, setSnap] = useState<SimSnapshot | null>(null)
  const [simError, setSimError] = useState<string | null>(null)
  const [clientSeq, setClientSeq] = useState(0)

  // MotionField governance & contact/skate evaluator state
  const [provenance, setProvenance] = useState<'MEASURED_MOCAP' | 'INFERRED_VIDEO' | 'SYNTHETIC'>('MEASURED_MOCAP')
  const [license, setLicense] = useState(true)
  const [consent, setConsent] = useState(true)
  const [split, setSplit] = useState<'train' | 'val' | 'test'>('train')
  const [contactNoiseCm, setContactNoiseCm] = useState(2.1)
  const [mfResult, setMfResult] = useState<{ status: number; body: Record<string, unknown> } | null>(null)
  const [mfLoading, setMfLoading] = useState(false)

  const wsRef = useRef<WebSocket | null>(null)

  const connect = useCallback((url: string) => {
    wsRef.current?.close()
    wsRef.current = null
    setStatus('connecting')
    setSimError(null)
    try {
      const ws = new WebSocket(url)
      wsRef.current = ws
      ws.onopen = () => setStatus('connected')
      ws.onclose = () => setStatus('disconnected')
      ws.onerror = () => setStatus('disconnected')
      ws.onmessage = (ev) => {
        let msg: Record<string, unknown>
        try {
          msg = JSON.parse(String(ev.data))
        } catch {
          return
        }
        if (msg.type === 'state_snapshot') {
          setSnap(msg as unknown as SimSnapshot)
        } else if (msg.type === 'error') {
          setSimError(`${String(msg.code)}: ${String(msg.message)}`)
        }
      }
    } catch {
      setStatus('disconnected')
    }
  }, [])

  useEffect(() => {
    connect(wsUrl)
    return () => {
      wsRef.current?.close()
      wsRef.current = null
    }
  }, [connect, wsUrl])

  const sendRaw = (obj: Record<string, unknown>) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(obj))
    }
  }

  const sendInput = (partial: Partial<{ x: number; z: number; sprint: boolean; shoot: boolean; pause: boolean; reset: boolean }>) => {
    const seq = clientSeq + 1
    setClientSeq(seq)
    sendRaw({
      type: 'input_command',
      proto: 'standread.simproto/1',
      clientSeq: seq,
      stepNow: true,
      input: {
        x: partial.x ?? 0,
        z: partial.z ?? 0,
        sprint: partial.sprint ?? false,
        shoot: partial.shoot ?? false,
        passTargetId: null,
        selectId: null,
        pause: partial.pause ?? false,
        reset: partial.reset ?? false,
      },
    })
  }

  const switchMode = (rulesVersion: string) => {
    setSimError(null)
    sendRaw({ type: 'session_mode', proto: 'standread.simproto/1', rulesVersion })
  }

  const runMotionField = async (override?: Partial<{ consent: boolean; license: boolean; provenance: 'MEASURED_MOCAP' | 'INFERRED_VIDEO' | 'SYNTHETIC'; split: 'train' | 'val' | 'test'; contactNoiseCm: number }>) => {
    setMfLoading(true)
    try {
      const res = await fetch('/api/v1/motionfield/evaluate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          datasetId: 'mf-lab-01',
          provenance: override?.provenance ?? provenance,
          commercialAnimationLicense: override?.license ?? license,
          athleteConsentRecorded: override?.consent ?? consent,
          split: override?.split ?? split,
          contactNoiseCm: override?.contactNoiseCm ?? contactNoiseCm,
        }),
      })
      const body = await res.json()
      setMfResult({ status: res.status, body })
    } finally {
      setMfLoading(false)
    }
  }

  const tracked = snap?.players[0]
  const ueX = tracked ? (-tracked.z * 100).toFixed(1) : '0.0'
  const ueY = tracked ? (tracked.x * 100).toFixed(1) : '0.0'
  const ueZ = snap ? (snap.ball.y * 100).toFixed(1) : '11.0'
  const ueYaw = tracked ? (-(tracked.yaw * 180) / Math.PI).toFixed(1) : '0.0'

  return (
    <main className="mx-auto max-w-[1440px] space-y-5 px-4 py-5 sm:px-6">
      {/* Status & Mode Bar */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span
            data-testid="sim-ws-status"
            className={`rounded px-2.5 py-1 font-mono text-xs font-semibold uppercase ${
              status === 'connected'
                ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
                : 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40'
            }`}
          >
            {status}
          </span>
          <input
            type="text"
            aria-label="SimHost URL"
            value={wsUrl}
            onChange={(e) => setWsUrl(e.target.value)}
            className="w-60 rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-slate-100"
          />
          <span className="rounded border border-rose-500/40 bg-rose-500/10 px-2 py-1 font-mono text-[10px] font-semibold uppercase text-rose-300">
            M2.2 NATIVE PARITY GATE: UNRESOLVED
          </span>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {RULES_MODES.map((m) => (
            <button
              key={m.key}
              type="button"
              data-testid={`mode-${m.key}`}
              onClick={() => switchMode(m.key)}
              className={
                snap?.rulesVersion === m.key
                  ? 'rounded bg-cyan-500 px-2.5 py-1 font-mono text-[11px] font-semibold text-slate-950'
                  : 'rounded border border-slate-700 bg-slate-950 px-2.5 py-1 font-mono text-[11px] text-slate-300 hover:border-cyan-400'
              }
            >
              {m.label}
            </button>
          ))}
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left: Live 105m x 68m SimHost Pitch */}
        <section className="space-y-4 lg:col-span-7">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 font-mono text-xs">
              <span>
                <span className="text-slate-400">tick </span>
                <span className="text-slate-100">{snap?.tick ?? 0}</span>
                <span className="ml-3 text-slate-400">hash </span>
                <span data-testid="authority-hash" className="text-cyan-300">{snap?.authorityHash ?? '--------'}</span>
                <span className="ml-3 text-slate-400">players </span>
                <span data-testid="player-count" className="text-emerald-300">{snap?.players.length ?? 0}</span>
              </span>
              <span className="text-[11px] text-slate-400">
                UE5 Coord: ({ueX}, {ueY}, {ueZ}) cm · Yaw {ueYaw}°
              </span>
            </div>

            {simError && <div className="mb-2 rounded border border-rose-500/40 bg-rose-500/10 p-2 font-mono text-xs text-rose-200">{simError}</div>}

            <svg
              viewBox="-55 -37 110 74"
              className="h-auto w-full rounded-lg border border-emerald-900/70 bg-emerald-950"
              role="img"
              aria-label="Live SimProto v1 pitch telemetry"
            >
              <g fill="none" stroke="rgba(226,232,240,0.4)" strokeWidth={0.35}>
                <rect x={-52.5} y={-34} width={105} height={68} />
                <line x1={0} y1={-34} x2={0} y2={34} />
                <circle cx={0} cy={0} r={9.15} />
                <rect x={-52.5} y={-20.16} width={16.5} height={40.32} />
                <rect x={36} y={-20.16} width={16.5} height={40.32} />
              </g>

              {snap?.players.map((p) => (
                <g key={p.id} data-testid={`sim-player-${p.id}`} transform={`translate(${p.x}, ${p.z})`}>
                  <circle
                    r={1.6}
                    fill={p.side === 'home' ? '#06b6d4' : '#f43f5e'}
                    stroke="#f8fafc"
                    strokeWidth={0.3}
                  />
                </g>
              ))}

              {snap && (
                <circle
                  cx={snap.ball.x}
                  cy={snap.ball.z}
                  r={0.85}
                  fill="#fde047"
                  stroke="#0f172a"
                  strokeWidth={0.25}
                />
              )}
            </svg>

            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={() => sendInput({ z: -1, sprint: true })} className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1 font-mono text-xs hover:border-cyan-400">Move N</button>
              <button type="button" onClick={() => sendInput({ z: 1 })} className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1 font-mono text-xs hover:border-cyan-400">Move S</button>
              <button type="button" onClick={() => sendInput({ x: -1 })} className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1 font-mono text-xs hover:border-cyan-400">Move W</button>
              <button type="button" onClick={() => sendInput({ x: 1 })} className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1 font-mono text-xs hover:border-cyan-400">Move E</button>
              <button type="button" onClick={() => sendInput({ shoot: true })} className="rounded border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 font-mono text-xs text-amber-300">Shoot</button>
              <button type="button" onClick={() => sendInput({ pause: true })} className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1 font-mono text-xs">Pause</button>
              <button type="button" onClick={() => sendInput({ reset: true })} className="rounded border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1 font-mono text-xs text-cyan-300">Reset</button>
              <button type="button" onClick={() => sendRaw({ type: 'ping', proto: 'standread.simproto/1', t: Date.now() })} className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1 font-mono text-xs">Ping</button>
            </div>
          </div>
        </section>

        {/* Right: MotionField Governance & PyTorch Contact/Skate Evaluator */}
        <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 lg:col-span-5">
          <div className="mb-1 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100">MotionField Governance &amp; PyTorch Metrics</h2>
            <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 font-mono text-[9px] uppercase text-indigo-300">
              p95 ≤ 5 cm
            </span>
          </div>
          <p className="mb-3 text-xs text-slate-400">
            Invokes <code className="font-mono text-slate-300">motionfield/cli_evaluate.py</code> behind fail-closed consent,
            license, and split-isolation gates.
          </p>

          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="font-mono uppercase text-slate-400">Provenance</span>
                <select aria-label="MotionField provenance" value={provenance} onChange={(e) => setProvenance(e.target.value as typeof provenance)} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100">
                  <option value="MEASURED_MOCAP">MEASURED_MOCAP</option>
                  <option value="INFERRED_VIDEO">INFERRED_VIDEO</option>
                  <option value="SYNTHETIC">SYNTHETIC</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-mono uppercase text-slate-400">Split</span>
                <select aria-label="MotionField split" value={split} onChange={(e) => setSplit(e.target.value as typeof split)} className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100">
                  <option value="train">train</option>
                  <option value="val">val</option>
                  <option value="test">test</option>
                </select>
              </label>
            </div>

            <div className="flex flex-wrap gap-4 text-[11px] text-slate-300">
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={license} onChange={(e) => setLicense(e.target.checked)} data-testid="mf-license" />
                Commercial license
              </label>
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} data-testid="mf-consent" />
                Athlete consent
              </label>
            </div>

            <label className="block space-y-1">
              <span className="flex justify-between font-mono text-[11px] text-slate-400">
                <span>Contact Noise (cm)</span>
                <span className="text-slate-100">{contactNoiseCm.toFixed(1)} cm</span>
              </span>
              <input type="range" min={0.5} max={10} step={0.1} value={contactNoiseCm} onChange={(e) => setContactNoiseCm(Number(e.target.value))} className="w-full accent-cyan-400" />
            </label>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                data-testid="mf-eval-btn"
                disabled={mfLoading}
                onClick={() => void runMotionField()}
                className="rounded bg-cyan-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
              >
                {mfLoading ? 'Evaluating…' : 'Run PyTorch Check'}
              </button>
              <button
                type="button"
                data-testid="mf-no-consent-btn"
                disabled={mfLoading}
                onClick={() => {
                  setProvenance('MEASURED_MOCAP')
                  setConsent(false)
                  void runMotionField({ provenance: 'MEASURED_MOCAP', consent: false })
                }}
                className="rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 font-mono text-[11px] font-semibold text-rose-300"
              >
                Test Missing Consent (403)
              </button>
            </div>

            {mfResult && (
              <pre
                data-testid="mf-result"
                className={`overflow-x-auto rounded-lg border p-3 font-mono text-[11px] ${
                  mfResult.status === 200
                    ? mfResult.body.passes5cmGate
                      ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200'
                      : 'border-amber-500/50 bg-amber-950/30 text-amber-200'
                    : 'border-rose-500/50 bg-rose-950/40 text-rose-200'
                }`}
              >
                {`HTTP ${mfResult.status}\n${JSON.stringify(mfResult.body, null, 2)}`}
              </pre>
            )}
          </div>
        </section>
      </div>
    </main>
  )
}

