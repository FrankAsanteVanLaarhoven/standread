"use client"

import { useState } from "react"
import { httpsPhoto, teamByShort } from "@/lib/league/badge"
import type { FeedTeam } from "@/lib/league/live"
import { formatPrice, type Player } from "@/lib/league/squad"
import { ClubMark } from "./club-mark"
import { ReadingPopup } from "./reading-popup"
import { useReading } from "./use-reading"

export type PlayerRow = {
  id: string
  title: string
  meta: string
  label: string
  player: Player
  notes: string[]
}

function countRows(player: Player): { label: string; value: string }[] {
  const rows: { label: string; value: string }[] = []
  if (player.minutes != null) rows.push({ label: "Minutes", value: String(player.minutes) })
  if (player.goals != null) rows.push({ label: "Goals", value: String(player.goals) })
  if (player.assists != null) rows.push({ label: "Assists", value: String(player.assists) })
  if (player.xg != null) rows.push({ label: "Expected goals", value: player.xg.toFixed(2) })
  if (player.xa != null) rows.push({ label: "Expected assists", value: player.xa.toFixed(2) })
  if (player.xgc != null) rows.push({ label: "Expected goals against", value: player.xgc.toFixed(2) })
  if (player.goalsConceded != null) rows.push({ label: "Goals conceded", value: String(player.goalsConceded) })
  if (player.form) rows.push({ label: "Form", value: player.form })
  if (player.starts != null) rows.push({ label: "Starts", value: String(player.starts) })
  if (player.yellow != null) rows.push({ label: "Yellow cards", value: String(player.yellow) })
  if (player.red != null) rows.push({ label: "Red cards", value: String(player.red) })
  rows.push({ label: "Fantasy price", value: formatPrice(player.price) })
  return rows
}

function Portrait({ name, photo, large = false }: { name: string; photo: string | null; large?: boolean }) {
  const [failed, setFailed] = useState(false)
  const letters = name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase()
  const size = large ? "h-16 w-16 text-sm" : "h-8 w-8 text-[10px]"
  return (
    <span className={`relative grid shrink-0 place-items-center overflow-hidden rounded-full border border-border bg-card font-semibold ${size}`}>
      <span aria-hidden="true">{letters || "?"}</span>
      {photo && !failed ? (
        <img
          src={photo}
          alt=""
          width={large ? 64 : 32}
          height={large ? 64 : 32}
          className="absolute inset-0 h-full w-full object-cover object-top"
          onError={() => setFailed(true)}
        />
      ) : null}
    </span>
  )
}

export function PlayerRoster({ rows, teams }: { rows: readonly PlayerRow[]; teams: readonly FeedTeam[] }) {
  const reading = useReading<string>()
  const open = rows.find((row) => row.id === reading.open) ?? null
  const club = open ? teamByShort(teams, open.player.club) : null
  const photo = open ? httpsPhoto(open.player.photo) : null

  return (
    <>
      <ol className="mt-4 flex flex-col gap-2">
        {rows.map((row) => {
          const side = teamByShort(teams, row.player.club)
          const hot = reading.open === row.id
          return (
            <li key={row.id}>
              <button
                ref={(node) => reading.setAnchor(row.id, node)}
                type="button"
                aria-expanded={hot}
                aria-controls={hot ? `player-${row.id}` : undefined}
                aria-label={`${row.title}, ${row.meta}, ${row.label}`}
                onMouseEnter={() => reading.enter(row.id)}
                onMouseLeave={reading.leave}
                onClick={() => reading.toggle(row.id)}
                className={
                  hot
                    ? "w-full rounded-xl border border-primary bg-background px-3 py-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                    : "w-full rounded-xl border border-border bg-background px-3 py-2 text-left hover:border-primary/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                }
              >
                <span className="flex items-center gap-2">
                  <Portrait name={row.player.name} photo={httpsPhoto(row.player.photo)} />
                  <ClubMark name={side.name} badge={side.badge} letters={side.short} size={22} />
                  <span className="min-w-0 flex-1 text-sm">
                    {row.title}
                    <span className="text-muted-foreground"> · {row.meta}</span>
                  </span>
                  <span className="shrink-0 font-mono text-sm tabular-nums text-primary">{row.label}</span>
                </span>
                {row.notes.map((note) => (
                  <span key={note} className="mt-1 block text-xs text-muted-foreground">
                    {note}
                  </span>
                ))}
              </button>
            </li>
          )
        })}
      </ol>
      {open && club ? (
        <ReadingPopup
          open
          anchor={reading.anchor}
          pinned={reading.pinned}
          label={open.player.name}
          panelRef={reading.setPanel}
          onClose={reading.close}
          onEnter={() => reading.enter(open.id)}
          onLeave={reading.leave}
        >
          <div id={`player-${open.id}`} className="flex flex-col gap-3">
            <div className="flex items-center gap-3">
              <Portrait name={open.player.name} photo={photo} large />
              <div className="min-w-0">
                <p className="text-sm font-medium">
                  {open.player.pos} · {club.name}
                </p>
                <p className="mt-1 flex items-center gap-2 text-sm">
                  <ClubMark name={club.name} badge={club.badge} letters={club.short} size={22} />
                  <span className="font-mono text-primary">{open.label}</span>
                </p>
              </div>
            </div>
            {open.notes.map((note) => (
              <p key={note} className="text-sm text-muted-foreground">
                {note}
              </p>
            ))}
            {!photo ? <p className="text-xs text-muted-foreground">The list did not publish a portrait.</p> : null}
            {!club.badge ? <p className="text-xs text-muted-foreground">The list did not publish an emblem for {club.name}.</p> : null}
            <dl className="grid grid-cols-2 gap-2">
              {countRows(open.player).map((item) => (
                <div key={item.label} className="rounded-xl border border-border px-2 py-1.5">
                  <dt className="text-[11px] text-muted-foreground">{item.label}</dt>
                  <dd className="font-mono text-sm tabular-nums">{item.value}</dd>
                </div>
              ))}
            </dl>
            <p className="text-xs text-muted-foreground">These are season counts on the Fantasy list. A price there is a Fantasy price, not a fee. This list does not send where the player stood.</p>
          </div>
        </ReadingPopup>
      ) : null}
    </>
  )
}
