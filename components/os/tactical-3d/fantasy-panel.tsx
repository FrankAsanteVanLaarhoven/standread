"use client"

import { cn } from "@/lib/utils"
import { Check, Save, Trash2, User } from "lucide-react"
import { useState } from "react"
import {
  type FantasyConfig,
  type Kit,
  KIT_PRESETS,
  PITCH_THEMES,
  type SavedSquad,
} from "@/lib/tactical/fantasy"
import { Label, Mono } from "../ui"

export interface SelectedPlayer {
  playerId: string
  name: string
  number: number
  team: "home" | "away"
  rating?: number
}

export function FantasyPanel({
  config,
  onChange,
  selected,
  onOverride,
  squads,
  onSaveSquad,
  onLoadSquad,
  onDeleteSquad,
  onReset,
  portraitsOnPitch = true,
}: {
  config: FantasyConfig
  onChange: (next: FantasyConfig) => void
  selected: SelectedPlayer | null
  onOverride: (playerId: string, patch: { name?: string; number?: number; rating?: number }) => void
  squads: SavedSquad[]
  onSaveSquad: (name: string) => void
  onLoadSquad: (squad: SavedSquad) => void
  onDeleteSquad: (id: string) => void
  onReset: () => void
  /** False when none of the players on the pitch have a published portrait. */
  portraitsOnPitch?: boolean
}) {
  const [squadName, setSquadName] = useState("")

  return (
    <div className="flex w-full flex-col gap-4 overflow-y-auto p-3 text-foreground">
      {portraitsOnPitch ? null : (
        <p className="text-[11px] leading-snug text-muted-foreground">
          The players on the pitch have no published portrait. The shirts stay numbers.
        </p>
      )}
      {/* Pitch theme */}
      <section>
        <Label>Pitch theme</Label>
        <div className="mt-1.5 grid grid-cols-2 gap-1.5">
          {PITCH_THEMES.map((t) => (
            <button
              key={t.id}
              onClick={() => onChange({ ...config, themeId: t.id })}
              className={cn(
                "flex items-center gap-2 rounded-lg border px-2 py-1.5 text-left text-[11px] transition-colors",
                config.themeId === t.id
                  ? "border-primary/60 bg-primary/10 text-foreground"
                  : "border-border text-muted-foreground hover:border-primary/40",
              )}
            >
              <span className="h-3.5 w-3.5 rounded-full border border-white/20" style={{ background: t.grass }} />
              {t.label}
            </button>
          ))}
        </div>
      </section>

      {/* Kits */}
      <section>
        <Label>Kits</Label>
        <KitEditor label="Home" kit={config.homeKit} onChange={(homeKit) => onChange({ ...config, homeKit })} />
        <KitEditor label="Away" kit={config.awayKit} onChange={(awayKit) => onChange({ ...config, awayKit })} />
      </section>

      {/* Ratings toggle */}
      <section className="flex items-center justify-between">
        <Label>Show ratings</Label>
        <button
          onClick={() => onChange({ ...config, showRatings: !config.showRatings })}
          className={cn(
            "relative h-5 w-9 rounded-full transition-colors",
            config.showRatings ? "bg-primary" : "bg-muted",
          )}
          aria-pressed={config.showRatings}
          aria-label="Toggle ratings"
        >
          <span
            className={cn(
              "absolute top-0.5 h-4 w-4 rounded-full bg-background transition-all",
              config.showRatings ? "left-4" : "left-0.5",
            )}
          />
        </button>
      </section>

      {/* Selected player */}
      <section>
        <Label>Selected player</Label>
        {selected ? (
          <div className="mt-1.5 space-y-2 rounded-lg border border-border p-2">
            <div className="flex items-center gap-2">
              <User className="h-3.5 w-3.5 text-primary" />
              <Mono className="text-[10px] uppercase text-muted-foreground">{selected.team}</Mono>
            </div>
            <label className="block">
              <span className="text-[10px] text-muted-foreground">Name</span>
              <input
                value={selected.name}
                onChange={(e) => onOverride(selected.playerId, { name: e.target.value })}
                className="mt-0.5 w-full rounded-md border border-border bg-input px-2 py-1 text-xs outline-none focus:border-primary/60"
              />
            </label>
            <div className="flex gap-2">
              <label className="flex-1">
                <span className="text-[10px] text-muted-foreground">Number</span>
                <input
                  type="number"
                  min={1}
                  max={99}
                  value={selected.number}
                  onChange={(e) => onOverride(selected.playerId, { number: clampInt(e.target.value, 1, 99) })}
                  className="mt-0.5 w-full rounded-md border border-border bg-input px-2 py-1 text-xs outline-none focus:border-primary/60"
                />
              </label>
              <label className="flex-1">
                <span className="text-[10px] text-muted-foreground">Rating {selected.rating ?? 75}</span>
                <input
                  type="range"
                  min={1}
                  max={99}
                  value={selected.rating ?? 75}
                  onChange={(e) => onOverride(selected.playerId, { rating: clampInt(e.target.value, 1, 99) })}
                  className="mt-1.5 w-full accent-primary"
                />
              </label>
            </div>
          </div>
        ) : (
          <p className="mt-1.5 text-[11px] text-muted-foreground">
            Click a player on the pitch to rename, renumber, or rate them.
          </p>
        )}
      </section>

      {/* Squads */}
      <section>
        <Label>Squads</Label>
        <div className="mt-1.5 flex gap-1.5">
          <input
            value={squadName}
            onChange={(e) => setSquadName(e.target.value)}
            placeholder="Squad name"
            className="min-w-0 flex-1 rounded-md border border-border bg-input px-2 py-1 text-xs outline-none focus:border-primary/60"
          />
          <button
            onClick={() => {
              onSaveSquad(squadName)
              setSquadName("")
            }}
            className="flex items-center gap-1 rounded-md border border-primary/50 bg-primary/15 px-2 py-1 text-[11px] text-primary"
          >
            <Save className="h-3 w-3" /> Save
          </button>
        </div>
        {squads.length > 0 && (
          <ul className="mt-1.5 space-y-1">
            {squads.map((s) => (
              <li key={s.id} className="flex items-center justify-between rounded-md border border-border px-2 py-1">
                <button onClick={() => onLoadSquad(s)} className="flex items-center gap-1.5 text-[11px] hover:text-primary">
                  <Check className="h-3 w-3 opacity-50" />
                  {s.name}
                </button>
                <button onClick={() => onDeleteSquad(s.id)} aria-label="Delete squad" className="text-muted-foreground hover:text-destructive">
                  <Trash2 className="h-3 w-3" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <button
        onClick={onReset}
        className="rounded-md border border-border px-2 py-1.5 text-[11px] text-muted-foreground hover:border-primary/40 hover:text-foreground"
      >
        Reset customization
      </button>
    </div>
  )
}

function KitEditor({ label, kit, onChange }: { label: string; kit: Kit; onChange: (kit: Kit) => void }) {
  return (
    <div className="mt-1.5 rounded-lg border border-border p-2">
      <div className="flex items-center justify-between">
        <Mono className="text-[10px] uppercase text-muted-foreground">{label}</Mono>
        <div className="flex gap-1">
          <Swatch value={kit.primary} onChange={(primary) => onChange({ ...kit, primary })} title="Primary" />
          <Swatch value={kit.secondary} onChange={(secondary) => onChange({ ...kit, secondary })} title="Trim" />
          <Swatch value={kit.print} onChange={(print) => onChange({ ...kit, print })} title="Print" />
        </div>
      </div>
      <div className="mt-1.5 flex flex-wrap gap-1">
        {KIT_PRESETS.map((p) => (
          <button
            key={p.name}
            onClick={() => onChange({ ...p })}
            title={p.name}
            className="h-4 w-4 rounded-full border border-white/20"
            style={{ background: `linear-gradient(135deg, ${p.primary} 60%, ${p.secondary} 60%)` }}
          />
        ))}
      </div>
    </div>
  )
}

function Swatch({ value, onChange, title }: { value: string; onChange: (v: string) => void; title: string }) {
  return (
    <label title={title} className="relative h-5 w-5 cursor-pointer overflow-hidden rounded border border-white/20">
      <span className="block h-full w-full" style={{ background: value }} />
      <input
        type="color"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="absolute inset-0 cursor-pointer opacity-0"
      />
    </label>
  )
}

function clampInt(v: string, min: number, max: number): number {
  const n = Number.parseInt(v, 10)
  if (Number.isNaN(n)) return min
  return Math.max(min, Math.min(max, n))
}
