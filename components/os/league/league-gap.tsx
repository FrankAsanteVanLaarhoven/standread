"use client"

import { useState } from "react"
import { LENS_NOTE, gapSentence, keepSentence, rankRead, squadCall, type Lens } from "@/lib/league/read"
import { SEASON_BEFORE, playerById, sidePoints, table } from "@/lib/league/squad"
import { store, useStore } from "@/lib/league/store"
import { Glass, Label, NeonButton } from "../ui"

const LENSES: Exclude<Lens, "off">[] = ["gap", "threat", "creativity", "influence", "form"]

export function LeagueGap() {
  const snap = useStore()
  const [lens, setLens] = useState<Exclude<Lens, "off">>("gap")
  const players = snap.squadIds.map((id) => playerById(id))
  const rows = rankRead(players, lens)
  const call = squadCall(players)
  const gw = sidePoints(snap.xiIds, snap.captainId, snap.points)
  const standings = table(SEASON_BEFORE + gw, snap.rivals, snap.clubName)

  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_320px]">
      <Glass className="p-4">
        <Label>Season gap</Label>
        <h2 className="mt-1 text-lg font-semibold">Where the season count sits against the chances</h2>
        <p className="mt-2 text-sm text-muted-foreground">{LENS_NOTE[lens]}</p>
        {call ? (
          <p className="mt-3 text-sm" role="status">
            {call}
          </p>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">The gap starts once a player has 180 minutes and the list sends expected goals.</p>
        )}
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Season lens">
          {LENSES.map((id) => (
            <NeonButton key={id} type="button" variant={lens === id ? "solid" : "outline"} aria-pressed={lens === id} onClick={() => setLens(id)}>
              {id[0].toUpperCase() + id.slice(1)}
            </NeonButton>
          ))}
        </div>
        <ol className="mt-4 flex flex-col gap-2">
          {rows.map((row, index) => {
            const player = playerById(row.id)
            const onPitch = snap.xiIds.includes(row.id)
            return (
              <li key={row.id} className="rounded-xl border border-border px-3 py-2">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-sm">
                    {index + 1}. {row.name}
                    <span className="text-muted-foreground"> · {row.pos} · {row.club}</span>
                  </span>
                  <span className="font-mono text-sm text-primary">{row.label}</span>
                </div>
                {lens === "gap" ? <p className="mt-1 text-xs text-muted-foreground">{gapSentence(player)}</p> : null}
                {lens === "gap" && keepSentence(player) ? <p className="text-xs text-muted-foreground">{keepSentence(player)}</p> : null}
                {!onPitch ? <p className="text-xs text-muted-foreground">{row.name} is in the squad and not on the board.</p> : null}
              </li>
            )
          })}
        </ol>
      </Glass>
      <Glass className="flex flex-col gap-3 p-4">
        <div>
          <Label>{snap.leagueName}</Label>
          <h2 className="mt-1 text-lg font-semibold">The table</h2>
          <p className="mt-1 text-xs text-muted-foreground">The other sides are the names you keep. Only your kick moves your points.</p>
        </div>
        <ol className="flex flex-col gap-2">
          {standings.map((row, index) => (
            <li key={`${row.name}-${index}`} className="flex items-center justify-between rounded-xl border border-border px-3 py-2 text-sm">
              <span>
                {index + 1}. {row.name}
              </span>
              <span className="font-mono">{row.points}</span>
            </li>
          ))}
        </ol>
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
