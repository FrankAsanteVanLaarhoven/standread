/** A published timeline row. Minutes and names stay null when the feed omits them. */
export type PublishedEvent = {
  id: string
  kind: string
  minute: number | null
  player: string | null
  other: string | null
  team: string | null
  side: "home" | "away" | null
  photo: string | null
}

/** A published home-and-away count. The label is the feed's own name. */
export type PublishedStat = {
  label: string
  home: number
  away: number
}

function text(value: unknown): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  if (!trimmed || trimmed.toLowerCase() === "null") return null
  return trimmed
}

function minute(value: unknown): number | null {
  const raw = typeof value === "number" ? String(value) : text(value)
  if (!raw) return null
  if (!/^\d{1,3}$/.test(raw)) return null
  const n = Number.parseInt(raw, 10)
  if (n > 130) return null
  return n
}

function count(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value
  const raw = text(value)
  if (!raw || !/^-?\d+(\.\d+)?$/.test(raw)) return null
  const n = Number(raw)
  return Number.isFinite(n) ? n : null
}

function photo(value: unknown): string | null {
  const raw = text(value)
  if (!raw || !raw.startsWith("https://")) return null
  return raw
}

function kindOf(row: Record<string, unknown>): string | null {
  const detail = text(row.strTimelineDetail)
  const base = text(row.strTimeline)
  if (detail && base && detail.toLowerCase() !== base.toLowerCase()) return `${base} · ${detail}`
  return detail ?? base
}

/** Reads only rows the timeline actually sent. */
export function readTimeline(rows: unknown): PublishedEvent[] {
  if (!Array.isArray(rows)) return []
  const out: PublishedEvent[] = []
  for (const row of rows) {
    if (!row || typeof row !== "object") continue
    const record = row as Record<string, unknown>
    const kind = kindOf(record)
    if (!kind) continue
    const home = text(record.strHome)
    const side = home === "Yes" ? "home" : home === "No" ? "away" : null
    const other = text(record.strAssist)
    out.push({
      id: text(record.idTimeline) ?? `${kind}-${out.length}`,
      kind,
      minute: minute(record.intTime),
      player: text(record.strPlayer),
      other: other && other !== "0" ? other : null,
      team: text(record.strTeam),
      side,
      photo: photo(record.strCutout),
    })
  }
  out.sort((a, b) => (a.minute ?? 999) - (b.minute ?? 999) || a.kind.localeCompare(b.kind))
  return out
}

/** Reads only stats that publish both sides as numbers. */
export function readStats(rows: unknown): PublishedStat[] {
  if (!Array.isArray(rows)) return []
  const out: PublishedStat[] = []
  for (const row of rows) {
    if (!row || typeof row !== "object") continue
    const record = row as Record<string, unknown>
    const label = text(record.strStat)
    const home = count(record.intHome)
    const away = count(record.intAway)
    if (!label || home == null || away == null) continue
    out.push({ label, home, away })
  }
  return out
}
