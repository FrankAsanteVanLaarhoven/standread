"use client"

import { useEffect, useMemo, useState } from "react"
import { gapSentence, LENSES, rankRead, squadCall, type Lens } from "@/lib/league/read"
import { formatPrice, marketPlayers, type Player, type Pos } from "@/lib/league/squad"
import { NeonButton } from "../ui"
import { LeagueFace } from "../league/league-face"
import { DeskFrame } from "./desk-frame"
import { usePublicList } from "./use-public-list"

const KEY = "standread.scout.v1"
const POSITIONS: Array<Pos | "ALL"> = ["ALL", "GK", "DEF", "MID", "FWD"]

function readShortlist(): string[] {
  try {
    const raw = localStorage.getItem(KEY)
    const parsed = raw ? (JSON.parse(raw) as unknown) : []
    return Array.isArray(parsed) ? parsed.filter((id) => typeof id === "string") : []
  } catch {
    return []
  }
}

export function ScoutDesk() {
  const { feed, error, busy, update } = usePublicList()
  const [query, setQuery] = useState("")
  const [pos, setPos] = useState<Pos | "ALL">("ALL")
  const [lens, setLens] = useState<Exclude<Lens, "off">>("gap")
  const [picked, setPicked] = useState<string[]>([])

  useEffect(() => {
    setPicked(readShortlist())
  }, [])

  const players = marketPlayers()
  const ranked = useMemo(() => {
    const pool = players.filter((player) => {
      if (pos !== "ALL" && player.pos !== pos) return false
      if (!query.trim()) return true
      const q = query.trim().toLowerCase()
      return player.name.toLowerCase().includes(q) || player.club.toLowerCase().includes(q)
    })
    if (lens === "gap") return rankRead(pool, "gap")
    return rankRead(pool, lens)
  }, [players, pos, query, lens])
  const byId = useMemo(() => new Map(players.map((player) => [player.id, player])), [players])
  const shortlist = picked.map((id) => byId.get(id)).filter((player): player is Player => !!player)
  const call = squadCall(shortlist.length > 0 ? shortlist : ranked.slice(0, 15).map((row) => byId.get(row.id)).filter((player): player is Player => !!player))

  function toggle(id: string) {
    setPicked((current) => {
      const next = current.includes(id) ? current.filter((item) => item !== id) : [...current, id].slice(0, 24)
      localStorage.setItem(KEY, JSON.stringify(next))
      return next
    })
  }

  return (
    <DeskFrame
      id="standread-scout-title"
      kicker="Standread Scout"
      title="The public list, read"
      note="The price is the public Fantasy price. It is not a transfer fee. The gap is goals and assists minus expected goals and expected assists after 180 minutes. It is a season count, not a valuation and not a place on the pitch."
    >
      <div className="flex flex-wrap items-center gap-2">
        <input
          aria-label="Search players"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Name or club"
          className="min-w-0 flex-1 rounded-xl border border-border bg-input/40 px-3 py-2 text-sm"
        />
        <NeonButton type="button" variant="outline" onClick={() => void update()} disabled={busy}>
          {busy ? "Updating…" : "Update list"}
        </NeonButton>
      </div>
      <div className="flex flex-wrap gap-2">
        {POSITIONS.map((item) => (
          <NeonButton key={item} type="button" variant={pos === item ? "solid" : "outline"} onClick={() => setPos(item)}>
            {item === "ALL" ? "All" : item}
          </NeonButton>
        ))}
        {LENSES.filter((item) => item[0] !== "off").map(([id, label]) => (
          <NeonButton key={id} type="button" variant={lens === id ? "solid" : "ghost"} onClick={() => setLens(id)}>
            {label}
          </NeonButton>
        ))}
      </div>
      {error ? (
        <p className="text-sm" role="alert">
          {error}
        </p>
      ) : null}
      <p className="text-sm" role="status">
        {feed ? call ?? "No season gap in this cut yet." : busy ? "Opening the public list…" : "The Night League squad is on the desk until the list answers."}
      </p>
      <ul className="flex max-h-[70vh] flex-col gap-2 overflow-y-auto">
        {ranked.slice(0, 40).map((row) => {
          const player = byId.get(row.id)
          if (!player) return null
          const held = picked.includes(player.id)
          return (
            <li key={row.id} className="flex items-center gap-3 rounded-2xl border border-border/60 bg-card px-3 py-2">
              <LeagueFace name={player.name} photo={player.photo} primary={player.primary} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{player.name}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {player.pos} · {player.club} · {formatPrice(player.price)} · {row.label}
                </p>
                <p className="text-xs text-muted-foreground">{gapSentence(player) ?? "No season gap yet."}</p>
              </div>
              <NeonButton type="button" variant={held ? "solid" : "outline"} onClick={() => toggle(player.id)} aria-pressed={held}>
                {held ? "Shortlisted" : "Shortlist"}
              </NeonButton>
            </li>
          )
        })}
      </ul>
    </DeskFrame>
  )
}
