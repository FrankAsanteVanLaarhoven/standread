import * as THREE from 'three'
import { GOAL_Z, HALF_LENGTH, HALF_WIDTH } from './laws.ts'
import { cross, norm, type Vec3 } from './vec.ts'

export const STRIKE_LOOK = { x: 0, y: 1.15, z: GOAL_Z }

/** One frame for the kick. `fwd` points from the ball to the goal mouth. `right` is fwd × up. */
export function shotFrame(origin: Vec3): { fwd: Vec3; right: Vec3 } {
  const fwd = norm({ x: -origin.x, y: 0, z: GOAL_Z - origin.z })
  const right = cross(fwd, { x: 0, y: 1, z: 0 })
  return { fwd, right }
}

export function placeStrikeCamera(camera: THREE.PerspectiveCamera, origin: Vec3): { fwd: Vec3; right: Vec3 } {
  const frame = shotFrame(origin)
  camera.position.set(origin.x - frame.fwd.x * 6.4, origin.y + 1.5, origin.z - frame.fwd.z * 6.4)
  camera.up.set(0, 1, 0)
  camera.lookAt(STRIKE_LOOK.x, STRIKE_LOOK.y, STRIKE_LOOK.z)
  camera.updateMatrixWorld()
  return frame
}

const PITCH_LOOK = new THREE.Vector3(0, 0, -4)
const corner = new THREE.Vector3()

/**
 * Tactics camera. Sits on +z, looks toward the goal you attack (−z),
 * so forwards land at the top of the screen and world +x stays screen-right.
 * The frustum is fitted to the four pitch corners for whatever canvas aspect arrives.
 */
export function fitPitchCamera(camera: THREE.OrthographicCamera, aspect: number): void {
  camera.position.set(0, 78, 36)
  camera.up.set(0, 1, 0)
  camera.lookAt(PITCH_LOOK)
  camera.updateMatrixWorld()
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const x of [-HALF_WIDTH, HALF_WIDTH]) {
    for (const z of [-HALF_LENGTH, HALF_LENGTH]) {
      corner.set(x, 0, z).applyMatrix4(camera.matrixWorldInverse)
      minX = Math.min(minX, corner.x)
      maxX = Math.max(maxX, corner.x)
      minY = Math.min(minY, corner.y)
      maxY = Math.max(maxY, corner.y)
    }
  }
  const pad = 1.14
  let halfW = ((maxX - minX) / 2) * pad
  let halfH = ((maxY - minY) / 2) * pad
  const cx = (minX + maxX) / 2
  const cy = (minY + maxY) / 2
  const safeAspect = Math.max(aspect, 0.2)
  if (halfW / halfH < safeAspect) halfW = halfH * safeAspect
  else halfH = halfW / safeAspect
  camera.left = cx - halfW
  camera.right = cx + halfW
  camera.top = cy + halfH
  camera.bottom = cy - halfH
  camera.near = 0.1
  camera.far = 400
  camera.updateProjectionMatrix()
}

const rayNear = new THREE.Vector3()
const rayFar = new THREE.Vector3()

/** Inverse of the tactics camera. NDC +y is the top of the screen, which is −z on the pitch. */
export function ndcToPitch(camera: THREE.OrthographicCamera, ndcX: number, ndcY: number): { x: number; z: number } | null {
  rayNear.set(ndcX, ndcY, -1).unproject(camera)
  rayFar.set(ndcX, ndcY, 1).unproject(camera)
  rayFar.sub(rayNear)
  if (Math.abs(rayFar.y) < 1e-5) return null
  const t = -rayNear.y / rayFar.y
  return { x: rayNear.x + rayFar.x * t, z: rayNear.z + rayFar.z * t }
}

let boundPitch: THREE.OrthographicCamera | null = null

export function bindPitchCamera(camera: THREE.OrthographicCamera): void {
  boundPitch = camera
}

/** Ground hit for a perspective camera. NDC +y is the top of the screen. */
export function ndcToGround(camera: THREE.Camera, ndcX: number, ndcY: number): { x: number; z: number } | null {
  rayNear.set(ndcX, ndcY, -1).unproject(camera)
  rayFar.set(ndcX, ndcY, 1).unproject(camera)
  rayFar.sub(rayNear)
  if (Math.abs(rayFar.y) < 1e-5) return null
  const t = -rayNear.y / rayFar.y
  if (t < 0) return null
  return { x: rayNear.x + rayFar.x * t, z: rayNear.z + rayFar.z * t }
}

let boundGround: THREE.Camera | null = null

export function bindGroundCamera(camera: THREE.Camera): void {
  boundGround = camera
}

export function clientToGround(clientX: number, clientY: number, rect: DOMRect): { x: number; z: number } | null {
  if (!boundGround || rect.width < 1 || rect.height < 1) return null
  const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1
  const ndcY = -(((clientY - rect.top) / rect.height) * 2 - 1)
  return ndcToGround(boundGround, ndcX, ndcY)
}

export function clientToPitch(clientX: number, clientY: number, rect: DOMRect): { x: number; z: number } | null {
  if (!boundPitch || rect.width < 1 || rect.height < 1) return null
  const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1
  const ndcY = -(((clientY - rect.top) / rect.height) * 2 - 1)
  return ndcToPitch(boundPitch, ndcX, ndcY)
}

/**
 * One spherical frame for both orbit cameras.
 * Azimuth 0 sits on +z. Positive azimuth moves toward +x.
 * Polar is the angle down from +y and stays above the pitch.
 * Dribbling does not read this. Arrow up is always pitch −z.
 */
function orbitOffset(
  azimuth: number,
  polar: number,
  radius: number,
  polarMin: number,
  polarMax: number,
  radiusMin: number,
  radiusMax: number,
): { x: number; y: number; z: number } {
  const p = Math.min(polarMax, Math.max(polarMin, polar))
  const r = Math.min(radiusMax, Math.max(radiusMin, radius))
  const horiz = Math.sin(p) * r
  return { x: horiz * Math.sin(azimuth), y: Math.cos(p) * r, z: horiz * Math.cos(azimuth) }
}

/** Tactics orbit around the pitch, same side as the board camera when azimuth is 0. */
export function orbitPose(azimuth: number, polar: number, radius: number): { x: number; y: number; z: number } {
  const offset = orbitOffset(azimuth, polar, radius, 0.18, 1.25, 24, 120)
  return { x: offset.x, y: offset.y, z: offset.z - 4 }
}

/** High view of the whole pitch. Same orbit frame as the tactics camera, pulled back until both goals fit. */
export function widePitchPose(radius: number): { x: number; y: number; z: number } {
  const offset = orbitOffset(0, 0.86, radius, 0.18, 1.25, 24, 260)
  return { x: offset.x, y: offset.y, z: offset.z - 4 }
}

const framed = new THREE.Vector3()

/** Perspective camera that keeps both goals and the four corners on screen. */
export function frameWholePitch(camera: THREE.PerspectiveCamera, aspect: number): void {
  camera.fov = 38
  camera.aspect = Math.max(aspect, 0.2)
  camera.near = 0.1
  camera.far = 420
  camera.up.set(0, 1, 0)
  let radius = 64
  for (let i = 0; i < 48; i += 1) {
    const pose = widePitchPose(radius)
    camera.position.set(pose.x, pose.y, pose.z)
    camera.lookAt(0, 0, -4)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    let fit = true
    for (const x of [-HALF_WIDTH, HALF_WIDTH]) {
      for (const z of [-HALF_LENGTH, HALF_LENGTH]) {
        for (const y of [0, 2.6]) {
          framed.set(x, y, z).project(camera)
          if (Math.abs(framed.x) > 0.96 || Math.abs(framed.y) > 0.96) fit = false
        }
      }
    }
    if (fit) return
    radius += 4
  }
}

/** Free-kick look camera around the ball. Azimuth 0 is behind the kick, on +z from the ball. */
export function strikeLookPose(
  azimuth: number,
  polar: number,
  radius: number,
  origin: Vec3,
): { x: number; y: number; z: number } {
  const offset = orbitOffset(azimuth, polar, radius, 0.22, 1.2, 6, 36)
  return { x: origin.x + offset.x, y: origin.y + offset.y, z: origin.z + offset.z }
}

/** Flat camera basis. Right is forward × up, matching shotFrame. */
export function cameraBasis(camera: THREE.Camera): { fwd: THREE.Vector3; right: THREE.Vector3 } {
  const fwd = new THREE.Vector3()
  camera.getWorldDirection(fwd)
  fwd.y = 0
  fwd.normalize()
  const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0))
  return { fwd, right }
}
