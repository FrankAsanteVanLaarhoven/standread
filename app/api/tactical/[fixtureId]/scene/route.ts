import { repository } from "@/lib/server/repository"
import { json, badRequest } from "@/lib/server/http"
import { getRealityReading } from "@/lib/server/providers/thesportsdb"
import { withPublishedLineup, withPublishedSquad } from "@/lib/tactical/lineup-board"
import { readClubSquad } from "@/lib/tactical/squad-fetch"

export async function GET(_req: Request, { params }: { params: Promise<{ fixtureId: string }> }) {
  const { fixtureId } = await params
  if (!fixtureId) return badRequest("fixtureId required")
  const env = await repository.scene(fixtureId)
  // One open fixture. Names and portraits come from that lineup, or from the
  // squad list when the lineup has not named the starters. Spots stay a formation.
  if (env.data && fixtureId.startsWith("tsdb-")) {
    let lined = false
    try {
      const reading = await Promise.race([
        getRealityReading(fixtureId.slice("tsdb-".length)),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 8000)),
      ])
      if (reading) {
        const boarded = withPublishedLineup(
          env.data,
          reading.players,
          reading.context.homeFormation,
          reading.context.awayFormation,
        )
        if (boarded) {
          env.data = boarded
          lined = true
        }
      }
    } catch {
      // The formation pieces stay as they were.
    }
    if (!lined) {
      try {
        const fixture = await repository.fixture(fixtureId)
        const homeClub = fixture.data?.home.clubId
        const awayClub = fixture.data?.away.clubId
        if (homeClub && awayClub) {
          const [home, away] = await Promise.all([readClubSquad(homeClub), readClubSquad(awayClub)])
          if (home || away) {
            const boarded = withPublishedSquad(env.data, home ?? [], away ?? [])
            if (boarded) env.data = boarded
          }
        }
      } catch {
        // The formation pieces stay as they were.
      }
    }
  }
  // Tracking is realtime; do not cache the positional frame.
  return json(env, 0)
}
