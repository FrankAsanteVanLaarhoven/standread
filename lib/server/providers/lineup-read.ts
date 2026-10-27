/** A player the lineup or the timeline actually named. No coordinate is read here. */
export type PublishedPlayer = {
  id: string
  name: string
  team: string | null
  side: "home" | "away" | null
  role: string | null
  number: string | null
  substitute: boolean
  photo: string | null
}

export type PublishedContext = {
  venue: string | null
  weather: string | null
  official: string | null
  homeFormation: string | null
  awayFormation: string | null
}

export const EMPTY_CONTEXT: PublishedContext = {
  venue: null,
  weather: null,
  official: null,
  homeFormation: null,
  awayFormation: null,
}

function text(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    const rendered = String(value)
    return rendered.trim() ? rendered : null
  }
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  if (!trimmed || trimmed.toLowerCase() === "null") return null
  return trimmed
}

function photo(value: unknown): string | null {
  const raw = text(value)
  if (!raw || !raw.startsWith("https://")) return null
  return raw
}

/** Reads only lineup rows that name a player. An empty role stays empty. */
export function readLineup(rows: unknown): PublishedPlayer[] {
  if (!Array.isArray(rows)) return []
  const out: PublishedPlayer[] = []
  for (const row of rows) {
    if (!row || typeof row !== "object") continue
    const record = row as Record<string, unknown>
    const name = text(record.strPlayer)
    if (!name) continue
    const home = text(record.strHome)
    const side = home === "Yes" ? "home" : home === "No" ? "away" : null
    out.push({
      id: text(record.idLineup) ?? text(record.idPlayer) ?? `${name}-${out.length}`,
      name,
      team: text(record.strTeam),
      side,
      role: text(record.strPosition),
      number: text(record.intSquadNumber),
      substitute: text(record.strSubstitute) === "Yes",
      photo: photo(record.strCutout) ?? photo(record.strThumb),
    })
  }
  out.sort((a, b) => {
    if (a.substitute !== b.substitute) return a.substitute ? 1 : -1
    const an = a.number ? Number(a.number) : Number.NaN
    const bn = b.number ? Number(b.number) : Number.NaN
    if (Number.isFinite(an) && Number.isFinite(bn) && an !== bn) return an - bn
    return a.name.localeCompare(b.name)
  })
  return out
}

/** Venue, weather, official, and formation strings. Blank fields stay null. */
export function readEventContext(payload: unknown): PublishedContext {
  if (!payload || typeof payload !== "object") return { ...EMPTY_CONTEXT }
  const root = payload as Record<string, unknown>
  const events = root.events
  const event = Array.isArray(events) ? events[0] : root
  if (!event || typeof event !== "object") return { ...EMPTY_CONTEXT }
  const row = event as Record<string, unknown>
  return {
    venue: text(row.strVenue),
    weather: text(row.strWeather),
    official: text(row.strOfficial),
    homeFormation: text(row.strHomeFormation),
    awayFormation: text(row.strAwayFormation),
  }
}
