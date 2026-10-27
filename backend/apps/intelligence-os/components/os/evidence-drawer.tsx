"use client"

import { AnimatePresence, motion } from "framer-motion"
import { FileSearch, Info, Layers, ShieldQuestion, X } from "lucide-react"
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react"
import type { FieldLineage, LineageMap } from "@/lib/contracts"
import { DATA_STATE_META, OBSERVABILITY_META } from "@/lib/contracts"
import { computeCoverage, facetOf } from "@/lib/contracts/coverage"
import { useSound } from "./sound-engine"
import { ConfidencePill, DataStateBadge, Label, LineageChip, Mono } from "./ui"

/* ------------------------------------------------------------------ */
/* Lineage context — makes any <Fact> in a subtree inspectable         */
/* ------------------------------------------------------------------ */

type LineageContextValue = {
  /** Look up a field's lineage by id. */
  get: (fieldId: string) => FieldLineage | undefined
  /** Open the "Why do we believe this?" drawer for a field. */
  inspect: (fieldId: string) => void
}

const LineageContext = createContext<LineageContextValue | null>(null)

/**
 * Wraps a dossier so every `<Fact fieldId="…">` inside can be clicked to
 * reveal its source lineage. The drawer is rendered here, once, so a click
 * on any fact anywhere in the tree opens the same inspector.
 */
export function LineageProvider({ lineage, children }: { lineage: LineageMap; children: ReactNode }) {
  const [activeId, setActiveId] = useState<string | null>(null)
  const { play } = useSound()

  const get = useCallback((fieldId: string) => lineage[fieldId], [lineage])
  const inspect = useCallback(
    (fieldId: string) => {
      if (!lineage[fieldId]) return
      play("open")
      setActiveId(fieldId)
    },
    [lineage, play],
  )

  const value = useMemo<LineageContextValue>(() => ({ get, inspect }), [get, inspect])
  const active = activeId ? lineage[activeId] : undefined

  return (
    <LineageContext.Provider value={value}>
      {children}
      <AnimatePresence>
        {active && <EvidenceDrawer lineage={active} onClose={() => setActiveId(null)} />}
      </AnimatePresence>
    </LineageContext.Provider>
  )
}

function useLineage() {
  return useContext(LineageContext)
}

/* ------------------------------------------------------------------ */
/* Fact — an inspectable value                                         */
/* ------------------------------------------------------------------ */

/**
 * Wrap ANY value (a number, a relationship, a contract clause, an injury
 * status, a sponsorship) so it becomes clickable and shows its evidence.
 * If no lineage exists for the given fieldId, it renders the children plainly
 * so the UI never breaks — the fact is simply not (yet) defensible.
 */
export function Fact({
  fieldId,
  children,
  className,
  inline,
}: {
  fieldId: string
  children: ReactNode
  className?: string
  /** Inline facts get an underline affordance; block facts get a hover ring. */
  inline?: boolean
}) {
  const ctx = useLineage()
  const { play } = useSound()
  const lineage = ctx?.get(fieldId)

  if (!ctx || !lineage) return <span className={className}>{children}</span>

  const base = inline
    ? "cursor-help underline decoration-dotted decoration-primary/50 underline-offset-4 transition-colors hover:decoration-primary hover:text-primary"
    : "group/fact relative cursor-help rounded-md px-1 -mx-1 transition-colors hover:bg-primary/10"

  return (
    <button
      type="button"
      onMouseEnter={() => play("hover")}
      onClick={(e) => {
        e.stopPropagation()
        ctx.inspect(fieldId)
      }}
      className={`${base} ${className ?? ""}`}
      title="Why do we believe this?"
    >
      {children}
      {!inline && (
        <Info className="ml-1 inline-block h-3 w-3 align-middle text-muted-foreground opacity-0 transition-opacity group-hover/fact:opacity-100" />
      )}
    </button>
  )
}

/* ------------------------------------------------------------------ */
/* Evidence Coverage — dossier-wide "how defensible is each facet?"    */
/* ------------------------------------------------------------------ */

const FACET_LABEL: Record<string, string> = {
  identity: "Identity",
  valuation: "Valuation",
  ownership: "Ownership",
  positioning: "Positioning",
  performance: "Performance",
  contract: "Contract",
  commercial: "Commercial",
  immigration: "Eligibility",
  representation: "Representation",
  rights: "Rights",
  // Match-object facets (Reality Engine)
  score: "Scoreline",
  pulse: "Match Pulse",
  stats: "In-Play Stats",
  winprob: "Win Probability",
}

function facetLabel(facet: string): string {
  return FACET_LABEL[facet] ?? facet.charAt(0).toUpperCase() + facet.slice(1)
}

/**
 * A dossier-wide audit table: for every facet it shows coverage (weakest
 * confidence), origin (weakest observability), source families, independent /
 * verifiable lineage counts, freshness, and caveats. Each row opens the
 * evidence drawer for a representative field so the audit is explorable.
 */
export function EvidenceCoverage({ lineage }: { lineage: LineageMap }) {
  const ctx = useLineage()
  const { play } = useSound()
  const rows = useMemo(() => computeCoverage(lineage), [lineage])
  // A representative fieldId per facet, so a row click opens a real drawer.
  const repField = useMemo(() => {
    const map: Record<string, string> = {}
    for (const l of Object.values(lineage)) {
      const f = facetOf(l.fieldId)
      if (!(f in map)) map[f] = l.fieldId
    }
    return map
  }, [lineage])

  if (!rows.length) return null

  return (
    <section className="rounded-xl border border-border/60 bg-input/10 p-4">
      <div className="mb-3 flex items-center gap-1.5">
        <ShieldQuestion className="h-3.5 w-3.5 text-primary" />
        <Label>Evidence Coverage</Label>
        <span className="ml-auto text-[10px] text-muted-foreground">
          {rows.length} facet{rows.length > 1 ? "s" : ""} · click to inspect
        </span>
      </div>
      <div className="flex flex-col gap-1.5">
        {rows.map((r) => {
          const fid = repField[r.facet]
          const openable = Boolean(fid && ctx?.get(fid))
          return (
            <button
              key={r.facet}
              type="button"
              disabled={!openable}
              onMouseEnter={() => openable && play("hover")}
              onClick={() => openable && ctx?.inspect(fid)}
              className={`flex flex-col gap-1.5 rounded-lg border border-border/50 bg-input/20 p-2.5 text-left transition-colors ${
                openable ? "cursor-pointer hover:border-primary/50 hover:bg-input/40" : "cursor-default opacity-90"
              }`}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold">{facetLabel(r.facet)}</span>
                <ConfidencePill state={r.coverageState} />
                <span
                  className={`rounded px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wide ${
                    OBS_PILL[OBSERVABILITY_META[r.observability].tone]
                  }`}
                >
                  {OBSERVABILITY_META[r.observability].label}
                </span>
                <span className="ml-auto flex items-center gap-2">
                  <LineageChip count={r.independentLineages} />
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-muted-foreground">
                <span>
                  <Mono>{r.verifiableFields}</Mono>/{r.fields} verifiable field{r.fields > 1 ? "s" : ""}
                </span>
                <span>{r.families.map((f) => FAMILY_LABEL[f]).join(" · ")}</span>
                {r.lastUpdated && <span>updated {r.lastUpdated.slice(0, 10)}</span>}
              </div>
              {r.caveats.length > 0 && (
                <p className="line-clamp-1 text-[10px] leading-relaxed text-amber-500/80">{r.caveats[0]}</p>
              )}
            </button>
          )
        })}
      </div>
      <p className="mt-3 text-[10px] leading-relaxed text-muted-foreground">
        Coverage shows the weakest confidence and origin across each facet&apos;s fields — a facet is only as defensible
        as its least-supported value.
      </p>
    </section>
  )
}

/* ------------------------------------------------------------------ */
/* Evidence drawer — "Why do we believe this?"                         */
/* ------------------------------------------------------------------ */

const FAMILY_LABEL: Record<FieldLineage["family"], string> = {
  DOCUMENTS: "Documents",
  PUBLIC_RECORDS: "Public records",
  LICENSED_DATA: "Licensed data",
  SOURCE_SUBMISSIONS: "Source submissions",
  MATCH_EVIDENCE: "Match evidence",
  SOCIAL_PUBLIC_SOURCE: "Public social source",
  ENTITY_RELATIONSHIPS: "Entity relationships",
  EDITORIAL_OBSERVATIONS: "Editorial / model",
}

const OBS_PILL: Record<"real" | "demo" | "off", string> = {
  real: "bg-primary/15 text-primary",
  demo: "bg-secondary/60 text-secondary-foreground",
  off: "bg-muted text-muted-foreground",
}

function EvidenceDrawer({ lineage, onClose }: { lineage: FieldLineage; onClose: () => void }) {
  const { play } = useSound()
  const obs = OBSERVABILITY_META[lineage.observability] ?? OBSERVABILITY_META.UNAVAILABLE
  const tone = DATA_STATE_META[lineage.dataState]?.tone ?? "off"

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="absolute inset-0 z-[60] flex items-stretch justify-end bg-background/60 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <motion.aside
        initial={{ x: "100%" }}
        animate={{ x: 0 }}
        exit={{ x: "100%" }}
        transition={{ type: "spring", stiffness: 300, damping: 32 }}
        className="flex h-full w-full max-w-md flex-col border-l border-primary/30 bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-center justify-between gap-3 border-b border-border px-5 py-3">
          <div className="flex items-center gap-2">
            <FileSearch className="h-4 w-4 text-primary" />
            <span className="text-sm font-semibold tracking-tight">Why do we believe this?</span>
          </div>
          <button
            onClick={onClose}
            onMouseEnter={() => play("hover")}
            className="grid h-8 w-8 place-items-center rounded-lg border border-border/60 text-muted-foreground transition-colors hover:border-destructive/60 hover:text-destructive"
            aria-label="Close evidence"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* The claim */}
          <div>
            <Label>{lineage.label}</Label>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <Mono className="text-2xl font-bold text-primary">{lineage.valueDisplay}</Mono>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <DataStateBadge state={lineage.dataState} />
              <ConfidencePill state={lineage.confidence} />
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide ${OBS_PILL[obs.tone]}`}
              >
                {obs.label}
              </span>
            </div>
            {/* Precise definition of what this observability state means. */}
            <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">{obs.definition}</p>
          </div>

          {/* How it was derived */}
          <section className="rounded-xl border border-border/60 bg-input/20 p-4">
            <Label className="flex items-center gap-1.5">
              <Layers className="h-3.5 w-3.5" /> How this was derived
            </Label>
            <p className="mt-2 text-[13px] leading-relaxed text-foreground/90">{lineage.method}</p>
            {lineage.inputs.length > 0 && (
              <div className="mt-3">
                <Label>Inputs</Label>
                <ul className="mt-1.5 space-y-1">
                  {lineage.inputs.map((inp, i) => (
                    <li key={i} className="flex items-start gap-2 text-[12px] text-muted-foreground">
                      <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-primary/60" />
                      <span>{inp}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          {/* Evidence family */}
          <section>
            <Label>Evidence family</Label>
            <div className="mt-1.5">
              <span className="rounded-lg border border-border/60 bg-secondary/40 px-2.5 py-1 text-xs font-medium">
                {FAMILY_LABEL[lineage.family]}
              </span>
            </div>
          </section>

          {/* Source trail */}
          <section>
            <div className="flex items-center justify-between">
              <Label>Source trail</Label>
              <LineageChip count={lineage.provenance.reduce((n, p) => n + Math.max(1, p.independentLineages), 0)} />
            </div>
            <div className="mt-2 space-y-2">
              {lineage.provenance.length ? (
                lineage.provenance.map((p, i) => (
                  <div key={p.sourceId + i} className="rounded-lg border border-border/60 bg-input/20 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold">{p.sourceName}</span>
                      <Mono className="text-[10px] text-muted-foreground">{p.assertedAt.slice(0, 10)}</Mono>
                    </div>
                    <Mono className="text-[10px] text-muted-foreground">
                      {p.independentLineages > 0
                        ? `${p.independentLineages} independent lineage${p.independentLineages > 1 ? "s" : ""}`
                        : "single lineage"}
                    </Mono>
                    {p.warnings.length > 0 && (
                      <ul className="mt-1.5 space-y-0.5">
                        {p.warnings.map((w, wi) => (
                          <li key={wi} className="text-[11px] leading-relaxed text-amber-500/90">
                            {w}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))
              ) : (
                <p className="text-[12px] text-muted-foreground">No source trail recorded for this field.</p>
              )}
            </div>
          </section>

          {/* Warnings */}
          {lineage.warnings.length > 0 && (
            <section className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4">
              <Label className="text-amber-500">Caveats</Label>
              <ul className="mt-1.5 space-y-1">
                {lineage.warnings.map((w, i) => (
                  <li key={i} className="text-[12px] leading-relaxed text-amber-500/90">
                    {w}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <footer className="border-t border-border px-5 py-2.5">
          <p className="text-[10px] leading-relaxed text-muted-foreground">
            {tone === "real"
              ? "This field is backed by observed source data."
              : "This field is a transparent model estimate. Wire a licensed provider to replace it with observed data."}
          </p>
        </footer>
      </motion.aside>
    </motion.div>
  )
}
