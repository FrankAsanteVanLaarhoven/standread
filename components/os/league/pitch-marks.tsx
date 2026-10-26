"use client"

import { HALF_LENGTH, HALF_WIDTH, PITCH } from "@/lib/league/laws"

/** Metres. Attack is −z, which is the top of this picture. */
export const PITCH_VIEW = `${-HALF_WIDTH - 3} ${-HALF_LENGTH - 4} ${PITCH.width + 6} ${PITCH.length + 8}`

export function PitchMarkings() {
  const box = PITCH.penaltyWidth / 2
  const six = PITCH.goalAreaWidth / 2
  const goal = PITCH.goalWidth / 2
  const nearBox = HALF_LENGTH - PITCH.penaltyDepth
  const nearSix = HALF_LENGTH - PITCH.goalAreaDepth
  return (
    <g fill="none" stroke="currentColor" strokeWidth="0.18" className="text-primary/45">
      <rect x={-HALF_WIDTH} y={-HALF_LENGTH} width={PITCH.width} height={PITCH.length} />
      <line x1={-HALF_WIDTH} y1="0" x2={HALF_WIDTH} y2="0" />
      <circle cx="0" cy="0" r={PITCH.centerRadius} />
      <rect x={-box} y={-HALF_LENGTH} width={box * 2} height={PITCH.penaltyDepth} />
      <rect x={-box} y={nearBox} width={box * 2} height={PITCH.penaltyDepth} />
      <rect x={-six} y={-HALF_LENGTH} width={six * 2} height={PITCH.goalAreaDepth} />
      <rect x={-six} y={nearSix} width={six * 2} height={PITCH.goalAreaDepth} />
      <line x1={-goal} y1={-HALF_LENGTH} x2={goal} y2={-HALF_LENGTH} strokeWidth="0.45" />
      <line x1={-goal} y1={HALF_LENGTH} x2={goal} y2={HALF_LENGTH} strokeWidth="0.45" />
    </g>
  )
}
