import { advanceClock, M13_RULES, createClock, createSimulation, normalizeInput, recordReplay, replaySimulation, type SimulationInput, type SimulationReplay, type SimulationState } from './simulation.ts'
import { BALL } from './laws.ts'

export const TRAINING_SETUP = {
  players: [
    { id: 'captain', side: 'home' as const, body: { x: 0, z: 0, vx: 0, vz: 0, yaw: 0 } },
    { id: 'wing', side: 'home' as const, body: { x: 10, z: -9, vx: 0, vz: 0, yaw: 0 } },
    { id: 'support', side: 'home' as const, body: { x: -10, z: -6, vx: 0, vz: 0, yaw: 0 } },
    { id: 'defender', side: 'away' as const, body: { x: 5, z: -22, vx: 0, vz: 0, yaw: Math.PI } },
    { id: 'keeper', side: 'away' as const, body: { x: 0, z: -49, vx: 0, vz: 0, yaw: Math.PI } },
  ], controlledId: 'captain', holder: { id: 'captain', side: 'home' as const }, ball: { x: 0, y: BALL.radius, z: 0 },
}

/** A single controller shared by both views. No renderer is allowed to step rules. */
export class PlaySession {
  passAction = new PassAction()
  clock = createClock(createSimulation(TRAINING_SETUP, 334461, M13_RULES))
  inputs: SimulationInput[] = []
  playback: SimulationReplay | null = null
  finished = false
  running = false
  cues: Record<string, { tick: number; kind: string }> = {}
  get state(): SimulationState { return this.clock.state }
  advance(seconds: number, read: (state: Readonly<SimulationState>) => SimulationInput) {
    if (!this.running || this.finished) return
    const remaining = this.playback ? this.playback.inputs.length - this.state.tick : 216000 - this.inputs.length
    if (remaining <= 0) { this.finished = true; this.running = false; return }
    this.clock = advanceClock(this.clock, seconds, (_tick, state) => {
      const input = this.playback ? this.playback.inputs[state.tick] : normalizeInput(read(state))
      if (!this.playback) this.inputs.push(input)
      return input
    }, Math.min(remaining, 120))
    for (const event of this.clock.events) {
      if (event.playerId && ['pass', 'shoot'].includes(event.kind)) this.cues[event.playerId] = { tick: event.tick, kind: event.kind }
    }
    if (this.playback && this.state.tick === this.playback.inputs.length) { this.finished = true; this.running = false }
  }
  record() { return recordReplay(TRAINING_SETUP, 334461, this.inputs, M13_RULES) }
  replay() {
    const recording = this.record()
    replaySimulation(recording) // Verify before playback, never accept unchecked state.
    this.clock = createClock(createSimulation(TRAINING_SETUP, recording.seed, recording.rulesVersion))
    this.passAction = new PassAction()
    this.cues = {}; this.playback = recording; this.finished = false; this.running = true
  }
  reset() {
    this.passAction = new PassAction()
    this.clock = createClock(createSimulation(TRAINING_SETUP, 334461, M13_RULES))
    this.inputs = []; this.playback = null; this.cues = {}; this.finished = false; this.running = false
  }
}

/** Device-session state, never football state. Poll even while paused so releases
 * remain observable; a pending neutral tick rearms the recorded canonical input. */
export class PassAction {
  held = false
  target: string | null = null
  released = false
  observe(target: string | null) {
    if (target === null) {
      if (this.held) this.released = true
      this.held = false; this.target = null
    } else if (!this.held) {
      this.held = true; this.target = target
    }
  }
  consume(previous: Readonly<SimulationInput>): string | null {
    if (this.released && previous.passTargetId !== null) {
      this.released = false
      return null
    }
    this.released = false
    return this.target
  }
}

export type Pad = { mapping: string; axes: readonly number[]; buttons: readonly { pressed: boolean }[] }
export function deviceInput(keys: ReadonlySet<string>, pad: Pad | null, state: Readonly<SimulationState>, pass: PassAction, touch: Partial<SimulationInput> = {}, consume = true): SimulationInput {
  const standard = pad?.mapping === 'standard' ? pad : null
  const axis = (index: number) => {
    const value = standard?.axes[index] ?? 0
    return Number.isFinite(value) && Math.abs(value) > 0.15 ? value : 0
  }
  const pressed = (index: number) => standard?.buttons[index]?.pressed ?? false
  const teammates = state.setup.players.filter(p => p.side === 'home' && p.id !== state.controlledId)
  const nearest = [...teammates].sort((a, b) => {
    const current = state.bodies[state.controlledId]
    return Math.hypot(state.bodies[a.id].x - current.x, state.bodies[a.id].z - current.z) - Math.hypot(state.bodies[b.id].x - current.x, state.bodies[b.id].z - current.z)
  })[0]?.id ?? null
  const raw = normalizeInput({
    x: Number(keys.has('ArrowRight') || keys.has('KeyD')) - Number(keys.has('ArrowLeft') || keys.has('KeyA')) + axis(0),
    z: Number(keys.has('ArrowDown') || keys.has('KeyS')) - Number(keys.has('ArrowUp') || keys.has('KeyW')) + axis(1),
    sprint: keys.has('ShiftLeft') || keys.has('ShiftRight') || pressed(7),
    shoot: keys.has('Space') || pressed(2),
    passTargetId: keys.has('KeyE') || pressed(0) ? nearest : null,
    selectId: null,
    ...touch,
  })
  pass.observe(raw.passTargetId)
  return { ...raw, passTargetId: consume ? pass.consume(state.previousInput) : pass.target }
}
