/** What the player on the ball is doing. Walk and run come from speed. The rest are one touches. */
export type Move = 'idle' | 'walk' | 'run' | 'jump' | 'slide' | 'head' | 'tackle' | 'shoot' | 'volley'

export type LiveAct = { move: Move; age: number }

export type Pose = {
  y: number
  lean: number
  left: number
  right: number
  leftArm: number
  rightArm: number
  shinL: number
  shinR: number
}

const ONCE: Partial<Record<Move, number>> = {
  jump: 0.72,
  slide: 0.7,
  head: 0.55,
  tackle: 0.62,
  shoot: 0.48,
  volley: 0.52,
}

export function beginMove(current: LiveAct, move: Move): LiveAct {
  const once = ONCE[current.move]
  if (once != null && current.age < once) return current
  return { move, age: 0 }
}

export function stepMove(current: LiveAct, speed: number, sprint: boolean, dt: number): LiveAct {
  const step = Math.min(0.05, Math.max(0, dt))
  const once = ONCE[current.move]
  let live = current
  if (once != null) {
    const age = current.age + step
    if (age < once) return { move: current.move, age }
    live = { move: 'idle', age: 0 }
  }
  const moving = speed > 0.45
  const move: Move = moving ? (sprint ? 'run' : 'walk') : 'idle'
  return { move, age: live.age + step }
}

function cycle(age: number, freq: number, amp: number, lean: number, hop: number): Pose {
  const swing = Math.sin(age * freq) * amp
  return {
    y: Math.abs(Math.sin(age * freq)) * hop,
    lean,
    left: swing,
    right: -swing,
    leftArm: -swing * 0.85,
    rightArm: swing * 0.85,
    shinL: Math.max(0, -swing) * 1.15,
    shinR: Math.max(0, swing) * 1.15,
  }
}

/** Limb pose for the action. Angles are radians on a −z-front body. y is metres off the grass. */
export function poseOf(act: LiveAct, reduced = false): Pose {
  if (reduced && (act.move === 'walk' || act.move === 'run' || act.move === 'idle')) {
    return act.move === 'idle'
      ? { y: 0, lean: 0, left: 0, right: 0, leftArm: 0, rightArm: 0, shinL: 0, shinR: 0 }
      : { y: 0, lean: 0.2, left: 0.7, right: -0.4, leftArm: -0.45, rightArm: 0.5, shinL: 0.15, shinR: 0.45 }
  }
  if (act.move === 'run') return cycle(act.age, 12, 1.15, 0.34, 0.14)
  if (act.move === 'walk') return cycle(act.age, 7.5, 0.85, 0.14, 0.07)
  if (act.move === 'jump') {
    const p = Math.min(1, act.age / 0.72)
    return { y: Math.sin(Math.PI * p) * 1.35, lean: -0.35, left: -0.95, right: -0.95, leftArm: -2.5, rightArm: -2.5, shinL: 1.25, shinR: 1.25 }
  }
  if (act.move === 'slide') {
    const p = Math.min(1, act.age / 0.7)
    return { y: Math.sin(Math.PI * p) * 0.22, lean: 0.95, left: -0.4, right: 1.35, leftArm: 0.4, rightArm: -0.8, shinL: 0.2, shinR: 0.15 }
  }
  if (act.move === 'tackle') {
    const p = Math.min(1, act.age / 0.62)
    return { y: Math.sin(Math.PI * p) * 0.18, lean: 1.05, left: 1.2, right: -0.55, leftArm: -0.6, rightArm: 0.7, shinL: 0.1, shinR: 0.35 }
  }
  if (act.move === 'head') {
    const p = Math.min(1, act.age / 0.55)
    const snap = p < 0.45 ? -0.55 : 0.65
    return { y: Math.sin(Math.PI * p) * 0.85, lean: snap, left: -0.7, right: -0.7, leftArm: -2.4, rightArm: -2.4, shinL: 0.9, shinR: 0.9 }
  }
  if (act.move === 'shoot' || act.move === 'volley') {
    const span = act.move === 'volley' ? 0.52 : 0.48
    const p = Math.min(1, act.age / span)
    const kick = -1.35 + p * 2.7
    return {
      y: act.move === 'volley' ? Math.sin(Math.PI * p) * 0.55 : 0,
      lean: act.move === 'volley' ? -0.25 : 0.12,
      left: 0.25,
      right: kick,
      leftArm: -0.4,
      rightArm: 0.5,
      shinL: 0.2,
      shinR: Math.max(0, -kick) * 0.8,
    }
  }
  const sway = Math.sin(act.age * 1.7) * 0.16
  return { y: 0, lean: 0, left: sway, right: -sway * 0.35, leftArm: -sway * 0.4, rightArm: sway * 0.25, shinL: Math.max(0, -sway) * 0.4, shinR: 0.04 }
}

export function idlePose(time: number, salt: number): Pose {
  const sway = Math.sin(time * 1.5 + salt) * 0.2
  return { y: 0, lean: 0.02, left: sway, right: -sway * 0.45, leftArm: -sway * 0.35, rightArm: sway * 0.3, shinL: Math.max(0, -sway) * 0.5, shinR: 0.05 }
}
