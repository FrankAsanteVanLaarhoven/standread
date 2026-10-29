"use client"

import dynamic from 'next/dynamic'
import { useEffect, useRef, useState } from 'react'
import { PlaySession, deviceInput } from '@/lib/league/play-session'
import { leagueSnapshot } from '@/lib/league/simulation-view'
import { stateHash } from '@/lib/league/simulation'
import { PitchMarkings, PITCH_VIEW } from './pitch-marks'
import { Glass, NeonButton } from '../ui'
import type { PlayCamera } from './play-stadium'

const Stadium = dynamic(() => import('./play-stadium'), { ssr: false, loading: () => <p className="p-6" role="status">Loading the training stadium…</p> })
const cameras: PlayCamera[] = ['broadcast', 'tactical', 'player']
const controls = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyE', 'Space', 'ShiftLeft', 'ShiftRight', 'KeyP', 'KeyC'])

export function PlayTraining({ active = true, fullTeam = false }: { active?: boolean; fullTeam?:boolean }) {
  const [session] = useState(() => new PlaySession({fullTeam}))
  const [view, setView] = useState<'3d' | '2d'>('3d')
  const [camera, setCamera] = useState<PlayCamera>('broadcast')
  const [, refresh] = useState(0)
  const [message, setMessage] = useState('Ready. Start training, then move toward the far goal.')
  const [padName, setPadName] = useState('No gamepad connected')
  const keys = useRef(new Set<string>()), touch = useRef(new Set<string>())
  const pulses = useRef(new Set<string>())
  const selection = useRef<string | null>(null)
  const surface = useRef<HTMLDivElement>(null)
  const toggle = () => { if (!session.finished) session.running = !session.running; refresh(n => n + 1) }

  useEffect(() => {
    let frame = 0, previous = 0, lastRefresh = 0, padStart = false, padSelect = false
    const clear = () => { keys.current.clear(); touch.current.clear(); pulses.current.clear(); session.running = false; previous = 0; refresh(n => n + 1) }
    const down = (event: KeyboardEvent) => {
      if (!active || !surface.current?.contains(document.activeElement) || /INPUT|SELECT|TEXTAREA/.test((event.target as HTMLElement).tagName)) return
      if (!controls.has(event.code)) return
      // Enter/Space retain their native meaning on real buttons.
      if ((event.target as HTMLElement).closest('button') && event.code === 'Space') return
      event.preventDefault(); keys.current.add(event.code)
      if (!event.repeat && session.running && ['Space', 'KeyE'].includes(event.code)) pulses.current.add(event.code)
      if (!event.repeat && event.code === 'KeyP' && !session.finished) { session.running = !session.running; refresh(n => n + 1) }
      if (!event.repeat && event.code === 'KeyC') setCamera(current => cameras[(cameras.indexOf(current) + 1) % cameras.length])
    }
    const up = (event: KeyboardEvent) => {
      keys.current.delete(event.code)
      if (event.code === 'KeyE') {
        const pad = [...(navigator.getGamepads?.() ?? [])].find(p => p?.connected && p.mapping === 'standard') ?? null
        deviceInput(new Set([...keys.current, ...touch.current]), pad, session.state, session.passAction, {}, false)
      }
    }
    const loop = (time: number) => {
      const elapsed = previous ? (time - previous) / 1000 : 0; previous = time
      const pad = [...(navigator.getGamepads?.() ?? [])].find(p => p?.connected && p.mapping === 'standard') ?? null
      const start = pad?.buttons[9]?.pressed ?? false
      deviceInput(new Set([...keys.current, ...touch.current]), pad, session.state, session.passAction, {}, false)
      if (active && !document.hidden) {
        if (start && !padStart && !session.finished) session.running = !session.running
        const switchPlayer = pad?.buttons[4]?.pressed ?? false
        if (switchPlayer && !padSelect) {
          const home = session.state.setup.players.filter(p => p.side === 'home')
          selection.current = home[(home.findIndex(p => p.id === session.state.controlledId) + 1) % home.length].id
        }
        padSelect = switchPlayer
        session.advance(elapsed, state => {
          const input = deviceInput(new Set([...keys.current, ...touch.current, ...pulses.current]), pad, state, session.passAction, selection.current ? { selectId: selection.current } : {})
          // A released/repressed Pass may need one recorded neutral tick first.
          // Keep a quick tap queued until its activation can actually be consumed.
          const deferredPass = pulses.current.has('KeyE') && session.passAction.target !== null && input.passTargetId === null
          pulses.current.clear()
          if (deferredPass) pulses.current.add('KeyE')
          selection.current = null
          return input
        })
      } else { previous = 0; keys.current.clear(); touch.current.clear() }
      padStart = start
      if (time - lastRefresh >= 100) {
        refresh(n => n + 1); setPadName(pad ? 'Standard gamepad connected' : 'No gamepad connected'); lastRefresh = time
      }
      frame = requestAnimationFrame(loop)
    }
    window.addEventListener('keydown', down); window.addEventListener('keyup', up)
    window.addEventListener('blur', clear); document.addEventListener('visibilitychange', clear)
    frame = requestAnimationFrame(loop)
    return () => { cancelAnimationFrame(frame); window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', clear); document.removeEventListener('visibilitychange', clear); keys.current.clear(); touch.current.clear(); pulses.current.clear(); selection.current = null; session.running = false }
  }, [session, active])

  const snapshot = leagueSnapshot(session.state)
  function replay() {
    try { session.replay(); setMessage('Verified replay. Live movement is disabled during playback.'); refresh(n => n + 1) }
    catch { setMessage('Replay verification failed. Reset training to start a new recording.') }
  }
  function download() {
    try {
      const url = URL.createObjectURL(new Blob([JSON.stringify(session.playback ?? session.record())], { type: 'application/json' }))
      const link = document.createElement('a'); link.href = url; link.download = 'standread-training-replay.json'; link.click(); URL.revokeObjectURL(url)
      setMessage('Replay downloaded with its seed, rules version and state checksums.')
    } catch { setMessage('Replay could not be exported. Reset training and try again.') }
  }
  function releaseTouch(code: string) {
    touch.current.delete(code)
    if (code === 'KeyE') {
      const pad = [...(navigator.getGamepads?.() ?? [])].find(p => p?.connected && p.mapping === 'standard') ?? null
      deviceInput(new Set([...keys.current, ...touch.current]), pad, session.state, session.passAction, {}, false)
    }
  }
  const button = (label: string, code: string) => <button key={label} type="button" aria-label={label} className="min-h-11 rounded-xl border border-border bg-input/50 px-4 text-sm focus-visible:outline-2 focus-visible:outline-primary" style={{ touchAction: 'none' }}
    onPointerDown={e => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); touch.current.add(code); if (session.running && ['Space', 'KeyE'].includes(code)) pulses.current.add(code) }}
    onPointerUp={() => releaseTouch(code)} onPointerCancel={() => releaseTouch(code)} onLostPointerCapture={() => releaseTouch(code)}
    onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); touch.current.add(code); if (session.running && ['Space', 'KeyE'].includes(code)) pulses.current.add(code) } }}
    onKeyUp={() => releaseTouch(code)} onBlur={() => releaseTouch(code)}>{label}</button>

  return <div ref={surface} tabIndex={0} aria-label="Training controls" className="flex min-w-0 flex-col gap-3 rounded-xl focus-visible:outline-2 focus-visible:outline-primary" onPointerDown={e => { if ((e.target as HTMLElement).tagName === 'CANVAS') surface.current?.focus() }}>
    <Glass className="space-y-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-xl font-semibold">{fullTeam?'22-player practice':'Enter the training stadium'}</h2><p className="mt-1 text-xs text-muted-foreground">{fullTeam?'Synthetic practice · 22 original players · no match tracking or verified footage.':'Synthetic training simulation · five original players · no match tracking or verified footage.'}</p></div><span className="rounded-full border border-primary/40 px-3 py-1 text-xs text-primary">{session.playback ? 'REPLAY' : 'TRAINING'}</span></div>
      <div className="flex flex-wrap gap-2">
        <NeonButton type="button" onClick={toggle} disabled={session.finished}>{session.running ? 'Pause training' : 'Start training'}</NeonButton>
        <NeonButton type="button" variant="outline" onClick={() => { keys.current.clear(); touch.current.clear(); pulses.current.clear(); selection.current = null; session.reset(); setMessage('Training reset. Start a new recording.'); refresh(n => n + 1) }}>Reset training</NeonButton>
        <NeonButton type="button" variant="outline" onClick={replay} disabled={!session.inputs.length || Boolean(session.playback)}>Replay recording</NeonButton>
        <NeonButton type="button" variant="outline" onClick={download} disabled={!session.inputs.length}>Download replay</NeonButton>
      </div>
      <div className="flex flex-wrap items-center gap-3"><div className="flex gap-2" aria-label="Renderer">{(['3d', '2d'] as const).map(mode => <NeonButton key={mode} type="button" variant={view === mode ? 'solid' : 'outline'} aria-pressed={view === mode} onClick={() => setView(mode)}>{mode === '3d' ? '3D stadium' : '2D tactical'}</NeonButton>)}</div><label className="text-xs">Camera <select aria-label="Camera" className="ml-2 rounded-lg border border-border bg-background px-3 py-2" value={camera} onChange={e => setCamera(e.target.value as PlayCamera)}>{cameras.map(c => <option key={c} value={c}>{c === 'player' ? 'Player follow' : c === 'tactical' ? 'Tactical overhead' : 'Broadcast'}</option>)}</select></label></div>
      <p className="text-xs text-muted-foreground">WASD / arrows: move · Shift: sprint · E: pass · Space: shoot · P: pause · C: camera. Click the pitch to focus keyboard controls. Gamepad: left stick, RT sprint, A pass, X shoot, LB switch player, Start pause.</p>
    </Glass>
    <div className="relative h-[420px] min-w-0 overflow-hidden rounded-2xl border border-border bg-[#101923] sm:h-[560px]" data-testid="training-renderer" data-controlled-id={session.state.controlledId} data-tick={snapshot.tick} data-state-hash={snapshot.authorityHash} data-player-x={session.state.bodies[session.state.controlledId].x} data-player-z={session.state.bodies[session.state.controlledId].z}>
      {view === '3d' ? <Stadium session={session} camera={camera} /> : <svg viewBox={PITCH_VIEW} className="h-full w-full bg-[#163e25]" role="img" aria-label="Shared simulation tactical pitch"><PitchMarkings />{snapshot.players.map(p => <circle key={p.id} cx={p.x} cy={p.z} r={p.id === session.state.controlledId ? 1.3 : 1} fill={p.side === 'home' ? '#6cff72' : '#5296ff'} stroke={p.id === session.state.controlledId ? 'white' : 'none'} />)}<circle cx={snapshot.ball.x} cy={snapshot.ball.z} r="0.5" fill="white" /></svg>}
      <div className="pointer-events-none absolute left-3 top-3 rounded-lg bg-black/75 px-3 py-2 text-xs text-white">{session.playback ? session.finished ? 'Replay complete' : 'Verified replay' : session.running ? 'Training live' : 'Training paused'} · {(session.state.playTicks / 60).toFixed(1)} s</div>
      <svg viewBox={PITCH_VIEW} className="pointer-events-none absolute bottom-3 right-3 h-28 w-20 rounded-lg border border-white/20 bg-black/80" role="img" aria-label="Tactical minimap"><PitchMarkings />{snapshot.players.map(p => <circle key={p.id} cx={p.x} cy={p.z} r="2" fill={p.side === 'home' ? '#6cff72' : '#5296ff'} />)}<circle cx={snapshot.ball.x} cy={snapshot.ball.z} r="1.2" fill="white" /></svg>
    </div>
    <Glass className="space-y-3 p-4"><div className="flex flex-wrap gap-2" aria-label="Select training player">{session.state.setup.players.filter(p => p.side === 'home').map(p => <NeonButton key={p.id} type="button" aria-pressed={session.state.controlledId === p.id} variant={session.state.controlledId === p.id ? 'solid' : 'outline'} disabled={Boolean(session.playback)} onClick={() => { selection.current = p.id }}>{fullTeam?`Player ${session.state.setup.players.filter(a=>a.side==='home').findIndex(a=>a.id===p.id)+1} · ${session.state.team!.roles[p.id]}`:p.id === 'captain' ? 'Captain' : p.id === 'wing' ? 'Winger' : 'Support'}</NeonButton>)}</div>
      <div className="flex flex-wrap gap-2" aria-label="Touch controls">{button('Move left', 'ArrowLeft')}{button('Move up', 'ArrowUp')}{button('Move down', 'ArrowDown')}{button('Move right', 'ArrowRight')}{button('Sprint', 'ShiftLeft')}{button('Pass', 'KeyE')}{button('Shoot', 'Space')}</div>
      <p className="text-xs text-muted-foreground" role="status">{message} {session.finished ? session.playback ? 'Playback finished. Reset to play again.' : 'Recording limit reached. Download the replay and reset to continue.' : ''}</p><p className="text-xs text-muted-foreground">{padName}. {fullTeam?'Both teams use synthetic positioning and passing. Full match laws and goalkeeper saves are outside this practice.':'Opponents are stationary training obstacles. Full match AI and tackling are not part of this training slice.'}</p>
      <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">Replay verification</summary><p className="mt-2 break-all">Rules: {session.state.rulesVersion} · tick {session.state.tick} · state {stateHash(session.state)}. Both views consume this same state. Recording limit: {fullTeam?'10 minutes':'one hour'}.</p></details>
    </Glass>
  </div>
}
