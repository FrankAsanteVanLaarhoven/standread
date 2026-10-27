/**
 * Evidence Time Machine — computed temporal reconstruction.
 *
 * Given the append-only assertion log for a single contested event (the
 * existing `EvidenceAssertion[]` contract), this reconstructs "what we believed
 * as of instant T" PURELY by replaying the log up to T. Nothing is pre-baked:
 * supersession, contest, and confidence are computed relative to the scrub
 * position, which is what makes the reconstruction honest — scrubbing backwards
 * genuinely un-knows a later correction rather than replaying a canned frame.
 *
 * Pure and dependency-light (no React, no server) so it is unit-testable and
 * runs identically on the client while scrubbing. Imported with `.ts`
 * specifiers so `node --test` runs it without a bundler.
 */
import type { AssertionStatus, ConfidenceState, EvidenceAssertion } from "@/lib/contracts"

/* ------------------------------------------------------------------ */
/* Match-clock parsing                                                 */
/* ------------------------------------------------------------------ */

/**
 * Parse a match-clock display ("MM:SS.mmm", "HH:MM:SS", "67:14.220") into a
 * comparable millisecond offset. Robust to missing sub-second precision;
 * returns 0 for an empty/garbled clock so it sorts first rather than throwing.
 */
export function clockToMs(at: string): number {
  if (!at) return 0
  const [hms, millisRaw] = at.split(".")
  const parts = hms.split(":").map((p) => Number.parseInt(p, 10))
  if (parts.some((n) => Number.isNaN(n))) return 0
  let seconds = 0
  for (const p of parts) seconds = seconds * 60 + p
  const millis = millisRaw ? Number.parseInt(millisRaw.padEnd(3, "0").slice(0, 3), 10) : 0
  return seconds * 1000 + (Number.isNaN(millis) ? 0 : millis)
}

/* ------------------------------------------------------------------ */
/* Status → presentation                                               */
/* ------------------------------------------------------------------ */

/** Confidence implied by an assertion's status (the belief's strength). */
const STATUS_CONFIDENCE: Record<AssertionStatus, ConfidenceState> = {
  pending: "UNVERIFIABLE",
  asserted: "UNVERIFIABLE",
  corroborated: "PARTIALLY_CORROBORATED",
  conflict: "CONTESTED",
  confirmed: "OFFICIALLY_CONFIRMED",
  superseded: "UNVERIFIABLE",
}

/** A short, status-derived headline (prose is NOT read from the server). */
const STATUS_HEADLINE: Record<AssertionStatus, string> = {
  pending: "Awaiting evidence",
  asserted: "Single-source claim",
  corroborated: "Corroborated",
  conflict: "Contested",
  confirmed: "Officially confirmed",
  superseded: "Superseded",
}

export function statusConfidence(status: AssertionStatus): ConfidenceState {
  return STATUS_CONFIDENCE[status]
}

export function statusHeadline(status: AssertionStatus): string {
  return STATUS_HEADLINE[status]
}

/* ------------------------------------------------------------------ */
/* Reconstruction                                                      */
/* ------------------------------------------------------------------ */

export interface ReconstructedFrame {
  /** The scrub instant this frame represents (ms into the log). */
  atMs: number
  /** The assertion that IS the current belief as of `atMs` (null before any). */
  currentId: string | null
  /** Match-clock display of the current belief. */
  at: string
  headline: string
  /** The believed statement as of `atMs`. */
  detail: string
  confidence: ConfidenceState
  status: AssertionStatus
  /** Independent lineages backing the current belief as of `atMs`. */
  lineages: number
  /** Assertions superseded AS OF this instant (computed, not flagged). */
  supersededIds: string[]
  /** Whether a live conflict stands as of `atMs`. */
  contested: boolean
}

/**
 * Reconstruct the belief as of `atMs`, replaying only assertions at or before
 * it. Supersession is evaluated relative to `atMs`: an assertion counts as
 * superseded only if its superseding assertion has ALSO occurred by `atMs`.
 */
export function reconstructAsOf(assertions: EvidenceAssertion[], atMs: number): ReconstructedFrame {
  const withMs = assertions
    .map((a) => ({ a, ms: clockToMs(a.at) }))
    .sort((x, y) => x.ms - y.ms)

  const visible = withMs.filter((x) => x.ms <= atMs)

  if (visible.length === 0) {
    return {
      atMs,
      currentId: null,
      at: "—",
      headline: "Before first report",
      detail: "No assertion has been made yet at this instant.",
      confidence: "UNVERIFIABLE",
      status: "pending",
      lineages: 0,
      supersededIds: [],
      contested: false,
    }
  }

  // An assertion is superseded-as-of-T when a visible later assertion declares
  // `supersedes === its id`. Computed from the log, never read from a flag.
  const superseded = new Set<string>()
  for (const { a } of visible) {
    if (a.supersedes) superseded.add(a.supersedes)
  }

  // Current belief = latest visible assertion that has NOT been superseded.
  const standing = visible.filter((x) => !superseded.has(x.a.id))
  const pool = standing.length ? standing : visible
  const current = pool[pool.length - 1].a

  return {
    atMs,
    currentId: current.id,
    at: current.at,
    headline: STATUS_HEADLINE[current.status],
    detail: current.statement,
    confidence: STATUS_CONFIDENCE[current.status],
    status: current.status,
    lineages: current.provenance.independentLineages,
    supersededIds: [...superseded],
    contested: current.status === "conflict",
  }
}

/* ------------------------------------------------------------------ */
/* Timeline helpers (for the scrubber UI)                              */
/* ------------------------------------------------------------------ */

export interface TimelineMarker {
  id: string
  at: string
  atMs: number
  status: AssertionStatus
}

/** One marker per assertion instant, sorted — the scrubber's snap points. */
export function timelineMarkers(assertions: EvidenceAssertion[]): TimelineMarker[] {
  return assertions
    .map((a) => ({ id: a.id, at: a.at, atMs: clockToMs(a.at), status: a.status }))
    .sort((x, y) => x.atMs - y.atMs)
}

/** The [start, end] millisecond bounds of the log (equal if a single point). */
export function logExtent(assertions: EvidenceAssertion[]): { startMs: number; endMs: number } {
  if (assertions.length === 0) return { startMs: 0, endMs: 0 }
  const ms = assertions.map((a) => clockToMs(a.at))
  return { startMs: Math.min(...ms), endMs: Math.max(...ms) }
}

/** Whether the log has reached an officially-confirmed, settled state. */
export function isSettled(assertions: EvidenceAssertion[]): boolean {
  if (assertions.length === 0) return false
  const end = logExtent(assertions).endMs
  return reconstructAsOf(assertions, end).status === "confirmed"
}
