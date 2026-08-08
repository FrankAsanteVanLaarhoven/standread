"use client"

import { cn } from "@/lib/utils"
import { type Tier, TIER_ORDER, TIERS } from "@/lib/tiers"
import { Check } from "lucide-react"

export function TierCards({
  selected,
  recommended,
  onSelect,
  current,
}: {
  selected: Tier
  recommended?: Tier
  onSelect: (tier: Tier) => void
  /** The user's current tier (account portal) — shows a "current" marker. */
  current?: Tier
}) {
  return (
    <div className="grid gap-3 md:grid-cols-3">
      {TIER_ORDER.map((id) => {
        const t = TIERS[id]
        const active = selected === id
        const isRec = recommended === id
        return (
          <button
            key={id}
            type="button"
            onClick={() => onSelect(id)}
            className={cn(
              "relative flex flex-col rounded-2xl border p-4 text-left transition-all",
              active
                ? "border-primary/70 bg-primary/10 neon-halo"
                : "border-border bg-input/30 hover:border-primary/40",
            )}
          >
            {isRec && (
              <span className="absolute -top-2 right-3 rounded-full bg-primary px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-primary-foreground">
                Recommended
              </span>
            )}
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold">{t.name}</span>
              {active && <Check className="h-4 w-4 text-primary" />}
            </div>
            <p className="mt-0.5 text-[11px] text-muted-foreground">{t.tagline}</p>
            <div className="mt-2 flex items-baseline gap-1">
              <span className="font-mono text-lg font-bold tabular-nums">{t.price}</span>
              <span className="text-[10px] text-muted-foreground">{t.priceNote}</span>
            </div>
            <p className="mt-1 text-[10px] uppercase tracking-wider text-muted-foreground/70">{t.audience}</p>
            <ul className="mt-3 space-y-1">
              {t.highlights.map((h) => (
                <li key={h} className="flex items-start gap-1.5 text-[11px] text-foreground/80">
                  <Check className="mt-0.5 h-3 w-3 shrink-0 text-primary/70" />
                  <span>{h}</span>
                </li>
              ))}
            </ul>
            {current === id && (
              <span className="mt-3 rounded-md border border-primary/40 bg-primary/10 px-2 py-1 text-center text-[10px] font-medium text-primary">
                Your current plan
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}
