/** International match pitch and a size-5 ball.
 *  Length 105 and width 68 are the international match size.
 *  Areas, the penalty mark, the centre circle and the corner arc follow Law 1.
 *  Goal width is the inside distance between the posts.
 */

export const PITCH = {
  length: 105,
  width: 68,
  lineWidth: 0.12,
  goalWidth: 7.32,
  goalHeight: 2.44,
  postRadius: 0.06,
  penaltyDepth: 16.5,
  penaltyWidth: 40.32,
  goalAreaDepth: 5.5,
  goalAreaWidth: 18.32,
  centerRadius: 9.15,
  penaltyMark: 11,
  cornerRadius: 1,
  spotRadius: 0.11,
  wallDistance: 9.15,
} as const

export const BALL = {
  radius: 0.11,
  mass: 0.43,
  pressureBar: 0.8,
  pressureMin: 0.6,
  pressureMax: 1.1,
} as const

export const HALF_LENGTH = PITCH.length / 2
export const HALF_WIDTH = PITCH.width / 2

/** The goal the kick attacks. The mouth faces the pitch, so the net sits on −z. */
export const GOAL_Z = -HALF_LENGTH

export const FREE_KICK_Z = GOAL_Z + PITCH.penaltyDepth + 1

export function penaltySpotZ(goalSign: 1 | -1): number {
  return goalSign * (HALF_LENGTH - PITCH.penaltyMark)
}

export type SetPiece = {
  id: string
  label: string
  x: number
  z: number
}

/** The first spot is the central free kick. Far post is measured from there. */
export const SET_PIECES: readonly SetPiece[] = [
  { id: 'central', label: 'Free kick', x: 0, z: FREE_KICK_Z },
  { id: 'left', label: 'Left', x: -9, z: FREE_KICK_Z - 1.5 },
  { id: 'right', label: 'Right', x: 9, z: FREE_KICK_Z - 1.5 },
  { id: 'penalty', label: 'Penalty', x: 0, z: penaltySpotZ(-1) },
  { id: 'corner-l', label: 'Corner L', x: -(HALF_WIDTH - 1), z: GOAL_Z + 1 },
  { id: 'corner-r', label: 'Corner R', x: HALF_WIDTH - 1, z: GOAL_Z + 1 },
]

export type Segment = {
  kind: 'post' | 'bar'
  radius: number
  a: { x: number; y: number; z: number }
  b: { x: number; y: number; z: number }
}

/** Post centres sit half a post outside the 7.32 m opening. The bar's underside is the goal height. */
export function goalFrame(goalZ = GOAL_Z): Segment[] {
  const x = PITCH.goalWidth / 2 + PITCH.postRadius
  const barY = PITCH.goalHeight + PITCH.postRadius
  return [
    {
      kind: 'post',
      radius: PITCH.postRadius,
      a: { x: -x, y: 0, z: goalZ },
      b: { x: -x, y: barY, z: goalZ },
    },
    {
      kind: 'post',
      radius: PITCH.postRadius,
      a: { x, y: 0, z: goalZ },
      b: { x, y: barY, z: goalZ },
    },
    {
      kind: 'bar',
      radius: PITCH.postRadius,
      a: { x: -x, y: barY, z: goalZ },
      b: { x, y: barY, z: goalZ },
    },
  ]
}
