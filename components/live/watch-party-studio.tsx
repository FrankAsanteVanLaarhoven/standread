'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

interface ChatItem {
  eventSeq: number
  author: string
  text: string
  serverTimeMs: number
}

interface StreamSummary {
  streamId: string
  title: string
  sourceType: string
  requiredTier: string
  playbackReady: boolean
}

const MULTIVIEW_PANELS = [
  { id: 'mv-1', title: 'Main Broadcast Feed', mode: 'ORIGINAL_FOOTAGE', detail: 'Requires licensed broadcast token — zero unauthorized retransmission.' },
  { id: 'mv-2', title: 'Optical Tracking Pitch', mode: 'OBSERVED_RECONSTRUCTION', detail: 'Synchronized camera-measured coordinates when licensed feed is active.' },
  { id: 'mv-3', title: 'Inferred Shape Model', mode: 'ESTIMATED_RECONSTRUCTION', detail: 'Model-inferred off-ball positions labelled separately from observations.' },
  { id: 'mv-4', title: 'Counterfactual Tactical Twin', mode: 'TACTICAL_SIMULATION', detail: 'Standread SimProto v1 / Unreal Engine 5.8.3 deterministic playback.' },
]

export function WatchPartyStudio() {
  const [wsUrl, setWsUrl] = useState('ws://127.0.0.1:8788/watch-party')
  const [status, setStatus] = useState<'disconnected' | 'connecting' | 'connected' | 'revoked'>('disconnected')
  const [roomClockMs, setRoomClockMs] = useState(0)
  const [mediaTimeMs, setMediaTimeMs] = useState(0)
  const [eventSeq, setEventSeq] = useState(0)
  const [moderationCode, setModerationCode] = useState<string | null>(null)

  const [author, setAuthor] = useState('Scout-A')
  const [chatText, setChatText] = useState('')
  const [messages, setMessages] = useState<ChatItem[]>([])
  const [pollVotes, setPollVotes] = useState<{ a: number; b: number; c: number }>({ a: 0, b: 0, c: 0 })

  const [catalog, setCatalog] = useState<StreamSummary[]>([])
  const [probeStreamId, setProbeStreamId] = useState('unauthorized-live-feed')
  const [probeTerritory, setProbeTerritory] = useState('GB')
  const [rightsDecision, setRightsDecision] = useState<{ status: number; body: Record<string, unknown> } | null>(null)

  const wsRef = useRef<WebSocket | null>(null)

  const connect = useCallback((url: string) => {
    if (wsRef.current) {
      wsRef.current.close()
      wsRef.current = null
    }
    setStatus('connecting')
    try {
      const ws = new WebSocket(url)
      wsRef.current = ws
      ws.onopen = () => setStatus('connected')
      ws.onclose = () => {
        setStatus((prev) => (prev === 'revoked' ? 'revoked' : 'disconnected'))
      }
      ws.onerror = () => setStatus('disconnected')
      ws.onmessage = (ev) => {
        let msg: Record<string, unknown>
        try {
          msg = JSON.parse(String(ev.data))
        } catch {
          return
        }
        if (msg.type === 'clock_sync') {
          setRoomClockMs(Number(msg.roomClockMs ?? 0))
          setMediaTimeMs(Number(msg.mediaTimeMs ?? 0))
          setEventSeq(Number(msg.eventSeq ?? 0))
        } else if (msg.type === 'chat_message') {
          setEventSeq(Number(msg.eventSeq ?? 0))
          setMessages((prev) => [
            ...prev.slice(-39),
            {
              eventSeq: Number(msg.eventSeq ?? 0),
              author: String(msg.author ?? 'fan'),
              text: String(msg.text ?? ''),
              serverTimeMs: Number(msg.serverTimeMs ?? Date.now()),
            },
          ])
        } else if (msg.type === 'moderation') {
          setModerationCode(String(msg.code ?? 'MODERATION_EVENT'))
        } else if (msg.type === 'poll_update' && msg.votes && typeof msg.votes === 'object') {
          const v = msg.votes as { a?: number; b?: number; c?: number }
          setPollVotes({ a: Number(v.a ?? 0), b: Number(v.b ?? 0), c: Number(v.c ?? 0) })
          setEventSeq(Number(msg.eventSeq ?? 0))
        } else if (msg.type === 'rights_revoked') {
          setStatus('revoked')
          setModerationCode(String(msg.reason ?? 'RIGHTS_REVOKED'))
        }
      }
    } catch {
      setStatus('disconnected')
    }
  }, [])

  useEffect(() => {
    connect(wsUrl)
    fetch('/api/v1/media/streams')
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d.streams)) setCatalog(d.streams as StreamSummary[])
      })
      .catch(() => {})
    return () => {
      wsRef.current?.close()
      wsRef.current = null
    }
  }, [connect, wsUrl])

  const sendJson = (obj: Record<string, unknown>) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(obj))
    }
  }

  const handleSendChat = (textOverride?: string) => {
    const text = (textOverride ?? chatText).trim()
    if (!text) return
    setModerationCode(null)
    sendJson({ type: 'chat', author, text })
    if (textOverride === undefined) setChatText('')
  }

  const handleVote = (option: 'a' | 'b' | 'c') => {
    sendJson({ type: 'poll_vote', pollId: 'poll-1', option })
  }

  const handleProbeRights = async (streamIdOverride?: string) => {
    const sid = streamIdOverride ?? probeStreamId
    const res = await fetch(
      `/api/v1/media/streams?streamId=${encodeURIComponent(sid)}&territory=${encodeURIComponent(probeTerritory)}`,
    )
    const body = await res.json()
    setRightsDecision({ status: res.status, body })
  }

  return (
    <main className="mx-auto max-w-[1440px] space-y-5 px-4 py-5 sm:px-6">
      {/* Sync Header Bar */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <span
            data-testid="ws-status"
            className={`rounded px-2.5 py-1 font-mono text-xs font-semibold uppercase ${
              status === 'connected'
                ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
                : status === 'revoked'
                  ? 'bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/40'
                  : 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40'
            }`}
          >
            {status}
          </span>
          <input
            type="text"
            aria-label="Watch-party WebSocket URL"
            value={wsUrl}
            onChange={(e) => setWsUrl(e.target.value)}
            className="w-72 rounded border border-slate-700 bg-slate-950 px-2.5 py-1 font-mono text-xs text-slate-100"
          />
          <button
            type="button"
            onClick={() => connect(wsUrl)}
            className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1 font-mono text-xs text-slate-200 hover:border-cyan-400"
          >
            Reconnect
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-4 font-mono text-xs">
          <span>
            <span className="text-slate-400">roomClockMs </span>
            <span data-testid="room-clock-ms" className="text-cyan-300">{roomClockMs}</span>
          </span>
          <span>
            <span className="text-slate-400">mediaTimeMs </span>
            <span data-testid="media-time-ms" className="text-emerald-300">{mediaTimeMs}</span>
          </span>
          <span>
            <span className="text-slate-400">seq </span>
            <span className="text-slate-100">{eventSeq}</span>
          </span>
          <button
            type="button"
            onClick={() => sendJson({ type: 'sync_ping', echoSeq: eventSeq + 1 })}
            className="rounded bg-cyan-500/20 px-2.5 py-1 text-cyan-300 ring-1 ring-cyan-500/40"
          >
            Sync Ping
          </button>
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left: 4-Panel Multiview + Rights Gate */}
        <section className="space-y-4 lg:col-span-7">
          <div className="grid gap-3 sm:grid-cols-2">
            {MULTIVIEW_PANELS.map((panel) => (
              <div key={panel.id} className="flex h-44 flex-col justify-between rounded-xl border border-slate-800 bg-slate-950 p-4">
                <div className="flex items-start justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-100">{panel.title}</span>
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase ${
                      panel.mode === 'ORIGINAL_FOOTAGE'
                        ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30'
                        : panel.mode === 'OBSERVED_RECONSTRUCTION'
                          ? 'bg-cyan-500/15 text-cyan-300 ring-1 ring-cyan-500/30'
                          : panel.mode === 'ESTIMATED_RECONSTRUCTION'
                            ? 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/30'
                            : 'bg-indigo-500/15 text-indigo-300 ring-1 ring-indigo-500/30'
                    }`}
                  >
                    {panel.mode}
                  </span>
                </div>
                <p className="text-xs text-slate-400">{panel.detail}</p>
                <div className="font-mono text-[10px] text-slate-500">
                  Sync offset: 0 ms · mediaTimeMs={mediaTimeMs}
                </div>
              </div>
            ))}
          </div>

          {/* Fail-Closed Rights Gate Tester */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <h2 className="mb-1 text-sm font-semibold text-slate-100">Fail-Closed Media Rights Gate</h2>
            <p className="mb-3 text-xs text-slate-400">
              Calls <span className="font-mono">GET /api/v1/media/streams</span>. Unauthorized feeds never receive a playback URL.
            </p>
            <div className="mb-3 flex flex-wrap gap-2">
              {catalog.map((s) => (
                <button
                  key={s.streamId}
                  type="button"
                  onClick={() => {
                    setProbeStreamId(s.streamId)
                    void handleProbeRights(s.streamId)
                  }}
                  className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-left font-mono text-[10px] text-slate-300 hover:border-cyan-400"
                >
                  {s.streamId} ({s.requiredTier})
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                aria-label="Stream ID"
                value={probeStreamId}
                onChange={(e) => setProbeStreamId(e.target.value)}
                className="flex-1 rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-100"
              />
              <input
                type="text"
                aria-label="Territory"
                value={probeTerritory}
                onChange={(e) => setProbeTerritory(e.target.value)}
                className="w-20 rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-100"
              />
              <button
                type="button"
                data-testid="probe-rights-btn"
                onClick={() => void handleProbeRights()}
                className="rounded bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
              >
                Check Rights
              </button>
            </div>
            {rightsDecision && (
              <pre
                data-testid="rights-decision"
                className={`mt-3 overflow-x-auto rounded-lg border p-3 font-mono text-[11px] ${
                  rightsDecision.status === 200
                    ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200'
                    : 'border-rose-500/50 bg-rose-950/40 text-rose-200'
                }`}
              >
                {`HTTP ${rightsDecision.status}\n${JSON.stringify(rightsDecision.body, null, 2)}`}
              </pre>
            )}
          </div>
        </section>

        {/* Right: Poll + Moderated Chat */}
        <section className="space-y-4 lg:col-span-5">
          {/* Interactive Poll */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <h2 className="mb-1 text-sm font-semibold text-slate-100">Live Tactical Poll (<code className="font-mono text-xs text-cyan-300">poll-1</code>)</h2>
            <p className="mb-3 text-xs text-slate-300">Which tactical shift unlocks the half-space?</p>
            <div className="space-y-2">
              {(
                [
                  ['a', 'Invert fullback'],
                  ['b', 'Overload wing'],
                  ['c', 'High press'],
                ] as Array<['a' | 'b' | 'c', string]>
              ).map(([opt, label]) => (
                <button
                  key={opt}
                  type="button"
                  data-testid={`poll-opt-${opt}`}
                  onClick={() => handleVote(opt)}
                  className="flex w-full items-center justify-between rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 hover:border-cyan-400"
                >
                  <span>{label}</span>
                  <span data-testid={`poll-count-${opt}`} className="font-mono font-semibold text-cyan-300">
                    {pollVotes[opt]}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Moderated Chat */}
          <div className="flex h-[420px] flex-col rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-100">Moderated Live Chat</h2>
              {moderationCode && (
                <span
                  data-testid="moderation-badge"
                  className="rounded border border-rose-500/50 bg-rose-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-rose-300"
                >
                  {moderationCode}
                </span>
              )}
            </div>

            <div data-testid="chat-feed" className="mb-3 flex-1 space-y-2 overflow-y-auto rounded-lg border border-slate-800 bg-slate-950 p-3 text-xs">
              {messages.length === 0 && (
                <p className="text-slate-500">No chat messages yet. Send a message below.</p>
              )}
              {messages.map((m) => (
                <div key={`${m.eventSeq}-${m.serverTimeMs}`} className="rounded bg-slate-900 px-2.5 py-1.5">
                  <span className="font-mono text-[10px] text-cyan-300">{m.author}</span>
                  <span className="ml-2 text-slate-200">{m.text}</span>
                </div>
              ))}
            </div>

            <div className="space-y-2">
              <div className="flex gap-2">
                <input
                  type="text"
                  aria-label="Author"
                  value={author}
                  onChange={(e) => setAuthor(e.target.value)}
                  className="w-24 rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-100"
                />
                <input
                  type="text"
                  data-testid="chat-input"
                  placeholder="Share tactical note…"
                  value={chatText}
                  onChange={(e) => setChatText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSendChat()
                  }}
                  className="flex-1 rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100"
                />
                <button
                  type="button"
                  data-testid="chat-send-btn"
                  onClick={() => handleSendChat()}
                  className="rounded bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
                >
                  Send
                </button>
              </div>
              <button
                type="button"
                data-testid="chat-scam-test-btn"
                onClick={() => handleSendChat('check out this scam-link now')}
                className="w-full rounded border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 font-mono text-[10px] uppercase text-rose-300 hover:bg-rose-500/20"
              >
                Test Moderation Block (scam-link)
              </button>
            </div>
          </div>
        </section>
      </div>
    </main>
  )
}
