"use client"

import { useState } from "react"
import { readingActions, teamByShort } from "@/lib/league/badge"
import { fixtureRead, fixtureStatus, programmeTable } from "@/lib/family/read"
import type { FeedFixture, FeedTeam } from "@/lib/league/live"
import type { SideRecord } from "@/lib/league/ledger"
import { marketPlayers } from "@/lib/league/squad"
import { ClubMark } from "./club-mark"
import { ReadingPopup } from "./reading-popup"
import { useReading } from "./use-reading"

function kickoffLabel(iso: string): string | null {
  const time = Date.parse(iso)
  if (!Number.isFinite(time)) return null
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(time))
}

function Portrait({ name, photo }: { name: string; photo: string | null }) {
  const [failed, setFailed] = useState(false)
  const letters = name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase()
  return (
    <span className="relative grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-full border border-border bg-card text-[10px] font-semibold">
      <span aria-hidden="true">{letters || "?"}</span>
      {photo && !failed ? (
        <img src={photo} alt="" width={40} height={40} className="absolute inset-0 h-full w-full object-cover object-top" onError={() => setFailed(true)} />
      ) : null}
    </span>
  )
}

function MatchBody({ fixture, teams, table }: { fixture: FeedFixture; teams: readonly FeedTeam[]; table: Map<string, SideRecord> }) {
  const read = fixtureRead(fixture, table)
  const home = teamByShort(teams, fixture.home)
  const away = teamByShort(teams, fixture.away)
  const kickoff = kickoffLabel(fixture.kickoff)
  const actions = readingActions(fixture.actions, (element) => {
    const player = marketPlayers().find((item) => item.id === `fpl-${element}`)
    return player ? { name: player.name, photo: player.photo } : null
  })
  const missing = [home, away].filter((club) => !club.badge)
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="flex min-w-0 items-center gap-2">
          <ClubMark name={home.name} badge={home.badge} letters={home.short} size={40} />
          <span className="text-sm font-medium leading-tight">{home.name}</span>
        </span>
        <span className="font-mono text-lg tabular-nums">{read.mark}</span>
        <span className="flex min-w-0 items-center gap-2">
          <span className="text-sm font-medium leading-tight">{away.name}</span>
          <ClubMark name={away.name} badge={away.badge} letters={away.short} size={40} />
        </span>
      </div>
      <p className="font-mono text-xs text-muted-foreground">{read.clock}</p>
      <p className="text-sm">{read.line}</p>
      {kickoff ? <p className="text-xs text-muted-foreground">Kickoff {kickoff}.</p> : null}
      {missing.length > 0 ? (
        <p className="text-xs text-muted-foreground">The list did not publish an emblem for {missing.map((club) => club.name).join(" and ")}.</p>
      ) : null}
      {actions.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {actions.map((action) => (
            <li key={action.key} className="flex items-center gap-2 text-sm">
              <Portrait name={action.name} photo={action.photo} />
              <span className="min-w-0">
                <span className="capitalize">{action.label}</span>
                <span className="text-muted-foreground"> · {action.name} · {action.side === "home" ? home.name : away.name}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">
          {fixture.started || fixture.finished
            ? "The list has not published a player event for this match."
            : "Kickoff has not arrived. There is no published player event yet."}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        The list names the player and the action. It does not name the minute. This list does not send where a player ran, or a ball path.
      </p>
    </div>
  )
}

export function MatchList({
  fixtures,
  teams,
  table,
  scroll = false,
}: {
  fixtures: readonly FeedFixture[]
  teams: readonly FeedTeam[]
  table: Map<string, SideRecord> | null
  scroll?: boolean
}) {
  const reading = useReading<number>()
  const standings = table ?? programmeTable([])
  const openFixture = fixtures.find((fixture) => fixture.id === reading.open) ?? null
  const openRead = openFixture ? fixtureRead(openFixture, standings) : null

  return (
    <>
      <ul className={scroll ? "mt-3 flex max-h-[28rem] flex-col gap-2 overflow-auto" : "flex flex-col gap-2"}>
        {fixtures.map((fixture) => {
          const read = fixtureRead(fixture, standings)
          const home = teamByShort(teams, fixture.home)
          const away = teamByShort(teams, fixture.away)
          const hot = reading.open === fixture.id
          return (
            <li key={fixture.id}>
              <button
                ref={(node) => reading.setAnchor(fixture.id, node)}
                type="button"
                aria-expanded={hot}
                aria-controls={hot ? `match-${fixture.id}` : undefined}
                aria-label={`${home.name} versus ${away.name}, ${read.mark}, ${read.clock}`}
                onMouseEnter={() => reading.enter(fixture.id)}
                onMouseLeave={reading.leave}
                onClick={() => reading.toggle(fixture.id)}
                className={
                  hot
                    ? "w-full rounded-2xl border border-primary bg-background px-3 py-2.5 text-left ring-1 ring-primary/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                    : "w-full rounded-2xl border border-border/60 bg-background px-3 py-2.5 text-left hover:border-primary/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                }
              >
                <span className="flex flex-wrap items-center gap-2">
                  <ClubMark name={home.name} badge={home.badge} letters={home.short} />
                  <span className="text-sm font-medium">{fixture.home}</span>
                  <span className="font-mono text-sm tabular-nums">{read.mark}</span>
                  <span className="text-sm font-medium">{fixture.away}</span>
                  <ClubMark name={away.name} badge={away.badge} letters={away.short} />
                </span>
                <span className="mt-1 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <span className="text-xs text-muted-foreground">{fixtureStatus(read.kind)}</span>
                  <span className="font-mono text-[11px] text-muted-foreground">{read.clock}</span>
                </span>
              </button>
            </li>
          )
        })}
        {fixtures.length === 0 ? <li className="text-xs text-muted-foreground">The programme appears when the public fixture list answers.</li> : null}
      </ul>
      {openFixture && openRead ? (
        <ReadingPopup
          open
          anchor={reading.anchor}
          pinned={reading.pinned}
          label={`${teamByShort(teams, openFixture.home).name} versus ${teamByShort(teams, openFixture.away).name}`}
          panelRef={reading.setPanel}
          onClose={reading.close}
          onEnter={() => reading.enter(openFixture.id)}
          onLeave={reading.leave}
        >
          <div id={`match-${openFixture.id}`}>
            <MatchBody fixture={openFixture} teams={teams} table={standings} />
          </div>
        </ReadingPopup>
      ) : null}
    </>
  )
}
