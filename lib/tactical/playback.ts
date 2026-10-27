/**
 * Which stored frame pair to draw, and how far the blend has moved from the
 * first frame toward the next. A clock that steps backwards still lands inside
 * the cycle, so the player never reads a frame that was not stored.
 */
export function playbackSegment(
  elapsedMs: number,
  frameCount: number,
  segMs = 1400,
): { seg: number; f: number } | null {
  if (!Number.isFinite(frameCount) || frameCount < 2) return null
  if (!Number.isFinite(segMs) || segMs <= 0) return null
  const total = segMs * (frameCount - 1)
  const raw = Number.isFinite(elapsedMs) ? elapsedMs : 0
  const wrapped = ((raw % total) + total) % total
  const seg = Math.min(frameCount - 2, Math.max(0, Math.floor(wrapped / segMs)))
  const f = Math.min(1, Math.max(0, (wrapped - seg * segMs) / segMs))
  return { seg, f }
}
