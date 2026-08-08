"use client"

import { AnimatePresence, motion } from "framer-motion"
import {
  Building2,
  FileSignature,
  Handshake,
  Network,
  ScrollText,
  Trophy,
  User,
  Users,
  X,
} from "lucide-react"
import { useEffect, useMemo, useState } from "react"
import type { EntityGraphEdge, EntityGraphNode, EntityKind, EntityNodeKind } from "@/lib/contracts"
import { isObservedTier, OBSERVABILITY_META } from "@/lib/contracts"
import { useEntityGraph } from "@/lib/client/api"
import { useSound } from "./sound-engine"
import { ConfidencePill, DataStateBadge, Label, LineageChip, Mono } from "./ui"

export type GraphTarget = { kind: EntityKind; id: string }

const NODE_ICON: Record<EntityNodeKind, typeof User> = {
  club: Building2,
  player: User,
  staff: Users,
  agent: Handshake,
  sponsor: Trophy,
  competition: ScrollText,
  contract: FileSignature,
}

const NODE_TONE: Record<EntityNodeKind, string> = {
  club: "border-primary/60 bg-primary/10 text-primary",
  player: "border-sky-400/50 bg-sky-400/10 text-sky-300",
  staff: "border-sky-400/40 bg-sky-400/5 text-sky-200",
  agent: "border-amber-400/50 bg-amber-400/10 text-amber-300",
  sponsor: "border-emerald-400/50 bg-emerald-400/10 text-emerald-300",
  competition: "border-violet-400/50 bg-violet-400/10 text-violet-300",
  contract: "border-border bg-input/40 text-muted-foreground",
}

/* ------------------------------------------------------------------ */
/* Edge inspector — "why does this relationship exist?"                */
/* ------------------------------------------------------------------ */

function EdgeInspector({
  edge,
  nodes,
  onClose,
}: {
  edge: EntityGraphEdge
  nodes: EntityGraphNode[]
  onClose: () => void
}) {
  const { play } = useSound()
  const from = nodes.find((n) => n.id === edge.from)
  const to = nodes.find((n) => n.id === edge.to)
  const observed = isObservedTier(edge.observability)
  const edgeObs = OBSERVABILITY_META[edge.observability] ?? OBSERVABILITY_META.UNAVAILABLE

  return (
    <motion.aside
      initial={{ x: "100%" }}
      animate={{ x: 0 }}
      exit={{ x: "100%" }}
      transition={{ type: "spring", stiffness: 300, damping: 32 }}
      className="absolute right-0 top-0 z-30 flex h-full w-full max-w-sm flex-col border-l border-primary/30 bg-card shadow-2xl"
    >
      <header className="flex items-center justify-between gap-3 border-b border-border px-5 py-3">
        <div className="flex items-center gap-2">
          <Network className="h-4 w-4 text-primary" />
          <span className="text-sm font-semibold tracking-tight">Why this relationship?</span>
        </div>
        <button
          onClick={onClose}
          onMouseEnter={() => play("hover")}
          className="grid h-8 w-8 place-items-center rounded-lg border border-border/60 text-muted-foreground transition-colors hover:border-destructive/60 hover:text-destructive"
          aria-label="Close edge inspector"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      <div className="flex-1 space-y-5 overflow-y-auto p-5">
        <div className="flex items-center gap-2 text-sm">
          <span className="truncate font-semibold">{from?.label ?? edge.from}</span>
          <span className="shrink-0 rounded bg-primary/15 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-primary">
            {edge.label}
          </span>
          <span className="truncate font-semibold">{to?.label ?? edge.to}</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <DataStateBadge state={edge.dataState} />
          <ConfidencePill state={edge.confidence} />
          <span
            className={`rounded px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide ${
              observed ? "bg-primary/15 text-primary" : "bg-secondary/60 text-secondary-foreground"
            }`}
          >
            {edgeObs.label}
          </span>
        </div>
        <p className="-mt-3 text-[11px] leading-relaxed text-muted-foreground">
          {edgeObs.definition}
        </p>

        {edge.method && (
          <section className="rounded-xl border border-border/60 bg-input/20 p-4">
            <Label>How we know</Label>
            <p className="mt-2 text-[13px] leading-relaxed text-foreground/90">{edge.method}</p>
          </section>
        )}

        <section>
          <div className="flex items-center justify-between">
            <Label>Source trail</Label>
            <LineageChip count={edge.provenance.reduce((n, p) => n + Math.max(1, p.independentLineages), 0)} />
          </div>
          <div className="mt-2 space-y-2">
            {edge.provenance.length ? (
              edge.provenance.map((p, i) => (
                <div key={p.sourceId + i} className="rounded-lg border border-border/60 bg-input/20 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold">{p.sourceName}</span>
                    <Mono className="text-[10px] text-muted-foreground">{p.assertedAt.slice(0, 10)}</Mono>
                  </div>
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
              <p className="text-[12px] text-muted-foreground">No source trail recorded for this edge.</p>
            )}
          </div>
        </section>
      </div>
    </motion.aside>
  )
}

/* ------------------------------------------------------------------ */
/* Edge geometry — fan parallel relationships apart                    */
/* ------------------------------------------------------------------ */

type EdgeGeom = { path: string; mid: { x: number; y: number } }

/**
 * Two nodes can have several relationships between them (plays-for,
 * contracted, registered-with…). Drawn as identical straight lines they
 * overlap, so a pointer can't tell them apart. This fans each bundle of
 * parallel edges into separate offset quadratic curves — every edge gets a
 * distinct path (its own hit target) and a distinct midpoint (its own label).
 * Coordinates are in the 0–100 viewBox space.
 */
function buildEdgeGeometry(
  edges: EntityGraphEdge[],
  nodeById: Map<string, EntityGraphNode>,
): Map<string, EdgeGeom> {
  const bundles = new Map<string, string[]>()
  for (const e of edges) {
    const key = [e.from, e.to].slice().sort().join("::")
    const arr = bundles.get(key)
    if (arr) arr.push(e.id)
    else bundles.set(key, [e.id])
  }
  const posInBundle = new Map<string, { i: number; n: number }>()
  for (const ids of bundles.values()) {
    ids.forEach((id, i) => posInBundle.set(id, { i, n: ids.length }))
  }

  const GAP = 9 // viewBox units between fanned parallels
  const geom = new Map<string, EdgeGeom>()
  for (const e of edges) {
    const a = nodeById.get(e.from)
    const b = nodeById.get(e.to)
    if (!a || !b) continue
    const ax = a.x * 100
    const ay = a.y * 100
    const bx = b.x * 100
    const by = b.y * 100
    const mx = (ax + bx) / 2
    const my = (ay + by) / 2
    const { i, n } = posInBundle.get(e.id) ?? { i: 0, n: 1 }
    const disp = (i - (n - 1) / 2) * GAP // signed displacement of the curve's midpoint

    if (Math.abs(disp) < 0.001) {
      geom.set(e.id, { path: `M ${ax} ${ay} L ${bx} ${by}`, mid: { x: mx, y: my } })
      continue
    }
    const dx = bx - ax
    const dy = by - ay
    const len = Math.hypot(dx, dy) || 1
    const px = -dy / len // perpendicular unit vector
    const py = dx / len
    // Control point at 2×disp so the quadratic's visible midpoint moves by disp.
    const cx = mx + px * disp * 2
    const cy = my + py * disp * 2
    geom.set(e.id, {
      path: `M ${ax} ${ay} Q ${cx} ${cy} ${bx} ${by}`,
      mid: { x: mx + px * disp, y: my + py * disp },
    })
  }
  return geom
}

/* ------------------------------------------------------------------ */
/* Graph canvas                                                        */
/* ------------------------------------------------------------------ */

function GraphCanvas({
  target,
  onOpenDossier,
}: {
  target: GraphTarget
  onOpenDossier: (t: GraphTarget) => void
}) {
  const { data, isLoading } = useEntityGraph(target)
  const graph = data?.data
  const { play } = useSound()
  const [activeEdge, setActiveEdge] = useState<string | null>(null)
  const [hoverEdge, setHoverEdge] = useState<string | null>(null)

  const nodeById = useMemo(() => {
    const m = new Map<string, EntityGraphNode>()
    graph?.nodes.forEach((n) => m.set(n.id, n))
    return m
  }, [graph])

  // Fan parallel edges apart so overlapping relationships stay distinguishable.
  const geom = useMemo(
    () => (graph ? buildEdgeGeometry(graph.edges, nodeById) : new Map()),
    [graph, nodeById],
  )

  if (isLoading || !graph) {
    return (
      <div className="grid flex-1 place-items-center">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary/30 border-t-primary" />
          <Mono className="text-xs text-muted-foreground">Mapping relationships…</Mono>
        </div>
      </div>
    )
  }

  const active = activeEdge ? graph.edges.find((e) => e.id === activeEdge) : null

  return (
    <div className="relative flex-1 overflow-hidden">
      {/* Edge layer */}
      <svg className="absolute inset-0 h-full w-full" preserveAspectRatio="none" viewBox="0 0 100 100">
        {graph.edges.map((e) => {
          const a = nodeById.get(e.from)
          const b = nodeById.get(e.to)
          const g = geom.get(e.id)
          if (!a || !b || !g) return null
          const lit = hoverEdge === e.id || activeEdge === e.id
          const dashed = !isObservedTier(e.observability)
          const select = () => {
            play("open")
            setActiveEdge(e.id)
          }
          return (
            <g key={e.id}>
              {/* Visible edge curve. */}
              <path
                d={g.path}
                fill="none"
                stroke={lit ? "var(--color-primary)" : "var(--color-border)"}
                strokeWidth={lit ? 0.6 : 0.3}
                strokeDasharray={dashed ? "1.2 1" : undefined}
                vectorEffect="non-scaling-stroke"
                className="pointer-events-none transition-all"
              />
              {/* Wide transparent hit-target following the same curve, exposed
                  as a button with a descriptive name for a11y + testing. */}
              <path
                d={g.path}
                fill="none"
                stroke="transparent"
                strokeWidth={4}
                vectorEffect="non-scaling-stroke"
                role="button"
                tabIndex={0}
                aria-label={`${a.label} ${e.label} ${b.label} — why?`}
                className="cursor-pointer focus:outline-none"
                onMouseEnter={() => {
                  setHoverEdge(e.id)
                  play("hover")
                }}
                onMouseLeave={() => setHoverEdge(null)}
                onClick={select}
                onKeyDown={(ev) => {
                  if (ev.key === "Enter" || ev.key === " ") {
                    ev.preventDefault()
                    select()
                  }
                }}
              />
            </g>
          )
        })}
      </svg>

      {/* Edge labels (only for lit edges to avoid clutter) */}
      {graph.edges.map((e) => {
        const g = geom.get(e.id)
        if (!g) return null
        if (hoverEdge !== e.id && activeEdge !== e.id) return null
        return (
          <div
            key={`lbl-${e.id}`}
            className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded bg-background/90 px-1.5 py-0.5 text-[10px] font-medium text-primary shadow"
            style={{ left: `${g.mid.x}%`, top: `${g.mid.y}%` }}
          >
            {e.label}
          </div>
        )
      })}

      {/* Node layer */}
      {graph.nodes.map((n) => {
        const Icon = NODE_ICON[n.kind]
        return (
          <motion.button
            key={n.id}
            initial={{ scale: 0, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: "spring", stiffness: 260, damping: 20, delay: n.primary ? 0 : 0.08 }}
            className="absolute z-10 -translate-x-1/2 -translate-y-1/2"
            style={{ left: `${n.x * 100}%`, top: `${n.y * 100}%` }}
            onMouseEnter={() => play("hover")}
            onClick={() => {
              if (n.dossier) {
                play("open")
                onOpenDossier({ kind: n.dossier.kind, id: n.dossier.id })
              } else {
                play("soft")
              }
            }}
            title={n.dossier ? `Open ${n.label}` : n.label}
          >
            <div
              className={`flex max-w-[9rem] items-center gap-2 rounded-xl border px-2.5 py-1.5 backdrop-blur-sm transition-transform hover:scale-105 ${NODE_TONE[n.kind]} ${
                n.primary ? "neon-halo ring-1 ring-primary/50" : ""
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <div className="min-w-0 text-left">
                <div className="truncate text-xs font-semibold leading-tight text-foreground">{n.label}</div>
                {n.sublabel && <div className="truncate text-[9px] leading-tight text-muted-foreground">{n.sublabel}</div>}
              </div>
            </div>
          </motion.button>
        )
      })}

      <AnimatePresence>
        {active && <EdgeInspector edge={active} nodes={graph.nodes} onClose={() => setActiveEdge(null)} />}
      </AnimatePresence>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Overlay shell                                                       */
/* ------------------------------------------------------------------ */

export function EntityGraphOverlay({
  target,
  onClose,
  onOpenDossier,
}: {
  target: GraphTarget
  onClose: () => void
  onOpenDossier: (t: GraphTarget) => void
}) {
  const { play } = useSound()

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex flex-col bg-background/85 backdrop-blur-sm"
      onClick={onClose}
    >
      <motion.div
        initial={{ scale: 0.98, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.98, opacity: 0 }}
        className="relative m-auto flex h-[88vh] w-[94vw] max-w-6xl flex-col overflow-hidden rounded-2xl border border-border bg-card/95 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-center justify-between gap-3 border-b border-border px-5 py-3">
          <div className="flex items-center gap-2">
            <Network className="h-4 w-4 text-primary" />
            <span className="text-sm font-semibold tracking-tight">Relationship Graph</span>
            <span className="hidden text-[11px] text-muted-foreground sm:inline">
              club · player · agent · sponsor · competition · contract
            </span>
          </div>
          <button
            onClick={onClose}
            onMouseEnter={() => play("hover")}
            className="grid h-8 w-8 place-items-center rounded-lg border border-border/60 text-muted-foreground transition-colors hover:border-destructive/60 hover:text-destructive"
            aria-label="Close graph"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <GraphCanvas target={target} onOpenDossier={onOpenDossier} />

        <footer className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border px-5 py-2.5">
          <p className="text-[10px] text-muted-foreground">
            Click a <span className="text-foreground">node</span> to open its dossier · click an{" "}
            <span className="text-foreground">edge</span> to see why the relationship exists. Dashed edges are inferred.
          </p>
        </footer>
      </motion.div>
    </motion.div>
  )
}
