"use client"

import { useState } from "react"
import { PlayerRoster, type PlayerRow } from "../family/player-roster"
import { ReadingPopup } from "../family/reading-popup"
import { useReading } from "../family/use-reading"
import { LENS_NOTE, gapSentence, keepSentence, lensCall, rankRead, type Lens } from "@/lib/league/read"
import { SEASON_BEFORE, playerById, sidePoints, table } from "@/lib/league/squad"
import { store, useStore } from "@/lib/league/store"
import { Glass, Label, NeonButton } from "../ui"
import { useFeed } from "./use-feed"

function monogram(name: string): string {
  const parts = name.split(" ").filter(Boolean)
  const letters = (parts.length > 1 ? parts.slice(0, 2) : parts).map((part) => part[0] ?? "").join("")
  return letters.toUpperCase() || "?"
}

const LENSES: Exclude<Lens, "off">[] = ["gap", "threat", "creativity", "influence", "form"]

export function LeagueGap() {
  const snap = useStore()
  const [lens, setLens] = useState<Exclude<Lens, "off">>("gap")
  const players = snap.squadIds.map((id) => playerById(id))
  const rows = rankRead(players, lens)
  const call = lensCall(players, lens)
  const heading =
    lens === "gap"
      ? "Where the season count sits against the chances"
      : lens === "form"
        ? "Form published on the Fantasy list"
        : `${lens[0].toUpperCase() + lens.slice(1)} on the public list`
  const feed = useFeed()
  const sides = useReading<string>()
  const gw = sidePoints(snap.xiIds, snap.captainId, snap.points)
  const standings = table(SEASON_BEFORE + gw, snap.rivals, snap.clubName)
  const roster: PlayerRow[] = rows.map((row, index) => {
    const player = playerById(row.id)
    const notes: string[] = []
    if (lens === "gap") {
      const gap = gapSentence(player)
      const kept = keepSentence(player)
      if (gap) notes.push(gap)
      if (kept) notes.push(kept)
    }
    if (!snap.xiIds.includes(row.id)) notes.push(`${row.name} is in the squad and not on the board.`)
    return {
      id: row.id,
      title: `${index + 1}. ${row.name}`,
      meta: `${row.pos} · ${row.club}`,
      label: row.label,
      player,
      notes,
    }
  })
  const openSide = standings.find((row, index) => `${row.name}-${index}` === sides.open) ?? null

  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_320px]">
      <Glass className="p-4">
        <Label>Season gap</Label>
        <h2 className="mt-1 text-lg font-semibold">{heading}</h2>
        <p className="mt-2 text-sm text-muted-foreground">{LENS_NOTE[lens]}</p>
        {call ? (
          <p className="mt-3 text-sm" role="status">
            {call}
          </p>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">
            {lens === "gap"
              ? "The gap starts once a player has 180 minutes and the list sends expected goals."
              : "This lens has no number for this squad yet."}
          </p>
        )}
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Season lens">
          {LENSES.map((id) => (
            <NeonButton key={id} type="button" variant={lens === id ? "solid" : "outline"} aria-pressed={lens === id} onClick={() => setLens(id)}>
              {id[0].toUpperCase() + id.slice(1)}
            </NeonButton>
          ))}
        </div>
        <PlayerRoster rows={roster} teams={feed?.teams ?? []} />
      </Glass>
      <Glass className="flex flex-col gap-3 p-4">
        <div>
          <Label>{snap.leagueName}</Label>
          <h2 className="mt-1 text-lg font-semibold">The table</h2>
          <p className="mt-1 text-xs text-muted-foreground">The other sides are the names you keep. Only your kick moves your points.</p>
        </div>
        <ol className="flex flex-col gap-2">
          {standings.map((row, index) => {
            const id = `${row.name}-${index}`
            const hot = sides.open === id
            return (
              <li key={id}>
                <button
                  ref={(node) => sides.setAnchor(id, node)}
                  type="button"
                  aria-expanded={hot}
                  aria-label={`${row.name}, ${row.points} points`}
                  onMouseEnter={() => sides.enter(id)}
                  onMouseLeave={sides.leave}
                  onClick={() => sides.toggle(id)}
                  className={
                    hot
                      ? "flex w-full items-center justify-between gap-2 rounded-xl border border-primary bg-background px-3 py-2 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                      : "flex w-full items-center justify-between gap-2 rounded-xl border border-border bg-background px-3 py-2 text-sm hover:border-primary/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  }
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-border font-mono text-[10px]" aria-hidden="true">
                      {monogram(row.name)}
                    </span>
                    <span className="min-w-0 text-left">
                      {index + 1}. {row.name}
                    </span>
                  </span>
                  <span className="shrink-0 font-mono tabular-nums">{row.points}</span>
                </button>
              </li>
            )
          })}
        </ol>
        {openSide ? (
          <ReadingPopup
            open
            anchor={sides.anchor}
            pinned={sides.pinned}
            label={openSide.name}
            panelRef={sides.setPanel}
            onClose={sides.close}
            onEnter={() => sides.enter(`${openSide.name}-${standings.indexOf(openSide)}`)}
            onLeave={sides.leave}
          >
            <p className="font-mono text-lg tabular-nums">{openSide.points}</p>
            <p className="mt-2 text-sm text-muted-foreground">
              {openSide.you
                ? "This is your club on the desk. The points are the season count you started with, plus this gameweek. The mark is not a published club emblem."
                : "This name is on your table. It is not a club on the public list, so there is no emblem."}
            </p>
          </ReadingPopup>
        ) : null}
        <div className="flex flex-col gap-2">
          {snap.rivals.map((rival) => (
            <div key={rival.id} className="flex flex-col gap-2 rounded-xl border border-border p-2">
              <div className="flex gap-2">
                <input
                  aria-label={`Name for ${rival.name}`}
                  defaultValue={rival.name}
                  className="min-w-0 flex-1 rounded-xl border border-border bg-input/40 px-2 py-1.5 text-sm"
                  onBlur={(event) => store.setRival(rival.id, { name: event.target.value })}
                />
                <input
                  aria-label={`Points for ${rival.name}`}
                  defaultValue={rival.points}
                  inputMode="numeric"
                  className="w-16 rounded-xl border border-border bg-input/40 px-2 py-1.5 text-sm"
                  onBlur={(event) => store.setRival(rival.id, { points: Number(event.target.value) })}
                />
              </div>
              <NeonButton type="button" variant="ghost" className="w-full" onClick={() => store.removeRival(rival.id)} aria-label={`Remove ${rival.name}`}>
                Remove {rival.name}
              </NeonButton>
            </div>
          ))}
          <NeonButton type="button" variant="outline" onClick={() => store.addRival()}>
            Add a side
          </NeonButton>
        </div>
        <p className="text-xs text-muted-foreground">Season points on your row are {SEASON_BEFORE} plus this gameweek’s {gw}.</p>
      </Glass>
    </div>
  )
}
