"use client"

import { cn } from "@/lib/utils"
import { AnimatePresence, motion } from "framer-motion"
import { ArrowRight, Building2, Radio, TriangleAlert } from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"
import { RELATIONSHIP_META, type Fixture, type RelationshipType, CONFIDENCE_META } from "@/lib/contracts"
import type { PublishedEvent, PublishedStat } from "@/lib/server/providers/timeline-read"
import { useLiveGraph } from "./use-live"
import { useSound } from "./sound-engine"
import { ClubMark } from "./family/club-mark"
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
  const [hoverId, setHoverId] = useState<string | null>(null)
  const [filter, setFilter] = useState<RelationshipType | null>(null)
  const hoverTimer = useRef<number | null>(null)
  const labelId = hoverId ?? selected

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

  const sel = labelId ? byId[labelId] : null
  const brief = useFixtureBrief(labelId)

  function showNode(id: string) {
    if (hoverTimer.current) window.clearTimeout(hoverTimer.current)
    setHoverId(id)
  }

  function hideNode() {
    if (hoverTimer.current) window.clearTimeout(hoverTimer.current)
    hoverTimer.current = window.setTimeout(() => setHoverId(null), 280)
  }
  const liveCount = nodes.filter((m) => m.state === "live").length
  // Only relationship types actually present in the current graph.
  const presentTypes = useMemo(() => {
    const set = new Set(allEdges.map((e) => e.type))
    return REL_KEYS.filter((t) => set.has(t))
  }, [allEdges])

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_320px]">
      {/* Graph canvas */}
      <Glass strong className="relative overflow-visible p-4">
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
            const isOpen = labelId === m.fixtureId
            const isConn = connected.has(m.fixtureId)
            const dim = selected && !isSel && !isConn
            return (
              <div
                key={m.fixtureId}
                className="absolute -translate-x-1/2 -translate-y-1/2"
                style={{ left: `${m.layout.x * 100}%`, top: `${m.layout.y * 100}%` }}
                onMouseEnter={() => {
                  play("hover")
                  showNode(m.fixtureId)
                }}
                onMouseLeave={hideNode}
              >
                <motion.button
                  type="button"
                  initial={{ opacity: 0, scale: 0.6 }}
                  animate={{ opacity: dim ? 0.28 : 1, scale: isSel || isOpen ? 1.12 : 1 }}
                  transition={{ delay: i * 0.02, type: "spring", stiffness: 260, damping: 22 }}
                  aria-expanded={isOpen}
                  aria-controls={`insight-${m.fixtureId}`}
                  aria-label={`${m.home.name} versus ${m.away.name}, ${scoreText(m)}, ${clockText(m)}`}
                  onFocus={() => showNode(m.fixtureId)}
                  onBlur={hideNode}
                  onClick={() => {
                    play("soft")
                    setSelected(isSel ? null : m.fixtureId)
                  }}
                >
                  <MatchNode
                    home={m.home}
                    away={m.away}
                    score={scoreText(m)}
                    clock={m.state === "pre" ? "NS" : m.state === "ft" ? "FT" : m.state === "ht" ? "HT" : `${m.clock}'`}
                    selected={isSel || isOpen}
                    live={m.state === "live"}
                    alert={m.alerts.length > 0}
                  />
                </motion.button>
                {isOpen ? (
                  <InsightLabel id={`insight-${m.fixtureId}`} fixture={m} brief={brief} place={cardPlace(m.layout.x, m.layout.y)} />
                ) : null}
              </div>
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
                <div className="mt-2 flex items-center gap-2">
                  <ClubMark name={sel.home.name} badge={sel.home.badge ?? null} letters={sel.home.short} size={36} plate />
                  <h3 className="min-w-0 flex-1 text-base font-semibold leading-tight tracking-tight">
                    {sel.home.name} <span className="text-muted-foreground">v</span> {sel.away.name}
                  </h3>
                  <ClubMark name={sel.away.name} badge={sel.away.badge ?? null} letters={sel.away.short} size={36} plate />
                </div>
                <MissingEmblem home={sel.home} away={sel.away} />
                <div className="mt-1 text-xs text-muted-foreground">{sel.competition}</div>

                <div className="mt-4 flex items-center gap-4">
                  <div className="text-4xl font-semibold">
                    <Mono>{scoreText(sel)}</Mono>
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="flex items-center gap-1.5 text-xs text-primary">
                      <LiveDot /> {clockText(sel)}
                    </span>
                    <ConfidencePill state={sel.scoreProjection.confidence} />
                  </div>
                </div>

                <InsightBody fixture={sel} brief={brief} />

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

function scoreText(fixture: Fixture): string {
  if (fixture.state === "pre") return "v"
  return `${fixture.scoreProjection.home}–${fixture.scoreProjection.away}`
}

function clockText(fixture: Fixture): string {
  if (fixture.state === "pre") return "Not started"
  if (fixture.state === "ht") return "Half time"
  if (fixture.state === "ft") return "Full time"
  if (fixture.state === "susp") return "Stopped"
  return `${fixture.clock} minutes`
}

type BriefState = {
  status: "idle" | "loading" | "ready"
  events: PublishedEvent[]
  stats: PublishedStat[]
  note: string
}

function useFixtureBrief(id: string | null): BriefState {
  const [state, setState] = useState<BriefState>({ status: "idle", events: [], stats: [], note: "" })
  useEffect(() => {
    if (!id) return
    let cancel = false
    setState({ status: "loading", events: [], stats: [], note: "" })
    fetch(`/api/fixtures/${encodeURIComponent(id)}/brief`)
      .then((response) => response.json())
      .then((body: { data?: { events?: PublishedEvent[]; stats?: PublishedStat[]; note?: string } }) => {
        if (cancel) return
        setState({
          status: "ready",
          events: body.data?.events ?? [],
          stats: body.data?.stats ?? [],
          note: body.data?.note ?? "The timeline did not answer.",
        })
      })
      .catch(() => {
        if (cancel) return
        setState({
          status: "ready",
          events: [],
          stats: [],
          note: "The timeline did not answer. The score on the node is unchanged.",
        })
      })
    return () => {
      cancel = true
    }
  }, [id])
  return state
}

function InsightBody({ fixture, brief }: { fixture: Fixture; brief: BriefState }) {
  return (
    <div className="mt-3 flex flex-col gap-3">
      <p className="text-xs leading-relaxed text-muted-foreground">{brief.status === "loading" ? "Opening the published timeline…" : brief.note}</p>
      {brief.events.length > 0 ? (
        <div>
          <Label>Events</Label>
          <ul className="mt-2 flex flex-col gap-2">
            {brief.events.map((event) => (
              <li key={event.id} className="flex items-start gap-2 text-xs">
                {event.photo ? (
                  <img src={event.photo} alt="" className="h-7 w-7 shrink-0 rounded-full object-cover" />
                ) : null}
                <span>
                  <span className="font-mono text-primary">{event.minute == null ? "Minute not published" : `${event.minute}'`}</span>{" "}
                  {event.kind}
                  {event.player ? ` · ${event.player}` : ""}
                  {event.other ? ` · ${event.other}` : ""}
                  {event.team ? ` · ${event.team}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {brief.stats.length > 0 ? (
        <div>
          <Label>Counts</Label>
          <table className="mt-2 w-full text-left text-xs">
            <caption className="sr-only">
              Published counts for {fixture.home.name} and {fixture.away.name}
            </caption>
            <thead>
              <tr className="text-[10px] uppercase tracking-wider text-muted-foreground">
                <th className="py-1 font-medium">Count</th>
                <th className="py-1 text-right font-medium">{fixture.home.short}</th>
                <th className="py-1 text-right font-medium">{fixture.away.short}</th>
              </tr>
            </thead>
            <tbody>
              {brief.stats.map((stat) => (
                <tr key={stat.label} className="border-t border-border/60">
                  <th className="py-1 pr-2 font-normal">{stat.label}</th>
                  <td className="py-1 text-right font-mono tabular-nums">{stat.home}</td>
                  <td className="py-1 text-right font-mono tabular-nums">{stat.away}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  )
}

function InsightLabel({
  id,
  fixture,
  brief,
  place,
}: {
  id: string
  fixture: Fixture
  brief: BriefState
  place: string
}) {
  return (
    <div id={id} role="region" aria-label={`${fixture.home.name} versus ${fixture.away.name}`} className={place}>
      <div className="max-h-[46vh] overflow-y-auto rounded-xl border border-border bg-background p-3 text-left shadow-xl">
        <p className="text-[10px] uppercase tracking-[0.16em] text-muted-foreground">{fixture.competition}</p>
        <div className="mt-1 flex items-center gap-2">
          <ClubMark name={fixture.home.name} badge={fixture.home.badge ?? null} letters={fixture.home.short} size={28} plate />
          <p className="min-w-0 flex-1 text-sm font-semibold leading-tight">
            {fixture.home.name} <span className="text-muted-foreground">v</span> {fixture.away.name}
          </p>
          <ClubMark name={fixture.away.name} badge={fixture.away.badge ?? null} letters={fixture.away.short} size={28} plate />
        </div>
        <MissingEmblem home={fixture.home} away={fixture.away} />
        <p className="mt-1 font-mono text-sm text-primary">
          {scoreText(fixture)} · {clockText(fixture)}
        </p>
        <InsightBody fixture={fixture} brief={brief} />
      </div>
    </div>
  )
}

function cardPlace(x: number, y: number): string {
  const vertical = y > 0.58 ? "bottom-full mb-2" : "top-full mt-2"
  const horizontal = x > 0.66 ? "right-0" : x < 0.34 ? "left-0" : "left-1/2 -translate-x-1/2"
  return `absolute z-30 w-72 ${vertical} ${horizontal}`
}

function MissingEmblem({
  home,
  away,
}: {
  home: { name: string; badge?: string | null }
  away: { name: string; badge?: string | null }
}) {
  const missing = [home.badge ? null : home.name, away.badge ? null : away.name].filter(Boolean)
  if (missing.length === 0) return null
  return <p className="mt-1 text-xs text-muted-foreground">The list did not publish an emblem for {missing.join(" or ")}.</p>
}

function MatchNode({
  home,
  away,
  score,
  clock,
  selected,
  live,
  alert,
}: {
  home: { name: string; short: string; badge?: string | null }
  away: { name: string; short: string; badge?: string | null }
  score: string
  clock: string
  selected: boolean
  live: boolean
  alert?: boolean
}) {
  return (
    <div className="relative flex flex-col items-center">
      <span
        className="absolute -inset-2 rounded-full"
        style={{ boxShadow: live ? "0 0 18px 4px oklch(0.88 0.25 148 / 0.28)" : "0 0 10px 2px oklch(0.88 0.25 148 / 0.12)" }}
      />
      <div
        className={cn(
          "relative flex h-[58px] w-[58px] flex-col items-center justify-center gap-0.5 rounded-full glass-strong transition-all",
          selected && "neon-halo",
        )}
      >
        {live && <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-primary neon-tube" />}
        {alert && <span className="absolute left-1 top-1 h-1.5 w-1.5 rounded-full bg-destructive" style={{ boxShadow: "0 0 6px var(--destructive)" }} />}
        <span className="flex items-center gap-0.5">
          <ClubMark name={home.name} badge={home.badge ?? null} letters={home.short} size={18} plate />
          <ClubMark name={away.name} badge={away.badge ?? null} letters={away.short} size={18} plate />
        </span>
        <span className="font-mono text-[11px] font-bold leading-none tabular-nums">{score}</span>
        <span className="text-[8px] leading-none text-muted-foreground">{clock}</span>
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
