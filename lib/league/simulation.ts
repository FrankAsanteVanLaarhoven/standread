import { footContact, initialInteraction, stepInteraction, type Interaction } from './football-interaction.ts'
import { z } from 'zod'
import { queueMove, stepSquad } from './drive.ts'
import { bodyForward } from './motor.ts'
import { BALL, HALF_LENGTH, HALF_WIDTH } from './laws.ts'
import { passFlight } from './pass.ts'
import { touchFlight } from './touch.ts'
import { takeBall } from './possession.ts'

/** Metres, seconds, radians; +x right, +y up, home attacks −z. No ambient RNG. */
export const SIMULATION_RULES = 'standread-football-m1.1-v1' as const
export const M13_RULES = 'standread-football-m1.3-v2' as const
export type RulesVersion = typeof SIMULATION_RULES | typeof M13_RULES
export const TICK_HZ = 60
export const TICK_SECONDS = 1 / TICK_HZ
/** Versioned tick-boundary precision: nanometres / nanoseconds / nanoradians. */
export const STATE_PRECISION = 1e9
function quantize<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).map(([key, item]) =>
    [key, typeof item === 'number' ? Math.round(item * STATE_PRECISION) / STATE_PRECISION : item],
  )) as T
}

const finite = z.number().finite()
const id = z.string().min(1).max(128)
const seedSchema = z.number().int().min(0).max(0xffffffff)
const bodySchema = z.object({
  x: finite.min(-HALF_WIDTH + 1.2).max(HALF_WIDTH - 1.2),
  z: finite.min(-HALF_LENGTH + 1.2).max(HALF_LENGTH - 1.2),
  vx: finite.min(-7.6).max(7.6), vz: finite.min(-7.6).max(7.6), yaw: finite.min(-Math.PI).max(Math.PI),
}).strict()
const holderSchema = z.object({ side: z.enum(['home', 'away']), id }).strict().nullable()
const setupSchema = z.object({
  players: z.array(z.object({ id, side: z.enum(['home', 'away']), body: bodySchema }).strict()).min(1).max(22),
  controlledId: id,
  holder: holderSchema,
  ball: z.object({
    x: finite.min(-HALF_WIDTH).max(HALF_WIDTH),
    // V1 has no free-flight integrator: only action-created flights may be airborne.
    y: finite.refine((height): boolean => height === BALL.radius, 'Initial ball must rest on the pitch; airborne setup is unsupported'),
    z: finite.min(-HALF_LENGTH).max(HALF_LENGTH),
  }).strict(),
}).strict().superRefine((setup, ctx) => {
  const ids = new Set(setup.players.map(player => player.id))
  if (ids.size !== setup.players.length) ctx.addIssue({ code: 'custom', message: 'Player IDs must be unique' })
  if (!setup.players.some(player => player.id === setup.controlledId && player.side === 'home')) {
    ctx.addIssue({ code: 'custom', message: 'Controlled player must belong to home' })
  }
  if (setup.holder && !setup.players.some(player => player.id === setup.holder?.id && player.side === setup.holder.side)) {
    ctx.addIssue({ code: 'custom', message: 'Holder must belong to the declared side' })
  }
})
export type SimulationSetup = z.infer<typeof setupSchema>

const inputSchema = z.object({
  x: finite.min(-1).max(1), z: finite.min(-1).max(1), sprint: z.boolean(),
  shoot: z.boolean(), passTargetId: id.nullable(), selectId: id.nullable(),
  pause: z.boolean(), reset: z.boolean(),
}).strict()
export type SimulationInput = z.infer<typeof inputSchema>
export const NEUTRAL_INPUT: Readonly<SimulationInput> = Object.freeze({
  x: 0, z: 0, sprint: false, shoot: false, passTargetId: null, selectId: null, pause: false, reset: false,
})

/** The device boundary clips axes, preserves analog magnitude and rejects NaN. */
export function normalizeInput(raw: Partial<SimulationInput>): SimulationInput {
  for (const axis of [raw.x, raw.z]) {
    if (axis !== undefined && !Number.isFinite(axis)) throw new Error('Input axes must be finite')
  }
  const input = inputSchema.parse({ ...NEUTRAL_INPUT, ...raw,
    x: Math.max(-1, Math.min(1, raw.x ?? 0)), z: Math.max(-1, Math.min(1, raw.z ?? 0)),
  })
  const length = Math.hypot(input.x, input.z)
  // Quantization can put a unit vector less than one quantum outside the circle.
  // Accept that band so applying the device/replay boundary twice is idempotent.
  return quantize(length > 1 + 1 / STATE_PRECISION ? { ...input, x: input.x / length, z: input.z / length } : input)
}

export type SimulationEvent = {
  tick: number; kind: 'pass' | 'shoot' | 'possession' | 'pause' | 'resume' | 'reset' | 'kick-start' | 'contact' | 'collision'
  playerId: string | null; targetId?: string
}
type Flight = {
  kind: 'pass' | 'shoot'; from: { x: number; y: number; z: number }
  to: { x: number; z: number }; forward: { x: number; z: number }
  ageTicks: number; targetId: string | null
}
export type SimulationState = {
  rulesVersion: RulesVersion
  interaction?: Interaction
  provenance: 'synthetic-simulation'
  seed: number
  setup: SimulationSetup
  tick: number
  playTicks: number
  paused: boolean
  controlledId: string
  bodies: Record<string, z.infer<typeof bodySchema>>
  holder: z.infer<typeof holderSchema>
  ball: SimulationSetup['ball']
  action: { move: import('./act.ts').Move; age: number }
  movedId: string | null
  possessionLock: number
  flight: Flight | null
  previousInput: SimulationInput
  events: SimulationEvent[]
}

/** Seed is required even though v1 has no stochastic rules; it binds replay identity. */
export function createSimulation(setup: SimulationSetup, seed: number, rulesVersion: RulesVersion = SIMULATION_RULES): SimulationState {
  const parsed = setupSchema.parse(setup)
  const holderBody = parsed.players.find(player => player.id === parsed.holder?.id)?.body
  return {
    rulesVersion, provenance: 'synthetic-simulation', seed: seedSchema.parse(seed),
    setup: parsed, tick: 0, playTicks: 0, paused: false, controlledId: parsed.controlledId,
    bodies: Object.fromEntries(parsed.players.map(player => [player.id, quantize(player.body)])),
    holder: parsed.holder ? { ...parsed.holder } : null,
    ball: quantize(holderBody ? { x: holderBody.x, y: BALL.radius, z: holderBody.z } : parsed.ball),
    action: { move: 'idle', age: 0 }, movedId: null, possessionLock: 0,
    ...(rulesVersion === M13_RULES ? { interaction: initialInteraction(parsed), ball: quantize(holderBody ? footContact(holderBody) : parsed.ball) } : {}),
    flight: null, previousInput: { ...NEUTRAL_INPUT }, events: [],
  }
}

/** Exactly one tick. No renderer delta, browser API, clock, storage or global body cache. */
export function stepSimulation(state: SimulationState, raw: SimulationInput): SimulationState {
  if (state.rulesVersion !== SIMULATION_RULES && state.rulesVersion !== M13_RULES) throw new Error('Unsupported simulation rules')
  const input = normalizeInput(raw)
  const tick = state.tick + 1
  const emit = (kind: SimulationEvent['kind'], playerId: string | null, targetId?: string): SimulationEvent =>
    ({ tick, kind, playerId, ...(targetId ? { targetId } : {}) })
  if (input.reset && !state.previousInput.reset) {
    return { ...createSimulation(state.setup, state.seed, state.rulesVersion), tick, previousInput: input, events: [emit('reset', null)] }
  }
  const paused = input.pause && !state.previousInput.pause ? !state.paused : state.paused
  const events: SimulationEvent[] = paused === state.paused ? [] : [emit(paused ? 'pause' : 'resume', null)]
  if (paused) return { ...state, tick, paused, previousInput: input, events }

  const controlledId = input.selectId && state.setup.players.some(player => player.id === input.selectId && player.side === 'home')
    ? input.selectId : state.controlledId
  const canTouch = state.holder?.id === controlledId && !state.flight
  const shooting = canTouch && input.shoot && !state.previousInput.shoot
  const realistic = state.rulesVersion === M13_RULES
  const action = !realistic && shooting ? queueMove(state.action, 'shoot') ?? state.action : state.action
  const stepped = stepSquad(
    state.setup.players.map(player => ({ id: player.id, x: state.bodies[player.id].x, z: state.bodies[player.id].z })),
    state.bodies, { x: input.x, z: input.z, sprint: input.sprint, id: controlledId },
    action, TICK_SECONDS, state.movedId, [], realistic,
  )
  for (const id of Object.keys(stepped.bodies)) stepped.bodies[id] = quantize(stepped.bodies[id])
  if (realistic) {
    if (!state.interaction) throw new Error('M1.3 interaction state missing')
    const next = stepInteraction({ previous: state.interaction, setup: state.setup, bodies: stepped.bodies,
      before: state.bodies, holder: state.holder, ball: state.ball, controlledId,
      input, previousInput: state.previousInput, tick, playTick: state.playTicks + 1 })
    return { ...state, ...next, tick, playTicks: state.playTicks + 1, paused,
      action: quantize(stepped.act), movedId: stepped.movedId, previousInput: input,
      events: [...events, ...next.events] }
  }
  let holder = state.holder
  let flight = state.flight ? { ...state.flight } : null
  let ball = { ...state.ball }
  let possessionLock = Math.max(0, state.possessionLock - TICK_SECONDS)
  let nextControlledId = controlledId
  const body = stepped.bodies[controlledId]
  const target = input.passTargetId && state.setup.players.find(player => player.id === input.passTargetId && player.side === 'home' && player.id !== controlledId)
  const passing = canTouch && !shooting && target && input.passTargetId !== state.previousInput.passTargetId
  if (shooting || passing) {
    flight = {
      kind: shooting ? 'shoot' : 'pass', from: { x: body.x, y: BALL.radius, z: body.z },
      forward: quantize(bodyForward(body.yaw)),
      to: passing ? { x: stepped.bodies[target.id].x, z: stepped.bodies[target.id].z } : { x: body.x, z: body.z },
      ageTicks: 0, targetId: passing ? target.id : null,
    }
    holder = null
    events.push(emit(flight.kind, controlledId, flight.targetId ?? undefined))
  }
  if (flight) {
    flight.ageTicks += 1
    const trace = flight.kind === 'shoot'
      ? touchFlight(flight.from, flight.forward, 'shoot')
      : passFlight(flight.from, flight.to, 0.8)
    const age = flight.ageTicks * TICK_SECONDS
    ball = quantize(trace.at(age))
    if (age >= trace.duration) {
      // The receiver only gains possession if still in reach, using the existing rule.
      flight = null
      possessionLock = 0
    }
  }
  if (!flight) {
    if (holder) {
      const carrier = stepped.bodies[holder.id]
      ball = { x: carrier.x, y: BALL.radius, z: carrier.z }
    }
    const sideBodies = (side: 'home' | 'away') => state.setup.players
      .filter(player => player.side === side).map(player => ({ id: player.id, ...stepped.bodies[player.id] }))
    const claim = takeBall(ball, holder, sideBodies('home'), sideBodies('away'), possessionLock)
    holder = claim.holder
    possessionLock = claim.lock
    if (claim.changed) {
      events.push(emit('possession', holder?.id ?? null))
      if (holder) {
        const carrier = stepped.bodies[holder.id]
        ball = { x: carrier.x, y: BALL.radius, z: carrier.z }
        if (holder.side === 'home') nextControlledId = holder.id
      }
    }
  }
  return {
    ...state, tick, playTicks: state.playTicks + 1, paused, controlledId: nextControlledId,
    bodies: stepped.bodies, action: quantize(stepped.act), movedId: stepped.movedId,
    holder, ball, flight, possessionLock: quantize({ value: possessionLock }).value, previousInput: input, events,
  }
}

/** Canonical JSON fingerprint, not a cryptographic signature or authenticity proof. */
export function stateHash(value: unknown): string {
  function canonical(item: unknown): string {
    if (item === null || typeof item === 'string' || typeof item === 'boolean') return JSON.stringify(item)
    if (typeof item === 'number' && Number.isFinite(item)) return JSON.stringify(item)
    if (Array.isArray(item)) return `[${item.map(canonical).join(',')}]`
    if (typeof item === 'object' && item) {
      return `{${Object.keys(item).sort().map(key => `${JSON.stringify(key)}:${canonical((item as Record<string, unknown>)[key])}`).join(',')}}`
    }
    throw new Error('State must contain finite JSON data')
  }
  let hash = 0x811c9dc5
  const text = canonical(value)
  for (let i = 0; i < text.length; i += 1) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0
  return hash.toString(16).padStart(8, '0')
}

export type SimulationClock = { state: SimulationState; pendingSeconds: number; events: SimulationEvent[] }
export function createClock(state: SimulationState): SimulationClock { return { state, pendingSeconds: 0, events: [] } }

/** Retains catch-up debt; maxSteps bounds work without discarding simulation time. */
export function advanceClock(
  clock: SimulationClock, elapsedSeconds: number,
  inputForTick: (tick: number, state: Readonly<SimulationState>) => SimulationInput, maxSteps = 600,
): SimulationClock {
  if (!Number.isFinite(elapsedSeconds) || elapsedSeconds < 0) throw new Error('Elapsed seconds must be finite and nonnegative')
  if (!Number.isSafeInteger(maxSteps) || maxSteps < 1) throw new Error('Step budget must be a positive integer')
  let pendingSeconds = clock.pendingSeconds + elapsedSeconds
  let state = clock.state
  let steps = 0
  const events: SimulationEvent[] = []
  while (pendingSeconds + 1e-10 >= TICK_SECONDS && steps < maxSteps) {
    state = stepSimulation(state, inputForTick(state.tick, state))
    events.push(...state.events)
    pendingSeconds = Math.max(0, pendingSeconds - TICK_SECONDS)
    steps += 1
  }
  return { state, pendingSeconds, events }
}

const replaySchema = z.object({
  rulesVersion: z.enum([SIMULATION_RULES, M13_RULES]), provenance: z.literal('synthetic-simulation'),
  seed: seedSchema, initialState: z.object({ setup: setupSchema }).passthrough(),
  initialStateHash: z.string().regex(/^[0-9a-f]{8}$/),
  inputs: z.array(inputSchema).max(216000), finalStateHash: z.string().regex(/^[0-9a-f]{8}$/),
  trajectoryHash: z.string().regex(/^[0-9a-f]{8}$/),
}).strict()
export type SimulationReplay = Omit<z.infer<typeof replaySchema>, 'initialState'> & { initialState: SimulationState }

/** Store the complete tick-zero state; verify it against the versioned initializer. */
export function recordReplay(setup: SimulationSetup, seed: number, rawInputs: readonly SimulationInput[], rulesVersion: RulesVersion = SIMULATION_RULES): SimulationReplay {
  if (rawInputs.length > 216000) throw new Error('Replay exceeds one hour')
  let state = createSimulation(setup, seed, rulesVersion)
  const initialState = state
  const initialStateHash = stateHash(state)
  let trajectoryHash = initialStateHash
  const inputs = rawInputs.map(input => normalizeInput(input))
  for (const input of inputs) {
    state = stepSimulation(state, input)
    trajectoryHash = stateHash([trajectoryHash, stateHash(state)])
  }
  return { rulesVersion, provenance: 'synthetic-simulation', seed,
    initialState, initialStateHash, inputs, finalStateHash: stateHash(state), trajectoryHash }
}

export function replaySimulation(raw: unknown): { state: SimulationState; events: SimulationEvent[] } {
  const replay = replaySchema.parse(raw)
  let state = createSimulation(replay.initialState.setup, replay.seed, replay.rulesVersion)
  if (stateHash(state) !== replay.initialStateHash || stateHash(replay.initialState) !== replay.initialStateHash) {
    throw new Error('Replay initial state mismatch')
  }
  const events: SimulationEvent[] = []
  let trajectoryHash = replay.initialStateHash
  for (const input of replay.inputs) {
    state = stepSimulation(state, input)
    events.push(...state.events)
    trajectoryHash = stateHash([trajectoryHash, stateHash(state)])
  }
  if (stateHash(state) !== replay.finalStateHash) throw new Error('Replay final state mismatch')
  if (trajectoryHash !== replay.trajectoryHash) throw new Error('Replay trajectory mismatch')
  return { state, events }
}
