export type PanelMode = "open" | "collapsed" | "hidden"

export type RealityLayout = {
  pitchShare: number
  pitchHeight: number
  pitchMode: PanelMode
  readingMode: PanelMode
  decisionWidth: number
  decisionMode: PanelMode
}

export const REALITY_LAYOUT_KEY = "standread.reality.layout.v1"

export const DEFAULT_REALITY_LAYOUT: RealityLayout = {
  pitchShare: 52,
  pitchHeight: 168,
  pitchMode: "open",
  readingMode: "open",
  decisionWidth: 340,
  decisionMode: "open",
}

const PITCH_SHARE = { min: 28, max: 72, fallback: 52 }
const PITCH_HEIGHT = { min: 112, max: 420, fallback: 168 }
const DECISION_WIDTH = { min: 240, max: 560, fallback: 340 }

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function numberIn(value: unknown, band: { min: number; max: number; fallback: number }) {
  const parsed = typeof value === "number" ? value : Number(value)
  if (!Number.isFinite(parsed)) return band.fallback
  return clamp(parsed, band.min, band.max)
}

function mode(value: unknown): PanelMode {
  if (value === "collapsed" || value === "hidden" || value === "open") return value
  return "open"
}

export function parseRealityLayout(raw: string | null): RealityLayout {
  if (!raw) return { ...DEFAULT_REALITY_LAYOUT }
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return { ...DEFAULT_REALITY_LAYOUT }
  }
  if (!value || typeof value !== "object") return { ...DEFAULT_REALITY_LAYOUT }
  const row = value as Record<string, unknown>
  let pitchMode = mode(row.pitchMode)
  let readingMode = mode(row.readingMode)
  if (pitchMode === "hidden" && readingMode === "hidden") readingMode = "open"
  return {
    pitchShare: numberIn(row.pitchShare, PITCH_SHARE),
    pitchHeight: numberIn(row.pitchHeight, PITCH_HEIGHT),
    pitchMode,
    readingMode,
    decisionWidth: numberIn(row.decisionWidth, DECISION_WIDTH),
    decisionMode: mode(row.decisionMode),
  }
}

export function resizePitchShare(share: number, delta: number) {
  return clamp(share + delta, PITCH_SHARE.min, PITCH_SHARE.max)
}

export function resizePitchHeight(height: number, delta: number) {
  return clamp(height + delta, PITCH_HEIGHT.min, PITCH_HEIGHT.max)
}

export function resizeDecisionWidth(width: number, delta: number) {
  return clamp(width + delta, DECISION_WIDTH.min, DECISION_WIDTH.max)
}

/** Wide-screen columns for the pitch and the reading. A 12px track is the drag bar. */
export function pitchReadingColumns(layout: RealityLayout) {
  const pitchOpen = layout.pitchMode === "open"
  const readingOpen = layout.readingMode === "open"
  const pitchTrack =
    layout.pitchMode === "hidden" ? null : layout.pitchMode === "collapsed" ? "44px" : readingOpen ? `${layout.pitchShare}fr` : "minmax(0,1fr)"
  const readingTrack =
    layout.readingMode === "hidden" ? null : layout.readingMode === "collapsed" ? "44px" : pitchOpen ? `${100 - layout.pitchShare}fr` : "minmax(0,1fr)"
  if (pitchTrack && readingTrack) return `${pitchTrack} 12px ${readingTrack}`
  return "minmax(0,1fr)"
}
