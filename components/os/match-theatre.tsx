"use client"

import { AnimatePresence, motion } from "framer-motion"
import { Newspaper, Hash, Radio, TrendingUp, X } from "lucide-react"
import { useEffect, useState } from "react"
import type { DataState, InPlayStat, MatchTheatre as MatchTheatreData, WinProbability } from "@/lib/contracts"
import { SCORE_FIELD_ID, WINPROB_FIELD_ID } from "@/lib/contracts/match-lineage"
import { useMatchTheatre } from "@/lib/client/api"
import { cn } from "@/lib/utils"
import { EvidenceCoverage, Fact, LineageProvider } from "./evidence-drawer"
import { LivePlayer } from "./live-player"
import { NewsPanel } from "./news-panel"
import { useSound } from "./sound-engine"
import { DataStateBadge, Glass, Label, LiveDot, Mono } from "./ui"
import { XChannelTabs } from "./x-embed"

export function MatchTheatre({
  fixtureId,
  onClose,
  onOpenEntity,
}: {
  fixtureId: string
  onClose: () => void
  onOpenEntity: (t: { kind: "club"; id: string }) => void
}) {
  const { play } = useSound()
  const { data, isLoading } = useMatchTheatre(fixtureId)
  const theatre = data?.data

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        play("soft")
        onClose()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose, play])

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.25 }}
      className="fixed inset-0 z-[60] flex flex-col bg-background/85 backdrop-blur-xl"
      role="dialog"
      aria-modal="true"
      aria-label="Live match theatre"
    >
      <motion.div
        initial={{ y: 18, scale: 0.99, opacity: 0 }}
        animate={{ y: 0, scale: 1, opacity: 1 }}
        exit={{ y: 18, opacity: 0 }}
        transition={{ type: "spring", stiffness: 260, damping: 30 }}
        className="mx-auto flex h-full w-full max-w-[1400px] flex-col gap-3 p-3 md:p-4"
      >
        {isLoading || !theatre ? (
          <div className="flex flex-1 items-center justify-center">
            <div className="flex flex-col items-center gap-3">
              <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary/40 border-t-primary" />
              <span className="text-[11px] uppercase tracking-[0.3em] text-muted-foreground">Opening live room…</span>
            </div>
          </div>
        ) : (
          <LineageProvider lineage={theatre.lineage}>
            <Scoreboard theatre={theatre} dataState={data.meta.dataState} onClose={onClose} onOpenEntity={onOpenEntity} />
            <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto lg:grid-cols-[1.4fr_1fr_0.95fr] lg:overflow-hidden">
              <LivePlayer theatre={theatre} />
              <div className="flex min-h-0 flex-col gap-3 lg:overflow-y-auto lg:pr-1">
                <ProbabilityPanel wp={theatre.winProbability} home={theatre.fixture.home.short} away={theatre.fixture.away.short} />
                <StatsPanel stats={theatre.stats} home={theatre.fixture.home.short} away={theatre.fixture.away.short} />
                <EvidenceCoverage lineage={theatre.lineage} />
              </div>
              <FeedPanel theatre={theatre} />
            </div>
          </LineageProvider>
        )}
      </motion.div>
    </motion.div>
  )
}

/* ------------------------------------------------------------------ */
/* Scoreboard header                                                   */
/* ------------------------------------------------------------------ */

function Scoreboard({
  theatre,
  dataState,
  onClose,
  onOpenEntity,
  }: {
  theatre: MatchTheatreData
  // The type itself, not a copy of its members: this union had already
  // drifted from the enum and silently excluded a state the badge renders.
  dataState: DataState
  onClose: () => void
  onOpenEntity: (t: { kind: "club"; id: string }) => void
  }) {
  const { play } = useSound()
  const f = theatre.fixture
  const live = f.state === "live" || f.state === "ht"
  const teamClass =
    "min-w-0 truncate text-base font-semibold tracking-tight md:text-xl transition-colors hover:text-primary disabled:cursor-default disabled:hover:text-inherit"
  return (
  <Glass strong className="flex flex-wrap items-center gap-x-6 gap-y-3 p-3 md:p-4">
  <div className="flex items-center gap-2">
  <Radio className="h-4 w-4 text-primary" />
  <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">Live Room</span>
  </div>
  
  <div className="flex flex-1 items-center justify-center gap-4 md:gap-6">
  <button
    type="button"
    disabled={!f.home.clubId}
    onMouseEnter={() => f.home.clubId && play("hover")}
    onClick={() => f.home.clubId && onOpenEntity({ kind: "club", id: f.home.clubId })}
    className={cn(teamClass, "text-right")}
    title={f.home.clubId ? `Open ${f.home.name} dossier` : undefined}
  >
    {f.home.name}
  </button>
  <div className="rounded-xl bg-input/60 px-4 py-1.5">
  <Fact fieldId={SCORE_FIELD_ID}>
  <Mono className="text-2xl font-bold md:text-3xl">
  {f.scoreProjection.home}–{f.scoreProjection.away}
  </Mono>
  </Fact>
  </div>
  <button
    type="button"
    disabled={!f.away.clubId}
    onMouseEnter={() => f.away.clubId && play("hover")}
    onClick={() => f.away.clubId && onOpenEntity({ kind: "club", id: f.away.clubId })}
    className={cn(teamClass, "text-left text-muted-foreground")}
    title={f.away.clubId ? `Open ${f.away.name} dossier` : undefined}
  >
    {f.away.name}
  </button>
  </div>

      <div className="flex items-center gap-3">
        <div className="text-right">
          <span className="flex items-center justify-end gap-1.5 text-xs text-primary">
            {live && <LiveDot />}
            {live ? `${f.clock}'` : f.state.toUpperCase()}
          </span>
          <span className="text-[10px] uppercase tracking-wider text-muted-foreground">{f.competition}</span>
        </div>
        <DataStateBadge state={dataState} />
        <button
          onMouseEnter={() => play("hover")}
          onClick={() => {
            play("soft")
            onClose()
          }}
          aria-label="Close live room"
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-border text-muted-foreground transition-colors hover:border-primary/50 hover:text-primary"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </Glass>
  )
}

/* ------------------------------------------------------------------ */
/* Win probability + implied odds                                      */
/* ------------------------------------------------------------------ */

function ProbabilityPanel({ wp, home, away }: { wp: WinProbability; home: string; away: string }) {
  const pct = (n: number) => Math.round(n * 100)
  const cols: { label: string; p: number; odd: number }[] = [
    { label: home, p: wp.home, odd: wp.impliedOdds.home },
    { label: "Draw", p: wp.draw, odd: wp.impliedOdds.draw },
    { label: away, p: wp.away, odd: wp.impliedOdds.away },
  ]
  return (
    <Glass strong className="p-3 md:p-4">
      <div className="mb-2 flex items-center gap-2">
        <TrendingUp className="h-4 w-4 text-primary" />
        <Label>Win Probability & Odds</Label>
        <DataStateBadge state={wp.dataState} className="ml-auto" />
      </div>

      {/* stacked probability bar — inspectable as a single derived estimate */}
      <Fact fieldId={WINPROB_FIELD_ID}>
        <div className="flex h-3 w-full overflow-hidden rounded-full border border-border">
          <span className="bg-primary" style={{ width: `${pct(wp.home)}%` }} />
          <span className="bg-muted-foreground/50" style={{ width: `${pct(wp.draw)}%` }} />
          <span className="bg-primary/40" style={{ width: `${pct(wp.away)}%` }} />
        </div>
      </Fact>

      <div className="mt-3 grid grid-cols-3 gap-2">
        {cols.map((c) => (
          <div key={c.label} className="rounded-lg bg-input/40 p-2 text-center">
            <div className="truncate text-[10px] uppercase tracking-wider text-muted-foreground">{c.label}</div>
            <div className="mt-0.5 text-lg font-bold">
              <Mono>{pct(c.p)}%</Mono>
            </div>
            <div className="text-[10px] text-muted-foreground">
              odds <Mono>{c.odd.toFixed(2)}</Mono>
            </div>
          </div>
        ))}
      </div>
      <p className="mt-2 text-[9px] leading-relaxed text-muted-foreground">{wp.method}</p>
    </Glass>
  )
}

/* ------------------------------------------------------------------ */
/* In-play stats                                                       */
/* ------------------------------------------------------------------ */

function StatsPanel({ stats, home, away }: { stats: InPlayStat[]; home: string; away: string }) {
  const anyReal = stats.some((s) => s.dataState === "REAL_DATA")
  return (
    <Glass strong className="flex min-h-0 flex-1 flex-col p-3 md:p-4">
      <div className="mb-2 flex items-center gap-2">
        <Label>In-Play Stats</Label>
        <DataStateBadge state={anyReal ? "REAL_DATA" : "SYNTHETIC_DEMO"} className="ml-auto" />
      </div>
      <div className="mb-2 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
        <span>{home}</span>
        <span>{away}</span>
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
        {stats.map((s) =>
          s.fieldId ? (
            <Fact key={s.key} fieldId={s.fieldId}>
              <StatBar stat={s} />
            </Fact>
          ) : (
            <StatBar key={s.key} stat={s} />
          ),
        )}
      </div>
      <p className="mt-2 text-[9px] leading-relaxed text-muted-foreground">
        Model estimates seeded from the real scoreline. Connect Opta / Sportradar for observed possession, shots, corners
        and cards.
      </p>
    </Glass>
  )
}

function StatBar({ stat }: { stat: InPlayStat }) {
  const total = stat.home + stat.away
  const homePct = total > 0 ? (stat.home / total) * 100 : 50
  return (
    <div className="w-full">
      <div className="mb-0.5 flex items-center justify-between text-xs">
        <Mono className="font-semibold">{stat.home}{stat.unit}</Mono>
        <span className="text-[10px] uppercase tracking-wider text-muted-foreground">{stat.label}</span>
        <Mono className="font-semibold text-muted-foreground">{stat.away}{stat.unit}</Mono>
      </div>
      <div className="flex h-1.5 w-full gap-0.5 overflow-hidden rounded-full">
        <span className="rounded-l-full bg-primary" style={{ width: `${homePct}%` }} />
        <span className="rounded-r-full bg-muted-foreground/40" style={{ width: `${100 - homePct}%` }} />
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Feed — embedded X threads + real news, in-app tabs                  */
/* ------------------------------------------------------------------ */

function FeedPanel({ theatre }: { theatre: MatchTheatreData }) {
  const [tab, setTab] = useState<"x" | "news">("x")
  const { play } = useSound()
  const newsQuery = `${theatre.fixture.home.name} ${theatre.fixture.away.name}`
  return (
    <Glass strong className="flex min-h-0 flex-col p-3 md:p-4">
      <div className="mb-2 flex items-center gap-1.5">
          <TabButton active={tab === "x"} onClick={() => { play("toggle"); setTab("x") }} icon={Hash} label="X Threads" />
        <TabButton active={tab === "news"} onClick={() => { play("toggle"); setTab("news") }} icon={Newspaper} label="News" />
      </div>
      <div className="min-h-0 flex-1">
        <AnimatePresence mode="wait">
          <motion.div
            key={tab}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2 }}
            className="h-full"
          >
            {tab === "x" ? <XChannelTabs channels={theatre.social} /> : <NewsPanel query={newsQuery} />}
          </motion.div>
        </AnimatePresence>
      </div>
    </Glass>
  )
}

function TabButton({
  active,
  onClick,
  icon: Icon,
  label,
}: {
  active: boolean
  onClick: () => void
  icon: typeof Hash
  label: string
}) {
  const { play } = useSound()
  return (
    <button
      onMouseEnter={() => play("hover")}
      onClick={onClick}
      className={cn(
        "flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors",
        active ? "border-primary/60 bg-primary/15 text-primary neon-halo" : "border-border text-muted-foreground hover:text-foreground",
      )}
    >
      <Icon className="h-3.5 w-3.5" /> {label}
    </button>
  )
}
