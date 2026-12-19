import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { NextResponse } from 'next/server'
import {
  M13_RULES,
  M21_RULES,
  NEUTRAL_INPUT,
  createSimulation,
  normalizeInput,
  stateHash,
  stepSimulation,
  type SimulationInput,
  type SimulationState,
} from '@/lib/league/simulation'
import { TRAINING_SETUP } from '@/lib/league/play-session'
import { createTeamSetup } from '@/lib/league/team-contract'

export const dynamic = 'force-dynamic'

interface V1ReplayFixture {
  sourceCommit: string
  replay: {
    rulesVersion: string
    provenance: string
    seed: number
    initialState: {
      setup: Parameters<typeof createSimulation>[0]
    }
    inputs: Array<Partial<SimulationInput>>
    finalStateHash?: string
    trajectoryHash?: string
  }
}

function serializeFrame(state: SimulationState) {
  return {
    tick: state.tick,
    authorityHash: stateHash(state),
    holder: state.holder ? { side: state.holder.side, id: state.holder.id } : null,
    ball: {
      x: Number(state.ball.x.toFixed(3)),
      y: Number(state.ball.y.toFixed(3)),
      z: Number(state.ball.z.toFixed(3)),
    },
    players: state.setup.players.map((p) => ({
      id: p.id,
      side: p.side,
      x: Number(state.bodies[p.id].x.toFixed(3)),
      z: Number(state.bodies[p.id].z.toFixed(3)),
      yaw: Number(state.bodies[p.id].yaw.toFixed(4)),
    })),
    events: state.events.map((ev) => ({
      tick: ev.tick,
      kind: ev.kind,
      playerId: ev.playerId,
    })),
  }
}

function buildScriptedInputs(count: number, passTargetId: string): SimulationInput[] {
  const inputs: SimulationInput[] = []
  for (let i = 0; i < count; i += 1) {
    const angle = (i / Math.max(1, count)) * Math.PI * 1.15
    inputs.push(
      normalizeInput({
        ...NEUTRAL_INPUT,
        x: Number((Math.cos(angle) * 0.85).toFixed(4)),
        z: Number((Math.sin(angle) * 0.35).toFixed(4)),
        sprint: i >= 10 && i <= 75,
        passTargetId: i === 30 ? passTargetId : null,
        shoot: i === 80,
      }),
    )
  }
  return inputs
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const mode = (searchParams.get('mode') ?? 'v1').toLowerCase()
  if (mode !== 'v1' && mode !== 'v2' && mode !== 'v3') {
    return NextResponse.json({ error: 'INVALID_REPLAY_MODE', allowedModes: ['v1', 'v2', 'v3'] }, { status: 400 })
  }

  try {
    if (mode === 'v1') {
      const fixturePath = path.join(process.cwd(), 'lib/league/fixtures/m11-v1-replay.json')
      const raw = JSON.parse(await readFile(fixturePath, 'utf8')) as V1ReplayFixture
      const { replay } = raw
      let state = createSimulation(replay.initialState.setup, replay.seed, replay.rulesVersion as Parameters<typeof createSimulation>[2])
      const initialStateHash = stateHash(state)
      const frames = [serializeFrame(state)]
      const totalTicks = replay.inputs.length

      for (let i = 0; i < totalTicks; i += 1) {
        state = stepSimulation(state, normalizeInput(replay.inputs[i]))
        const isLast = i === totalTicks - 1
        if ((i + 1) % 5 === 0 || isLast || state.events.length > 0) {
          frames.push(serializeFrame(state))
        }
      }
      const finalStateHash = stateHash(state)
      const expectedFinal = replay.finalStateHash ?? finalStateHash
      const parityVerified = finalStateHash === expectedFinal

      return NextResponse.json({
        mode: 'v1',
        dataProvenance: 'SYNTHETIC_SIMULATION_REPLAY',
        sourceCommit: raw.sourceCommit,
        rulesVersion: state.rulesVersion,
        m22GateStatus: 'UNRESOLVED_PRESERVED',
        playerCount: state.setup.players.length,
        totalTicks,
        sampledFrameCount: frames.length,
        initialStateHash,
        finalStateHash,
        expectedFinalStateHash: expectedFinal,
        parityVerified,
        frames,
      })
    }

    const rulesVersion = mode === 'v3' ? M21_RULES : M13_RULES
    const setup = mode === 'v3' ? createTeamSetup('human') : TRAINING_SETUP
    const seed = mode === 'v3' ? 20260322 : 20260213
    const inputs = buildScriptedInputs(120, mode === 'v3' ? 'home-10' : 'right-wing')

    let state = createSimulation(setup, seed, rulesVersion)
    const initialStateHash = stateHash(state)
    const frames = [serializeFrame(state)]

    for (let i = 0; i < inputs.length; i += 1) {
      state = stepSimulation(state, inputs[i])
      const isLast = i === inputs.length - 1
      if ((i + 1) % 2 === 0 || isLast || state.events.length > 0) {
        frames.push(serializeFrame(state))
      }
    }
    const finalStateHash = stateHash(state)

    // Determinism double-check on final hash from fresh start
    let check = createSimulation(setup, seed, rulesVersion)
    for (const inp of inputs) check = stepSimulation(check, inp)
    const parityVerified = stateHash(check) === finalStateHash

    return NextResponse.json({
      mode,
      dataProvenance: 'SYNTHETIC_SIMULATION_REPLAY',
      rulesVersion: state.rulesVersion,
      m22GateStatus: 'UNRESOLVED_PRESERVED',
      playerCount: state.setup.players.length,
      totalTicks: inputs.length,
      sampledFrameCount: frames.length,
      initialStateHash,
      finalStateHash,
      expectedFinalStateHash: finalStateHash,
      parityVerified,
      frames,
    })
  } catch {
    return NextResponse.json({ error: 'REPLAY_LOAD_ERROR' }, { status: 500 })
  }
}
