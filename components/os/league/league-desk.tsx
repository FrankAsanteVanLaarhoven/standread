"use client"

import { useEffect, useState } from "react"
import { MANAGERS, REFEREES } from "@/lib/league/match"
import { clockLabel, scoreMark } from "@/lib/league/replay"
import { hypothesisLine, hypothesise, tableFromResults } from "@/lib/league/ledger"
import { loadPremierLeague, refreshProgramme } from "@/lib/league/live"
import { BUDGET, SEASON_BEFORE, formatPrice, ownedCost, sidePoints } from "@/lib/league/squad"
import { store, useStore } from "@/lib/league/store"
import { Glass, Label, NeonButton } from "../ui"
import { LeagueGap } from "./league-gap"
import { LeagueKick } from "./league-kick"
import { LeagueMarket } from "./league-market"
import { LeaguePitch } from "./league-pitch"
import { LeagueTactics } from "./league-tactics"
import { useFeed } from "./use-feed"

type Desk = "pitch" | "tactics" | "market" | "kick" | "gap"

const TABS: { id: Desk; label: string }[] = [
  { id: "pitch", label: "Pitch" },
  { id: "tactics", label: "Tactics" },
  { id: "market", label: "Market" },
  { id: "kick", label: "Kick" },
  { id: "gap", label: "Gap" },
]

export function LeagueDesk({ active = true }: { active?: boolean }) {
  const snap = useStore()
  const feed = useFeed()
  const [desk, setDesk] = useState<Desk>("pitch")
  const [busy, setBusy] = useState(true)
  const [updating, setUpdating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [round, setRound] = useState<number | null>(null)
  const [mounted, setMounted] = useState(false)
  const gw = sidePoints(snap.xiIds, snap.captainId, snap.points)
  const bank = BUDGET - ownedCost(snap.squadIds, snap.loans)
  const programme = feed?.programme ?? []
  const currentRound = programme.find((item) => item.name === feed?.gameweek) ?? programme[0] ?? null
  const shown = programme.find((item) => item.event === round) ?? currentRound
  const table = feed ? tableFromResults(feed.programme.flatMap((item) => item.fixtures)) : null

  useEffect(() => {
    setMounted(true)
    const apply = () => {
      document.title = "Standread — Night League"
    }
    apply()
    const id = window.setTimeout(apply, 50)
    return () => window.clearTimeout(id)
  }, [])

  useEffect(() => {
    let alive = true
    setBusy(true)
    loadPremierLeague()
      .then((result) => {
        if (!alive) return
        store.adoptLiveSquad(result.squadIds)
        setError(null)
      })
      .catch(() => {
        if (!alive) return
        setError("The Premier League feed did not answer. Night League still plays. Try again.")
      })
      .finally(() => {
        if (alive) setBusy(false)
      })
    return () => {
      alive = false
    }
  }, [attempt])

  async function updateScores() {
    setUpdating(true)
    try {
      await refreshProgramme()
      setError(null)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The fixture list did not answer. Try again in a minute.")
    } finally {
      setUpdating(false)
    }
  }

  if (!mounted) {
    return (
      <section aria-labelledby="night-league-title">
        <h1 id="night-league-title" className="text-2xl font-semibold tracking-tight">
          Night League
        </h1>
        <p className="mt-2 text-sm" role="status">
          Opening Night League…
        </p>
      </section>
    )
  }

  return (
    <section className="flex flex-col gap-3" aria-labelledby="night-league-title">
      <Glass className="flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <Label>Standread</Label>
            <h1 id="night-league-title" className="text-2xl font-semibold tracking-tight">
              {snap.leagueName}
            </h1>
            <p className="mt-1 max-w-xl text-xs text-muted-foreground">
              {feed?.note ?? "Premier League prices and gameweek points are the public Fantasy feed. Standread is not the league."} The analyst stadium stays in Reality Engine.
            </p>
          </div>
          <div className="flex flex-wrap gap-4 text-sm">
            <span>
              <Label>GW points</Label>
              <strong className="mt-1 block font-mono text-lg">{gw}</strong>
            </span>
            <span>
              <Label>Season</Label>
              <strong className="mt-1 block font-mono text-lg">{SEASON_BEFORE + gw}</strong>
            </span>
            <span>
              <Label>Bank</Label>
              <strong className="mt-1 block font-mono text-lg">{formatPrice(bank)}</strong>
            </span>
          </div>
        </div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <label className="flex flex-col gap-1 text-xs">
            <Label>Club</Label>
            <input
              aria-label="Club name"
              defaultValue={snap.clubName}
              key={snap.clubName}
              onBlur={(event) => store.setClubName(event.target.value)}
              className="rounded-xl border border-border bg-input/40 px-3 py-2 text-sm"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <Label>League</Label>
            <input
              aria-label="League name"
              defaultValue={snap.leagueName}
              key={snap.leagueName}
              onBlur={(event) => store.setLeagueName(event.target.value)}
              className="rounded-xl border border-border bg-input/40 px-3 py-2 text-sm"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <Label>Manager</Label>
            <select aria-label="Manager" value={snap.managerId} onChange={(event) => store.setManager(event.target.value)} className="rounded-xl border border-border bg-input/40 px-3 py-2 text-sm">
              {MANAGERS.map((manager) => (
                <option key={manager.id} value={manager.id}>
                  {manager.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <Label>Referee</Label>
            <select aria-label="Referee" value={snap.refereeId} onChange={(event) => store.setReferee(event.target.value)} className="rounded-xl border border-border bg-input/40 px-3 py-2 text-sm">
              {REFEREES.map((referee) => (
                <option key={referee.id} value={referee.id}>
                  {referee.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="text-[11px] text-muted-foreground">Managers and referees on this desk are fictional. They are not the people who work a real match.</p>
        {busy ? (
          <p className="text-sm" role="status" aria-busy="true">
            Loading the public Fantasy list…
          </p>
        ) : null}
        {error ? (
          <p className="text-sm" role="status">
            {error}{" "}
            <button type="button" className="underline" onClick={() => setAttempt((value) => value + 1)}>
              Try again
            </button>
          </p>
        ) : null}
      </Glass>

      <Glass className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <Label>Public list</Label>
            <h2 className="text-sm font-semibold">{feed ? `${feed.season || "Season"} · ${feed.gameweek}` : "Scores"}</h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {programme.length > 0 ? (
              <label className="text-xs">
                <span className="sr-only">Round</span>
                <select
                  aria-label="Round"
                  value={shown?.event ?? ""}
                  onChange={(event) => setRound(Number(event.target.value))}
                  className="rounded-xl border border-border bg-input/40 px-3 py-2 text-sm"
                >
                  {programme.map((item) => (
                    <option key={item.event} value={item.event}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <NeonButton type="button" variant="outline" onClick={() => void updateScores()} disabled={updating || !feed} aria-busy={updating}>
              {updating ? "Updating matches…" : "Update matches"}
            </NeonButton>
          </div>
        </div>
        <ul className="mt-3 grid max-h-40 gap-1 overflow-auto sm:grid-cols-2">
          {(shown?.fixtures ?? []).map((fixture) => {
            const live = fixture.started
            const call = !live && table ? hypothesise(fixture.home, fixture.away, table) : null
            return (
              <li key={fixture.id} className="rounded-xl border border-border px-3 py-2 text-sm">
                <span>
                  {fixture.home} {scoreMark(fixture.homeScore, fixture.awayScore, fixture.started, fixture.finished)} {fixture.away}
                </span>
                <span className="mt-0.5 block text-[11px] text-muted-foreground">{clockLabel(fixture.minutes, fixture.started, fixture.finished)}</span>
                {call ? (
                  <span className="mt-0.5 block text-[11px] text-muted-foreground">
                    Hypothesis {call.homeGoals.toFixed(2)}–{call.awayGoals.toFixed(2)} · {hypothesisLine(call)}
                  </span>
                ) : null}
              </li>
            )
          })}
          {!shown ? <li className="text-xs text-muted-foreground">The programme appears when the public fixture list answers.</li> : null}
        </ul>
        <p className="mt-2 text-[11px] text-muted-foreground">
          A score is shown when the list has published one. Home, draw and away appear only before kickoff. They are a hypothesis from results so far, not a bookmaker’s odds. Update matches reads the fixture list again and leaves your squad as it is.
        </p>
      </Glass>

      <nav className="flex flex-wrap gap-2" aria-label="Night League">
        {TABS.map((tab) => (
          <NeonButton key={tab.id} type="button" variant={desk === tab.id ? "solid" : "outline"} aria-pressed={desk === tab.id} onClick={() => setDesk(tab.id)}>
            {tab.label}
          </NeonButton>
        ))}
      </nav>

      {desk === "pitch" ? <LeaguePitch active={active} /> : null}
      {desk === "tactics" ? <LeagueTactics /> : null}
      {desk === "market" ? <LeagueMarket /> : null}
      {desk === "kick" ? <LeagueKick active={active && desk === "kick"} /> : null}
      {desk === "gap" ? <LeagueGap /> : null}
    </section>
  )
}
