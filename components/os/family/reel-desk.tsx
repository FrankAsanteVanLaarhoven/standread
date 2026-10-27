"use client"

import { useEffect, useMemo, useState } from "react"
import { gapSentence } from "@/lib/league/read"
import { formatPrice, marketPlayers, playerById, type Player } from "@/lib/league/squad"
import { NeonButton } from "../ui"
import { LeagueFace } from "../league/league-face"
import { DeskFrame } from "./desk-frame"
import { usePublicList } from "./use-public-list"

const KEY = "standread.scout.v1"

function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    if (char === "&") return "&amp;"
    if (char === "<") return "&lt;"
    if (char === ">") return "&gt;"
    if (char === '"') return "&quot;"
    return "&apos;"
  })
}

function cardFile(player: Player, line: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350">
  <rect width="1080" height="1350" fill="#0a0b10"/>
  <rect x="72" y="72" width="936" height="1206" rx="40" fill="#12141c" stroke="${escapeXml(player.primary)}" stroke-width="8"/>
  <text x="120" y="180" fill="${escapeXml(player.primary)}" font-family="ui-sans-serif, system-ui" font-size="28" letter-spacing="6">STANDREAD REEL</text>
  <text x="120" y="420" fill="#f4f4f5" font-family="ui-sans-serif, system-ui" font-size="72">${escapeXml(player.name)}</text>
  <text x="120" y="500" fill="#a1a1aa" font-family="ui-sans-serif, system-ui" font-size="36">${escapeXml(player.pos)} · ${escapeXml(player.club)}</text>
  <text x="120" y="640" fill="#f4f4f5" font-family="ui-monospace, monospace" font-size="64">${escapeXml(formatPrice(player.price))}</text>
  <text x="120" y="700" fill="#a1a1aa" font-family="ui-sans-serif, system-ui" font-size="24">Public Fantasy price. Not a transfer fee.</text>
  <text x="120" y="860" fill="#e4e4e7" font-family="ui-sans-serif, system-ui" font-size="32">${escapeXml(line)}</text>
</svg>`
}

function download(player: Player, line: string) {
  const blob = new Blob([cardFile(player, line)], { type: "image/svg+xml" })
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = `standread-${player.id}.svg`
  link.click()
  URL.revokeObjectURL(url)
}

export function ReelDesk() {
  usePublicList()
  const [ids, setIds] = useState<string[]>([])
  const [index, setIndex] = useState(0)
  const [note, setNote] = useState<string | null>(null)
  const players = marketPlayers()

  useEffect(() => {
    try {
      const raw = localStorage.getItem(KEY)
      const parsed = raw ? (JSON.parse(raw) as unknown) : []
      setIds(Array.isArray(parsed) ? parsed.filter((id) => typeof id === "string") : [])
    } catch {
      setIds([])
    }
  }, [])

  const reel = useMemo(() => {
    const fromList = ids
      .map((id) => {
        try {
          return playerById(id)
        } catch {
          return null
        }
      })
      .filter((player): player is Player => !!player)
    if (fromList.length > 0) return fromList
    return players.slice(0, 12)
  }, [ids, players])
  const player = reel[Math.min(index, Math.max(reel.length - 1, 0))] ?? null
  const line = player ? gapSentence(player) ?? "No season gap yet." : ""

  async function copyLine() {
    if (!player) return
    const text = `${player.name}, ${player.club}. Fantasy price ${formatPrice(player.price)}. ${line}`
    try {
      await navigator.clipboard.writeText(text)
      setNote("Copied the card line.")
    } catch {
      setNote("The browser did not copy the line. Select it from the card.")
    }
  }

  return (
    <DeskFrame
      id="standread-reel-title"
      kicker="Standread Reel"
      title="Player card"
      note="The card on screen can show the public portrait. The downloaded file uses the shirt colour instead, because that portrait is served by the league list and is not packed into the file. This is not match footage."
    >
      {player ? (
        <div className="mx-auto flex w-full max-w-md flex-col gap-4 rounded-2xl border border-border/60 bg-card p-6">
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-primary">Standread Reel</p>
          <LeagueFace name={player.name} photo={player.photo} primary={player.primary} />
          <div>
            <h2 className="text-2xl font-semibold">{player.name}</h2>
            <p className="text-sm text-muted-foreground">
              {player.pos} · {player.club}
            </p>
          </div>
          <p className="font-mono text-3xl">{formatPrice(player.price)}</p>
          <p className="text-sm text-muted-foreground">{line}</p>
          <p className="text-xs text-muted-foreground">Public Fantasy price. Not a transfer fee.</p>
        </div>
      ) : (
        <p className="text-sm" role="status">
          No player is on the desk yet.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <NeonButton type="button" variant="outline" onClick={() => setIndex((value) => (reel.length ? (value - 1 + reel.length) % reel.length : 0))} disabled={!player}>
          Previous card
        </NeonButton>
        <NeonButton type="button" variant="outline" onClick={() => setIndex((value) => (reel.length ? (value + 1) % reel.length : 0))} disabled={!player}>
          Next card
        </NeonButton>
        <NeonButton type="button" onClick={() => player && download(player, line)} disabled={!player}>
          Download card
        </NeonButton>
        <NeonButton type="button" variant="ghost" onClick={() => void copyLine()} disabled={!player}>
          Copy line
        </NeonButton>
      </div>
      {note ? (
        <p className="text-sm" role="status">
          {note}
        </p>
      ) : null}
      <p className="text-xs text-muted-foreground">
        {ids.length > 0 ? "Stepping through the Scout shortlist." : "Scout has no shortlist yet, so this reel uses the squad on the desk."} Card {reel.length ? Math.min(index, reel.length - 1) + 1 : 0} of {reel.length}.
      </p>
    </DeskFrame>
  )
}
