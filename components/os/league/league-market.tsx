"use client"

import { useMemo, useState } from "react"
import { clubLines } from "@/lib/league/ledger"
import { formatPrice, loanFee, marketPlayers, playerById, type Player, type Pos } from "@/lib/league/squad"
import { store, useStore } from "@/lib/league/store"
import { Glass, Label } from "../ui"
import { LeagueFace } from "./league-face"
import { useFeed } from "./use-feed"

const ORDER: Pos[] = ["GK", "DEF", "MID", "FWD"]

function priceNote(player: Player, loans: Record<string, number>, holds: string[]): string {
  const bits = [player.pos, player.club]
  if (holds.includes(player.id)) bits.push("Hold")
  if (loans[player.id] != null) bits.push("Loan")
  if (Number(player.form) > 0) bits.push(`form ${player.form}`)
  if (player.yellow) bits.push(`${player.yellow}Y`)
  if (player.red) bits.push(`${player.red}R`)
  return bits.join(" · ")
}

export function LeagueMarket() {
  const snap = useStore()
  const feed = useFeed()
  const [outId, setOutId] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [query, setQuery] = useState("")
  const [club, setClub] = useState("All")
  const owned = useMemo(() => new Set(snap.squadIds), [snap.squadIds])
  const clubs = useMemo(() => ["All", ...Array.from(new Set(marketPlayers().map((player) => player.club))).sort()], [snap.squadIds])
  const pool = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return marketPlayers().filter((player) => {
      if (owned.has(player.id)) return false
      if (club !== "All" && player.club !== club) return false
      if (!needle) return true
      return player.name.toLowerCase().includes(needle) || player.club.toLowerCase().includes(needle)
    })
  }, [owned, query, club, snap.squadIds])
  const names = useMemo(() => new Map((feed?.teams ?? []).map((team) => [team.short, team.name])), [feed])
  const clubsOnList = useMemo(() => clubLines(marketPlayers(), names).slice(0, 24), [names, snap.squadIds])
  const yours = ORDER.flatMap((pos) => snap.squadIds.filter((id) => playerById(id).pos === pos))

  function buy(player: Player) {
    if (!outId) {
      setMessage("Choose one of your players first.")
      return
    }
    const leaving = playerById(outId).name
    const error = store.transfer(outId, player.id)
    if (error) {
      setMessage(error)
      return
    }
    setMessage(`In: ${player.name}. Out: ${leaving}.`)
    setOutId(null)
  }

  function loanIn(player: Player) {
    if (!outId) {
      setMessage("Choose one of your players first.")
      return
    }
    const leaving = playerById(outId).name
    const error = store.loan(outId, player.id)
    if (error) {
      setMessage(error)
      return
    }
    setMessage(`Loan: ${player.name} for ${formatPrice(loanFee(player.price))}. Out: ${leaving}.`)
    setOutId(null)
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex min-w-40 flex-1 flex-col gap-1 text-xs">
          <Label>Search</Label>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Name or club"
            className="rounded-xl border border-border bg-input/40 px-3 py-2 text-sm"
          />
        </label>
        <label className="flex min-w-32 flex-col gap-1 text-xs">
          <Label>Club</Label>
          <select value={club} onChange={(event) => setClub(event.target.value)} className="rounded-xl border border-border bg-input/40 px-3 py-2 text-sm">
            {clubs.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
      </div>
      <p className="text-sm text-muted-foreground">Pick one of yours, then buy or loan someone in the same position. The row buys. Loan is the button beside it.</p>
      {message ? (
        <p className="text-sm" role="status">
          {message}
        </p>
      ) : null}
      <div className="grid gap-3 lg:grid-cols-3">
        <Glass className="flex max-h-[60vh] flex-col p-3">
          <h2 className="px-1 text-sm font-semibold">Your 15</h2>
          <ul className="mt-2 flex flex-col gap-1 overflow-auto">
            {yours.map((id) => {
              const player = playerById(id)
              const starting = snap.xiIds.includes(id)
              return (
                <li key={id} className="flex items-stretch gap-1">
                  <button
                    type="button"
                    aria-pressed={outId === id}
                    onClick={() => {
                      setOutId(id)
                      setMessage(null)
                    }}
                    className={`flex min-w-0 flex-1 items-center gap-2 rounded-xl border px-2 py-1.5 text-left text-sm ${outId === id ? "border-primary" : "border-border"}`}
                  >
                    <LeagueFace name={player.name} photo={player.photo} primary={player.primary} />
                    <span className="min-w-0">
                      <span className="block truncate">{player.name}</span>
                      <span className="block truncate text-[11px] text-muted-foreground">{priceNote(player, snap.loans, snap.holds)}</span>
                    </span>
                    <span className="ml-auto font-mono text-xs">{formatPrice(snap.loans[id] ?? player.price)}</span>
                  </button>
                  <button
                    type="button"
                    className="rounded-xl border border-border px-2 text-xs"
                    aria-pressed={snap.holds.includes(id)}
                    onClick={() => {
                      store.hold(id)
                      setMessage(snap.holds.includes(id) ? `${player.name} can leave again.` : `${player.name} is on hold.`)
                    }}
                  >
                    {snap.holds.includes(id) ? "Held" : "Hold"}
                  </button>
                  {starting ? (
                    <button type="button" className="rounded-xl border border-border px-2 text-xs" aria-pressed={snap.captainId === id} onClick={() => store.setCaptain(id)}>
                      {snap.captainId === id ? "C" : "Arm"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="rounded-xl border border-border px-2 text-xs"
                      onClick={() => {
                        const starter =
                          outId && snap.xiIds.includes(outId) && playerById(outId).pos === player.pos
                            ? outId
                            : snap.xiIds.find((slot) => playerById(slot).pos === player.pos)
                        if (!starter) return
                        const error = store.swap(starter, id)
                        setMessage(error ?? `${player.name} starts.`)
                      }}
                    >
                      Start
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        </Glass>
        <Glass className="flex max-h-[60vh] flex-col p-3">
          <h2 className="px-1 text-sm font-semibold">Available</h2>
          <ul className="mt-2 flex flex-col gap-1 overflow-auto">
            {ORDER.flatMap((pos) => pool.filter((player) => player.pos === pos)).map((player) => (
              <li key={player.id} className="flex items-stretch gap-1">
                <button type="button" onClick={() => buy(player)} className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-border px-2 py-1.5 text-left text-sm">
                  <LeagueFace name={player.name} photo={player.photo} primary={player.primary} />
                  <span className="min-w-0">
                    <span className="block truncate">{player.name}</span>
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {player.pos} · {player.club}
                      {player.priced === "guide" ? " · guide price" : ""}
                    </span>
                  </span>
                  <span className="ml-auto font-mono text-xs">{formatPrice(player.price)}</span>
                </button>
                <button type="button" className="rounded-xl border border-border px-2 text-xs" onClick={() => loanIn(player)} aria-label={`Loan ${player.name}`}>
                  Loan
                </button>
              </li>
            ))}
          </ul>
        </Glass>
        <Glass className="flex max-h-[60vh] flex-col p-3">
          <h2 className="px-1 text-sm font-semibold">Club list</h2>
          <p className="px-1 text-[11px] text-muted-foreground">Squad value is the sum of Fantasy prices. Bought and sold count how many managers moved a player. They are not transfer fees.</p>
          <ul className="mt-2 flex flex-col gap-1 overflow-auto text-xs">
            {clubsOnList.map((row) => (
              <li key={row.club} className="flex items-center justify-between gap-2 rounded-lg border border-border px-2 py-1.5">
                <span className="min-w-0 truncate">{row.name}</span>
                <span className="shrink-0 font-mono text-muted-foreground">
                  {formatPrice(row.value)} · {row.goals}g · {row.yellow}Y {row.red}R
                </span>
              </li>
            ))}
            {clubsOnList.length === 0 ? <li className="text-muted-foreground">Club totals appear when the public list answers.</li> : null}
          </ul>
        </Glass>
      </div>
    </div>
  )
}
