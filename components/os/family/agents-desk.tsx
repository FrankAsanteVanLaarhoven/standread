"use client"

import { useEffect, useState } from "react"
import { useBoard } from "@/lib/league/board"
import { fixtureRead, programmeTable } from "@/lib/family/read"
import { gapSentence, keepSentence, rankRead, squadCall } from "@/lib/league/read"
import { REFEREES } from "@/lib/league/match"
import type { FeedTeam } from "@/lib/league/live"
import { marketPlayers } from "@/lib/league/squad"
import { useStore } from "@/lib/league/store"
import { Label } from "../ui"
import { DeskFrame } from "./desk-frame"
import { MatchList } from "./match-list"
import { PlayerRoster, type PlayerRow } from "./player-roster"
import { usePublicList } from "./use-public-list"

const KEY = "standread.agent.v1"

const AGENTS = [
  {
    id: "live",
    name: "Live reader",
    charter: "Reads a published score, or a hypothesis before kickoff. It does not invent a score.",
  },
  {
    id: "scout",
    name: "Scout",
    charter: "Ranks a season count from the public list. It does not set a fee.",
  },
  {
    id: "studio",
    name: "Studio",
    charter: "Counts the marks on the tactics board. It does not invent a ball path.",
  },
  {
    id: "pro",
    name: "Pro seat",
    charter: "Reads the club on this desk. The manager and the referee are fictional.",
  },
] as const

type AgentId = (typeof AGENTS)[number]["id"]

function ScoutMarks({ teams }: { teams: readonly FeedTeam[] }) {
  const players = marketPlayers()
  const ranked = rankRead(players, "gap")
  const ends = ranked.length === 0 ? [] : ranked[0].id === ranked[ranked.length - 1].id ? [ranked[0]] : [ranked[0], ranked[ranked.length - 1]]
  const rows: PlayerRow[] = []
  for (const row of ends) {
    if (!row) continue
    const player = players.find((item) => item.id === row.id)
    if (!player) continue
    const notes = [gapSentence(player), keepSentence(player)].filter((note): note is string => Boolean(note))
    rows.push({ id: row.id, title: row.name, meta: `${row.pos} · ${row.club}`, label: row.label, player, notes })
  }
  if (rows.length === 0) return null
  return (
    <>
      <PlayerRoster rows={rows} teams={teams} />
      <p className="text-xs text-muted-foreground">The rank is the whole public list. A price on that list is a Fantasy price, not a fee.</p>
    </>
  )
}

export function AgentsDesk() {
  const { feed } = usePublicList()
  const snap = useStore()
  const board = useBoard()
  const [agent, setAgent] = useState<AgentId>("live")

  useEffect(() => {
    try {
      const stored = localStorage.getItem(KEY)
      if (AGENTS.some((item) => item.id === stored)) setAgent(stored as AgentId)
    } catch {
      /* A blocked store leaves the live reader selected. */
    }
  }, [])

  function choose(id: AgentId) {
    setAgent(id)
    try {
      localStorage.setItem(KEY, id)
    } catch {
      /* The choice still holds for this visit. */
    }
  }

  const roundFixtures = feed?.programme.find((item) => item.name === feed.gameweek)?.fixtures ?? feed?.fixtures ?? []
  const fixture = roundFixtures[0] ?? null
  const table = feed ? programmeTable(feed.programme.flatMap((item) => item.fixtures)) : null
  const liveLine = fixture && table ? fixtureRead(fixture, table) : null
  const scoutLine = squadCall(marketPlayers())
  const reading =
    agent === "live"
      ? liveLine
        ? `${fixture?.home} ${liveLine.mark} ${fixture?.away}. ${liveLine.line}`
        : "The public list has not arrived."
      : agent === "scout"
        ? scoutLine ?? "No season gap in this cut yet."
        : agent === "studio"
          ? `${board.marks.length} player marks, ${board.arrows.length} arrows, and ${board.pressed.length} press marks are on the board.`
          : `${snap.clubName} in ${snap.leagueName}. Manager ${snap.managerName}. Referee ${REFEREES.find((row) => row.id === snap.refereeId)?.name ?? "the desk referee"}. Those two names are fictional.`

  return (
    <DeskFrame
      id="standread-agents-title"
      kicker="Standread Agents"
      title="Choose who reads"
      note="Each agent has one job and one refusal. The reading below is counted from the desk. No agent invents a score, a fee, or a path. The choice is stored on this browser only. These readers use the list already on the desk. They do not open another site, and they do not change your membership."
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {AGENTS.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={agent === item.id}
            onClick={() => choose(item.id)}
            className={
              agent === item.id
                ? "rounded-2xl border border-primary bg-background p-4 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                : "rounded-2xl border border-border/60 bg-background p-4 text-left hover:border-primary/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            }
          >
            <span className="block text-sm font-semibold">{item.name}</span>
            <span className="mt-1 block text-xs text-muted-foreground">{item.charter}</span>
          </button>
        ))}
      </div>
      <div className="rounded-2xl border border-border bg-background p-4">
        <Label>Selected reading</Label>
        <p className="mt-2 text-sm" role="status">
          {reading}
        </p>
        {agent === "live" ? (
          <MatchList fixtures={roundFixtures} teams={feed?.teams ?? []} table={table} scroll />
        ) : null}
        {agent === "scout" ? <ScoutMarks teams={feed?.teams ?? []} /> : null}
        {agent === "studio" ? (
          <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl border border-border px-2 py-2">
              <dt className="text-[11px] text-muted-foreground">Player marks</dt>
              <dd className="font-mono text-lg tabular-nums">{board.marks.length}</dd>
            </div>
            <div className="rounded-xl border border-border px-2 py-2">
              <dt className="text-[11px] text-muted-foreground">Arrows</dt>
              <dd className="font-mono text-lg tabular-nums">{board.arrows.length}</dd>
            </div>
            <div className="rounded-xl border border-border px-2 py-2">
              <dt className="text-[11px] text-muted-foreground">Press marks</dt>
              <dd className="font-mono text-lg tabular-nums">{board.pressed.length}</dd>
            </div>
          </dl>
        ) : null}
        {agent === "pro" ? (
          <p className="mt-3 text-xs text-muted-foreground">The manager and the referee are fictional. This seat does not grant a membership.</p>
        ) : null}
      </div>
    </DeskFrame>
  )
}
