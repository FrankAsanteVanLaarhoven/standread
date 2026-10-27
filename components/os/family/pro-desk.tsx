"use client"

import { useState } from "react"
import { MANAGERS, REFEREES } from "@/lib/league/match"
import { squadCall } from "@/lib/league/read"
import { BUDGET, formatPrice, ownedCost, playerById, type Player } from "@/lib/league/squad"
import { store, useStore } from "@/lib/league/store"
import { Label, NeonButton } from "../ui"
import { DeskFrame } from "./desk-frame"

type Seat = "club" | "analyst" | "manager"

function known(id: string): Player | null {
  try {
    return playerById(id)
  } catch {
    return null
  }
}

export function ProDesk({ onOpenInvestigation }: { onOpenInvestigation: () => void }) {
  const snap = useStore()
  const [seat, setSeat] = useState<Seat>("club")
  const bank = BUDGET - ownedCost(snap.squadIds, snap.loans)
  const xi = snap.xiIds.map(known).filter((player): player is Player => !!player)
  const squad = snap.squadIds.map(known).filter((player): player is Player => !!player)

  return (
    <DeskFrame
      id="standread-pro-title"
      kicker="Standread Pro"
      title={snap.clubName}
      note="Three seats on this desk: the club, the analyst, and the player manager. This is not the Professional access tier. Managers and referees here are fictional."
    >
      <div className="flex flex-wrap gap-2">
        <NeonButton type="button" variant={seat === "club" ? "solid" : "outline"} aria-pressed={seat === "club"} onClick={() => setSeat("club")}>
          Club
        </NeonButton>
        <NeonButton type="button" variant={seat === "analyst" ? "solid" : "outline"} aria-pressed={seat === "analyst"} onClick={() => setSeat("analyst")}>
          Analyst
        </NeonButton>
        <NeonButton type="button" variant={seat === "manager" ? "solid" : "outline"} aria-pressed={seat === "manager"} onClick={() => setSeat("manager")}>
          Player manager
        </NeonButton>
      </div>

      {seat === "club" ? (
        <div className="grid gap-3 sm:grid-cols-2">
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
          <p className="text-sm sm:col-span-2">
            Bank {formatPrice(bank)}. Squad {snap.squadIds.length}. The bank is the Night League budget minus the prices on this desk.
          </p>
        </div>
      ) : null}

      {seat === "analyst" ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm" role="status">
            {squadCall(xi) ?? "The season gap needs 180 minutes on the public list."}
          </p>
          <p className="text-xs text-muted-foreground">
            That sentence is a count of goals and assists against expected chances. It is not a scouting grade.
          </p>
          <NeonButton type="button" variant="outline" onClick={onOpenInvestigation}>
            Open Investigation
          </NeonButton>
        </div>
      ) : null}

      {seat === "manager" ? (
        <ul className="flex max-h-[70vh] flex-col gap-2 overflow-y-auto">
          {squad.map((player) => (
            <li key={player.id} className="flex items-center justify-between gap-3 rounded-2xl border border-border/60 bg-card px-3 py-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">
                  {player.name}
                  {player.id === snap.captainId ? " · captain" : ""}
                  {snap.loans[player.id] != null ? " · loan" : ""}
                </p>
                <p className="text-xs text-muted-foreground">
                  {player.pos} · {formatPrice(snap.loans[player.id] ?? player.price)}
                </p>
              </div>
              {snap.xiIds.includes(player.id) && player.id !== snap.captainId ? (
                <NeonButton type="button" variant="outline" onClick={() => store.setCaptain(player.id)}>
                  Captain
                </NeonButton>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </DeskFrame>
  )
}
