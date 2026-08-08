/**
 * Export / report policy.
 * -----------------------
 * Synthetic estimates attached to REAL entities (a modelled valuation on a real
 * club, a modelled wage on a real player) are safe to *show* in-app because the
 * UI badges them — but they must never silently escape into an export, report,
 * CSV, or API payload where the badge is lost. These pure guards let any export
 * path refuse such values automatically.
 *
 * Dependency-free (only `import type`) so it is unit/mutation-testable with
 * `node --experimental-strip-types --test`.
 */
import type { FieldLineage, LineageMap, MoneyEstimate } from "@/lib/contracts"

/** A value may leave the app only if it is real, permitted, and not redacted. */
export function isFieldExportable(l: FieldLineage): boolean {
  return l.dataState === "REAL_DATA" && l.commercialUse === "PERMITTED" && !l.redacted
}

/** Why a field is blocked from export (empty ⇒ exportable). */
export function exportBlockReasons(l: FieldLineage): string[] {
  const r: string[] = []
  if (l.dataState !== "REAL_DATA") r.push(`data state is ${l.dataState}, not REAL_DATA`)
  if (l.commercialUse !== "PERMITTED") r.push("commercial use is PROHIBITED")
  if (l.redacted) r.push("field is redacted")
  return r
}

const REDACTED_DISPLAY = "[REDACTED — synthetic demonstration, not for commercial use]"

/** A sanitized copy safe to serialize: blocked values have their display wiped. */
export function redactFieldForExport(l: FieldLineage): FieldLineage {
  if (isFieldExportable(l)) return l
  return { ...l, valueDisplay: REDACTED_DISPLAY, redacted: true }
}

/** Keep only exportable fields from a dossier's lineage map. */
export function filterExportableLineage(map: LineageMap): LineageMap {
  const out: LineageMap = {}
  for (const [k, l] of Object.entries(map)) {
    if (isFieldExportable(l)) out[k] = l
  }
  return out
}

/**
 * Hard guard for an export pipeline: throws if any synthetic / prohibited /
 * redacted field is about to be serialized. Call this right before writing a
 * report so a demonstration valuation can never be presented as real.
 */
export function assertNoSyntheticInExport(fields: FieldLineage[]): void {
  const leaked = fields.filter((l) => !isFieldExportable(l))
  if (leaked.length) {
    throw new Error(
      `Export blocked: ${leaked.length} non-exportable field(s) — ` +
        leaked.map((l) => `${l.fieldId} (${exportBlockReasons(l).join("; ")})`).join(", "),
    )
  }
}

/** A money estimate is exportable only when it is real data. */
export function isMoneyExportable(m: MoneyEstimate): boolean {
  return m.dataState === "REAL_DATA"
}

/** Strip a non-real money estimate down to a labelled, non-numeric placeholder. */
export function sanitizeMoneyForExport(m: MoneyEstimate): MoneyEstimate {
  if (isMoneyExportable(m)) return m
  return { ...m, amount: 0, display: REDACTED_DISPLAY }
}
