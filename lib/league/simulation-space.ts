/** Single rotation boundary: league metres (+x right, −z attack) to tactical world. */
export function toStadiumWorld(point: { x: number; y?: number; z: number }): { x: number; y: number; z: number } {
  return { x: -point.z, y: point.y ?? 0, z: point.x }
}

export function fromStadiumWorld(point: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
  return { x: point.z, y: point.y, z: -point.x }
}
