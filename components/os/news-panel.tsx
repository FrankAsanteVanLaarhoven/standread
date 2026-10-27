"use client"

import { useMemo, useState } from "react"
import { useNews } from "@/lib/client/api"
import { dedupeNews } from "@/lib/news/dedupe"
import { cn } from "@/lib/utils"
import { DataStateBadge, Label } from "./ui"
import { useSound } from "./sound-engine"

function timeAgo(iso: string | null): string {
  if (!iso) return ""
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return ""
  const mins = Math.round((Date.now() - t) / 60000)
  if (mins < 1) return "now"
  if (mins < 60) return `${mins}m`
  const hrs = Math.round(mins / 60)
  if (hrs < 24) return `${hrs}h`
  return `${Math.round(hrs / 24)}d`
}

/**
 * Real football news, rendered fully IN-APP. Headlines come from open RSS
 * feeds (BBC, Guardian). Clicking a story expands its summary inline — we
 * never navigate the user out to an external site.
 */
export function NewsPanel({ query }: { query?: string }) {
  const { data, isLoading } = useNews(query)
  const { play } = useSound()
  const [open, setOpen] = useState<string | null>(null)
  const items = useMemo(() => dedupeNews(data?.data ?? []), [data])

  return (
    <div className="flex h-full flex-col gap-2">
      <div className="flex items-center gap-2">
        <Label>News Wire</Label>
        {data && <DataStateBadge state={data.meta.dataState} />}
        {query && <span className="ml-auto text-[10px] uppercase tracking-wider text-muted-foreground">filtered</span>}
      </div>

      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1">
        {isLoading && (
          <div className="space-y-2">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-14 animate-pulse rounded-lg bg-input/40" />
            ))}
          </div>
        )}

        {!isLoading &&
          items.map((n) => {
            const isOpen = open === n.id
            return (
              <button
                key={n.id}
                onMouseEnter={() => play("hover")}
                onClick={() => {
                  play("soft")
                  setOpen(isOpen ? null : n.id)
                }}
                className={cn(
                  "block w-full rounded-lg border p-2.5 text-left transition-colors",
                  isOpen ? "border-primary/50 bg-primary/5" : "border-border/70 hover:border-primary/30",
                )}
              >
                <div className="flex items-center gap-2">
                  <span className="rounded bg-input/60 px-1.5 py-px text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {n.source}
                  </span>
                  <span className="ml-auto font-mono text-[10px] text-muted-foreground">{timeAgo(n.publishedAt)}</span>
                </div>
                <p className="mt-1.5 text-[13px] font-medium leading-snug text-foreground text-pretty">{n.title}</p>
                {isOpen && n.summary && (
                  <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground text-pretty">{n.summary}</p>
                )}
              </button>
            )
          })}

        {!isLoading && items.length === 0 && (
          <p className="p-4 text-center text-xs text-muted-foreground">No headlines available right now.</p>
        )}
      </div>
    </div>
  )
}
