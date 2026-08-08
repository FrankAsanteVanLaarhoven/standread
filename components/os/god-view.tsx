"use client"

import { cn } from "@/lib/utils"
import { AnimatePresence, motion } from "framer-motion"
import { ArrowRight, Building2, Radio, TriangleAlert } from "lucide-react"
import { useMemo, useState } from "react"
import { RELATIONSHIP_META, type RelationshipType, CONFIDENCE_META } from "@/lib/contracts"
import { useLiveGraph } from "./use-live"
import { useSound } from "./sound-engine"
import { ConfidencePill, DataStateBadge, Glass, Label, LineageChip, LiveDot, Mono, NeonButton } from "./ui"

const REL_KEYS = Object.keys(RELATIONSHIP_META) as RelationshipType[]

export function GodView({
  onOpenMatch,
  onWatch,
  onOpenEntity,
}: {
  onOpenMatch: (fixtureId: string) => void
  onWatch: (fixtureId: string) => void
  onOpenEntity: (t: { kind: "club"; id: string }) => void
}) {
  const { nodes, edges: allEdges, dataState, isLoading } = useLiveGraph()
  const { play } = useSound()
  const [selected, setSelected] = useState<string | null>(null)
  const [filter, setFilter] = useState<RelationshipType | null>(null)

  const byId = useMemo(() => Object.fromEntries(nodes.map((m) => [m.fixtureId, m])), [nodes])
  const edges = useMemo(
    () => allEdges.filter((e) => byId[e.from] && byId[e.to] && (!filter || e.type === filter)),
    [byId, allEdges, filter],
  )

  const connected = useMemo(() => {
    if (!selected) return new Set<string>()
    const s = new Set<string>()
    edges.forEach((e) => {
      if (e.from === selected) s.add(e.to)
      if (e.to === selected) s.add(e.from)
    })
    return s
  }, [selected, edges])

  const sel = selected ? byId[selected] : null
  const liveCount = nodes.filter((m) => m.state === "live").length
  // Only relationship types actually present in the current graph.
  const presentTypes = useMemo(() => {
    const set = new Set(allEdges.map((e) => e.type))
    return REL_KEYS.filter((t) => set.has(t))
  }, [allEdges])

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_320px]">
      {/* Graph canvas */}
      <Glass strong className="relative overflow-hidden p-4">
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <LiveDot />
            <h2 className="text-sm font-semibold tracking-tight">The God View</h2>
          </div>
          <Label>{isLoading ? "syncing…" : `${liveCount} live · one ecosystem`}</Label>
          <DataStateBadge state={dataState} />
          <div className="ml-auto flex flex-wrap items-center gap-1">
            <FilterChip active={filter === null} onClick={() => setFilter(null)}>
              All links
            </FilterChip>
            {presentTypes.map((t) => (
              <FilterChip
                key={t}
                active={filter === t}
                color={RELATIONSHIP_META[t].color}
                onClick={() => setFilter(filter === t ? null : t)}
              >
                {RELATIONSHIP_META[t].label}
              </FilterChip>
            ))}
          </div>
        </div>

        <div className="relative h-[62vh] min-h-[440px] w-full">
          {/* Edges */}
          <svg className="absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none">
            {edges.map((e, i) => {
              const a = byId[e.from]
              const b = byId[e.to]
              const meta = RELATIONSHIP_META[e.type]
              const highlighted = !selected || e.from === selected || e.to === selected
              return (
                <g key={e.id}>
                  <line
                    x1={a.layout.x * 100}
                    y1={a.layout.y * 100}
                    x2={b.layout.x * 100}
                    y2={b.layout.y * 100}
                    stroke={meta.color}
                    strokeWidth={highlighted ? 0.35 : 0.15}
                    strokeOpacity={highlighted ? 0.55 : 0.12}
                    vectorEffect="non-scaling-stroke"
                  />
                  {highlighted && (
                    <circle r="0.5" fill={meta.color} vectorEffect="non-scaling-stroke">
                      <animateMotion
                        dur={`${3 + (i % 4)}s`}
                        repeatCount="indefinite"
                        path={`M ${a.layout.x * 100} ${a.layout.y * 100} L ${b.layout.x * 100} ${b.layout.y * 100}`}
                      />
                    </circle>
                  )}
                </g>
              )
            })}
          </svg>

          {/* Nodes */}
          {nodes.map((m, i) => {
            const isSel = selected === m.fixtureId
            const isConn = connected.has(m.fixtureId)
            const dim = selected && !isSel && !isConn
            return (
              <motion.button
                key={m.fixtureId}
                initial={{ opacity: 0, scale: 0.6 }}
                animate={{ opacity: dim ? 0.28 : 1, scale: isSel ? 1.12 : 1 }}
                transition={{ delay: i * 0.02, type: "spring", stiffness: 260, damping: 22 }}
                onMouseEnter={() => play("hover")}
                onClick={() => {
                  play("soft")
                  setSelected(isSel ? null : m.fixtureId)
                }}
                className="absolute -translate-x-1/2 -translate-y-1/2"
                style={{ left: `${m.layout.x * 100}%`, top: `${m.layout.y * 100}%` }}
              >
                <MatchNode
                  label={`${m.home.short}·${m.away.short}`}
                  score={`${m.scoreProjection.home}-${m.scoreProjection.away}`}
                  minute={m.clock}
                  threat={m.signals.threat}
                  selected={isSel}
                  live={m.state === "live"}
                  alert={m.alerts.length > 0}
                />
              </motion.button>
            )
          })}
        </div>
      </Glass>

      {/* Right rail — selected node intelligence */}
      <div className="flex flex-col gap-4">
        <AnimatePresence mode="wait">
          {sel ? (
            <motion.div key={sel.fixtureId} initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 16 }}>
              <Glass strong className="p-4">
                <div className="flex items-center justify-between">
                  <Label>Selected object</Label>
                  <DataStateBadge state={sel.dataState} />
                </div>
                <div className="mt-1 flex items-baseline justify-between">
                  <h3 className="text-lg font-semibold tracking-tight">
                    {sel.home.name} <span className="text-muted-foreground">v</span> {sel.away.name}
                  </h3>
                </div>
                <div className="mt-1 text-xs text-muted-foreground">{sel.competition}</div>

                <div className="mt-4 flex items-center gap-4">
                  <div className="text-4xl font-semibold">
                    <Mono>
                      {sel.scoreProjection.home}–{sel.scoreProjection.away}
                    </Mono>
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="flex items-center gap-1.5 text-xs text-primary">
                      <LiveDot /> {sel.state === "live" ? `LIVE ${sel.clock}'` : sel.state.toUpperCase()}
                    </span>
                    <ConfidencePill state={sel.scoreProjection.confidence} />
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-2">
                  <MiniStat label="Momentum" value={`${sel.signals.momentum > 0 ? "+" : ""}${(sel.signals.momentum * 100).toFixed(0)}`} />
                  <MiniStat label="Live threat" value={`${Math.round(sel.signals.threat * 100)}%`} accent={sel.signals.threat > 0.6} />
                </div>

                <div className="mt-2 flex items-center gap-2 text-[10px] text-muted-foreground">
                  <span className="uppercase tracking-widest">{sel.signals.observability}</span>
                  <span>·</span>
                  <span>{sel.providerCount} providers</span>
                  <span>·</span>
                  <span className="uppercase">{sel.rightsState}</span>
                </div>

                <div className="mt-4">
                  <Label>Why these are connected</Label>
                  <div className="mt-2 flex flex-col gap-2">
                    {edges
                      .filter((e) => e.from === sel.fixtureId || e.to === sel.fixtureId)
                      .map((e) => {
                        const other = e.from === sel.fixtureId ? byId[e.to] : byId[e.from]
                        return (
                          <div key={e.id} className="rounded-lg border border-border bg-input/30 p-2.5">
                            <div className="flex items-center gap-2 text-xs">
                              <span className="h-1.5 w-1.5 rounded-full" style={{ background: RELATIONSHIP_META[e.type].color }} />
                              <span className="text-muted-foreground">{RELATIONSHIP_META[e.type].label}</span>
                              <ArrowRight className="h-3 w-3 text-muted-foreground/50" />
                              <span className="font-medium">
                                {other.home.short} v {other.away.short}
                              </span>
                            </div>
                            <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground text-pretty">{e.why.statement}</p>
                            <div className="mt-2 flex items-center gap-1.5">
                              <LineageChip count={e.why.independentLineages} />
                              {e.why.warnings.length > 0 && (
                                <span className="inline-flex items-center gap-1 text-[10px] text-warning">
                                  <TriangleAlert className="h-3 w-3" /> {e.why.warnings[0]}
                                </span>
                              )}
                            </div>
                          </div>
                        )
                      })}
                  </div>
                </div>

                {(sel.home.clubId || sel.away.clubId) && (
                  <div className="mt-4">
                    <Label>Club dossiers</Label>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      {sel.home.clubId && (
                        <NeonButton variant="outline" className="w-full justify-center" sound="open" onClick={() => onOpenEntity({ kind: "club", id: sel.home.clubId! })}>
                          <Building2 className="h-3.5 w-3.5" /> {sel.home.short}
                        </NeonButton>
                      )}
                      {sel.away.clubId && (
                        <NeonButton variant="outline" className="w-full justify-center" sound="open" onClick={() => onOpenEntity({ kind: "club", id: sel.away.clubId! })}>
                          <Building2 className="h-3.5 w-3.5" /> {sel.away.short}
                        </NeonButton>
                      )}
                    </div>
                  </div>
                )}

                <div className="mt-5 flex flex-col gap-2">
                  <NeonButton className="w-full" sound="open" onClick={() => onWatch(sel.fixtureId)}>
                    <Radio className="h-4 w-4" /> Watch Live
                  </NeonButton>
                  <NeonButton variant="outline" className="w-full" sound="open" onClick={() => onOpenMatch(sel.fixtureId)}>
                    Open Reality Engine <ArrowRight className="h-4 w-4" />
                  </NeonButton>
                </div>
              </Glass>
            </motion.div>
          ) : (
            <motion.div key="empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <Glass className="p-5">
                <Label>Ecosystem intelligence</Label>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground text-pretty">
                  You are not watching matches individually — you are watching the football ecosystem evolve in real time. Select
                  any node to reveal its live state and the corroborated links binding it to the rest of the graph.
                </p>
                <div className="mt-4 grid grid-cols-3 gap-2">
                  <MiniStat label="Live nodes" value={`${liveCount}`} />
                  <MiniStat label="Links" value={`${allEdges.length}`} />
                  <MiniStat label="Nodes" value={`${nodes.length}`} />
                </div>
              </Glass>
            </motion.div>
          )}
        </AnimatePresence>

        <Glass className="p-4">
          <Label>Signal legend</Label>
          <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5">
            {presentTypes.map((t) => (
              <div key={t} className="flex items-center gap-2 text-[11px] text-muted-foreground">
                <span className="h-1.5 w-4 rounded-full" style={{ background: RELATIONSHIP_META[t].color }} />
                {RELATIONSHIP_META[t].label}
              </div>
            ))}
          </div>
          <p className="mt-3 text-[10px] leading-relaxed text-muted-foreground">
            Confidence scale: {Object.values(CONFIDENCE_META).map((c) => c.label).join(" · ")}
          </p>
        </Glass>
      </div>
    </div>
  )
}

function MatchNode({
  label,
  score,
  minute,
  threat,
  selected,
  live,
  alert,
}: {
  label: string
  score: string
  minute: number
  threat: number
  selected: boolean
  live: boolean
  alert?: boolean
}) {
  return (
    <div className="relative flex flex-col items-center">
      <span
        className="absolute -inset-2 rounded-full"
        style={{ boxShadow: `0 0 ${8 + threat * 26}px ${threat * 6}px oklch(0.88 0.25 148 / ${0.08 + threat * 0.3})` }}
      />
      <div
        className={cn(
          "relative flex h-[54px] w-[54px] flex-col items-center justify-center rounded-full glass-strong transition-all",
          selected && "neon-halo",
        )}
      >
        {live && <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-primary neon-tube" />}
        {alert && <span className="absolute left-1 top-1 h-1.5 w-1.5 rounded-full bg-destructive" style={{ boxShadow: "0 0 6px var(--destructive)" }} />}
        <span className="text-[9px] font-semibold tracking-tight">{label}</span>
        <span className="font-mono text-xs font-bold tabular-nums">{score}</span>
        <span className="text-[8px] text-muted-foreground">{minute}&apos;</span>
      </div>
    </div>
  )
}

function FilterChip({
  children,
  active,
  color,
  onClick,
}: {
  children: React.ReactNode
  active: boolean
  color?: string
  onClick: () => void
}) {
  const { play } = useSound()
  return (
    <button
      onMouseEnter={() => play("hover")}
      onClick={() => {
        play("soft")
        onClick()
      }}
      className={cn(
        "flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-medium transition-colors",
        active ? "border-primary/60 bg-primary/10 text-foreground" : "border-border text-muted-foreground hover:text-foreground",
      )}
    >
      {color && <span className="h-1.5 w-1.5 rounded-full" style={{ background: color }} />}
      {children}
    </button>
  )
}

function MiniStat({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="rounded-lg border border-border bg-input/30 px-2.5 py-2">
      <div className="text-[9px] uppercase tracking-widest text-muted-foreground">{label}</div>
      <div className={cn("mt-0.5 font-mono text-sm font-semibold tabular-nums", accent && "neon-text")}>{value}</div>
    </div>
  )
}
