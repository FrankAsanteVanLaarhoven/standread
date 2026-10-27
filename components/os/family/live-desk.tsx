"use client"

import { programmeTable } from "@/lib/family/read"
import { NeonButton } from "../ui"
import { DeskFrame } from "./desk-frame"
import { FactFile } from "./fact-file"
import { MatchList } from "./match-list"
import { usePublicList } from "./use-public-list"

export function LiveDesk({ onOpenGraph }: { onOpenGraph: () => void }) {
  const { feed, error, busy, update } = usePublicList()
  const round = feed?.programme.find((item) => item.name === feed.gameweek) ?? feed?.programme[0] ?? null
  const table = feed ? programmeTable(feed.programme.flatMap((item) => item.fixtures)) : null

  return (
    <DeskFrame
      id="standread-live-title"
      kicker="Standread Live"
      title={feed ? `${feed.season} · ${feed.gameweek}` : "Live scores"}
      note="A score is shown only when the public list has published one. A hypothesis is offered only before kickoff, and it is not a bookmaker price."
    >
      <div className="flex flex-wrap gap-2">
        <NeonButton type="button" variant="outline" onClick={() => void update()} disabled={busy}>
          {busy ? "Updating matches…" : "Update matches"}
        </NeonButton>
        <NeonButton type="button" variant="ghost" onClick={onOpenGraph}>
          Open the ecosystem graph
        </NeonButton>
      </div>
      {error ? (
        <p className="text-sm" role="alert">
          {error}
        </p>
      ) : null}
      {!feed && !error ? (
        <p className="text-sm" role="status">
          Opening the public list…
        </p>
      ) : null}
      {feed ? <MatchList fixtures={round?.fixtures ?? []} teams={feed.teams} table={table} /> : null}
      <FactFile />
    </DeskFrame>
  )
}
