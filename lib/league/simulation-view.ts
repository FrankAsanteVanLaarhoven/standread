import { toStadiumWorld } from './simulation-space.ts'
import { stateHash, type SimulationState } from './simulation.ts'

/** Read-only projections. Renderers receive state; neither owns a clock or rules. */
export function leagueSnapshot(state: SimulationState) {
  return {
    tick: state.tick, authorityHash: stateHash(state), provenance: state.provenance,
    ball: { ...state.ball },
    players: state.setup.players.map(player => ({
      id: player.id, side: player.side, ...state.bodies[player.id],
    })),
  }
}

export function stadiumSnapshot(state: SimulationState) {
  const snapshot = leagueSnapshot(state)
  return {
    ...snapshot,
    ball: toStadiumWorld(snapshot.ball),
    players: snapshot.players.map(player => ({
      id: player.id, side: player.side,
      ...toStadiumWorld({ x: player.x, z: player.z }),
      yaw: player.yaw - Math.PI / 2,
    })),
  }
}
