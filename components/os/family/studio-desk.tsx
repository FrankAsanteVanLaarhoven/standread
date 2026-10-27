"use client"

import { useState } from "react"
import { useBoard } from "@/lib/league/board"
import { fixtureRead, programmeTable } from "@/lib/family/read"
import { NeonButton } from "../ui"
import { LeagueTactics } from "../league/league-tactics"
import { DeskFrame } from "./desk-frame"
import { usePublicList } from "./use-public-list"

export function StudioDesk() {
  const { feed, error, busy, update } = usePublicList()
  const board = useBoard()
  const [fixtureId, setFixtureId] = useState<number | null>(null)
  const [lower, setLower] = useState("Night League. Marks are placed. The feed sends no ball path.")
  const [note, setNote] = useState<string | null>(null)
  const fixtures = feed?.programme.find((item) => item.name === feed.gameweek)?.fixtures ?? feed?.fixtures ?? []
  const fixture = fixtures.find((item) => item.id === fixtureId) ?? fixtures[0] ?? null
  const table = feed ? programmeTable(feed.programme.flatMap((item) => item.fixtures)) : null
  const read = fixture && table ? fixtureRead(fixture, table) : null

  async function copyBoard() {
    const score = fixture && read ? `${fixture.home} ${read.mark} ${fixture.away}. ${read.line}` : "No fixture selected."
    const text = `${score}\n${board.marks.length} marks, ${board.arrows.length} arrows.\n${lower}`
    try {
      await navigator.clipboard.writeText(text)
      setNote("Copied the board rundown.")
    } catch {
      setNote("The browser did not copy the rundown.")
    }
  }

  return (
    <DeskFrame
      id="standread-studio-title"
      kicker="Standread Studio"
      title="Tactics board"
      note="The board places players, passes, runs, and press marks. Numbers and shape use those marks. The feed does not send a shot map or a ball path."
    >
      <div className="flex flex-col gap-3 rounded-2xl border border-border/60 bg-card p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs">
            <span className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Score bug</span>
            <select
              aria-label="Fixture for the score bug"
              value={fixture?.id ?? ""}
              onChange={(event) => setFixtureId(Number(event.target.value))}
              className="rounded-xl border border-border bg-input/40 px-3 py-2 text-sm"
            >
              {fixtures.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.home} v {item.away}
                </option>
              ))}
            </select>
          </label>
          <p className="font-mono text-lg">
            {fixture && read ? `${fixture.home} ${read.mark} ${fixture.away}` : "v"}
          </p>
        </div>
        <p className="text-xs text-muted-foreground">{read?.line ?? "The public list has not arrived."}</p>
        <label className="flex flex-col gap-1 text-xs">
          <span className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Lower third</span>
          <input
            aria-label="Lower third"
            value={lower}
            onChange={(event) => setLower(event.target.value)}
            className="rounded-xl border border-border bg-input/40 px-3 py-2 text-sm"
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <NeonButton type="button" variant="outline" onClick={() => void update()} disabled={busy}>
            {busy ? "Updating matches…" : "Update matches"}
          </NeonButton>
          <NeonButton type="button" variant="outline" onClick={() => void copyBoard()}>
            Copy rundown
          </NeonButton>
        </div>
        {error ? (
          <p className="text-sm" role="alert">
            {error}
          </p>
        ) : null}
        {note ? (
          <p className="text-sm" role="status">
            {note}
          </p>
        ) : null}
      </div>
      <LeagueTactics />
    </DeskFrame>
  )
}
