"use client"

import { useEffect, useState } from "react"
import { useFactWire } from "@/lib/client/api"
import { cn } from "@/lib/utils"
import { XEmbed } from "../x-embed"
import { DataStateBadge, Glass, Label } from "../ui"

function when(iso: string | null): string {
  if (!iso) return ""
  const time = Date.parse(iso)
  if (!Number.isFinite(time)) return ""
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(time))
}

export function FactFile() {
  const { data, error, isLoading } = useFactWire()
  const wire = data?.data ?? null
  const [picked, setPicked] = useState<string | null>(null)
  const [embed, setEmbed] = useState(false)
  const selected = wire?.reporters.find((reporter) => reporter.handle === picked) ?? wire?.reporters[0] ?? null
  const posts = selected ? wire?.posts.filter((post) => post.handle === selected.handle) ?? [] : []
  const showEmbed = Boolean(selected && wire && wire.connections.x !== "connected")
  useEffect(() => {
    setEmbed(false)
  }, [selected?.handle])

  return (
    <Glass className="p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Label>Fact file</Label>
        {data ? <DataStateBadge state={data.meta.dataState} title={wire?.note} /> : null}
      </div>
      <h2 className="mt-1 text-lg font-semibold tracking-tight">Trusted correspondents</h2>
      <p className="mt-1 max-w-2xl text-xs text-muted-foreground">
        Named correspondents only. A post is their report, not a club announcement. Anonymous accounts stay off this file.
      </p>
      {isLoading ? (
        <p className="mt-3 text-sm" role="status">
          Opening the fact file…
        </p>
      ) : null}
      {error ? (
        <p className="mt-3 text-sm" role="alert">
          The fact file did not load. Refresh the page.
        </p>
      ) : null}
      {wire ? (
        <div className="mt-3 flex flex-col gap-3">
          <p className="text-sm text-muted-foreground" role="status">
            {wire.note}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {wire.reporters.map((reporter) => {
              const active = reporter.handle === selected?.handle
              return (
                <button
                  key={reporter.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setPicked(reporter.handle)}
                  className={cn(
                    "rounded-full border px-2.5 py-1 text-left text-[11px] font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                    active ? "border-primary/60 bg-primary/15 text-primary" : "border-border text-muted-foreground hover:text-foreground",
                  )}
                >
                  {reporter.name}
                </button>
              )
            })}
          </div>
          {selected ? (
            <div className="min-w-0">
              <p className="text-sm font-medium">
                {selected.name} <span className="text-muted-foreground">@{selected.handle}</span>
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {selected.beat} · {selected.outlet}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">{selected.standard}</p>
              {posts.length > 0 ? (
                <ul className="mt-3 flex max-h-[28rem] flex-col gap-2 overflow-auto">
                  {posts.map((post) => (
                    <li key={post.id} className="rounded-lg border border-border p-2.5">
                      <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
                        <span>{post.name}</span>
                        <span className="ml-auto font-mono normal-case">{when(post.publishedAt)}</span>
                      </div>
                      <p className="mt-1.5 text-[13px] leading-snug text-pretty">{post.text}</p>
                    </li>
                  ))}
                </ul>
              ) : null}
              {wire.streams.length > 0 ? (
                <ul className="mt-3 flex flex-col gap-2">
                  {wire.streams.map((stream) => (
                    <li key={stream.login} className="rounded-lg border border-border p-2.5 text-sm">
                      <p className="font-medium">{stream.name} is live on Twitch</p>
                      {stream.title ? <p className="mt-1 text-xs text-muted-foreground">{stream.title}</p> : null}
                      <p className="mt-1 font-mono text-[11px] text-muted-foreground">{stream.viewerCount} watching</p>
                    </li>
                  ))}
                </ul>
              ) : null}
              {showEmbed && !embed ? (
                <button
                  type="button"
                  className="mt-3 rounded-full border border-border px-3 py-1.5 text-xs font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  onClick={() => setEmbed(true)}
                >
                  Show {selected.name} on X
                </button>
              ) : null}
              {showEmbed && embed ? (
                <div className="mt-3">
                  <p className="mb-2 text-xs text-muted-foreground">
                    This timeline is X&apos;s own embed for @{selected.handle}. It is not the Redis snapshot.
                  </p>
                  <XEmbed handle={selected.handle} height={360} />
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </Glass>
  )
}
