"use client"

/**
 * Fantasy / customization layer for the 3D tactical stadium.
 *
 * This is a PRESENTATION overlay: analyst- and fan-authored kit colours, custom
 * names/numbers, player ratings, and pitch themes that sit ON TOP of the real
 * scene data without ever mutating or masquerading as observed truth. Because
 * it is per-user scratch config (not shared, not authoritative), it is stored
 * locally. Nothing here is presented as a real data source.
 */

export type PitchThemeId = "neon-night" | "day-park" | "classic" | "arena"

export interface PitchTheme {
  id: PitchThemeId
  label: string
  /** drei <Environment> preset for lighting/reflections. */
  env: "night" | "park" | "city" | "warehouse"
  /** Scene background (three color string). */
  background: string
  /** Grass base + stripe colours. */
  grass: string
  grassStripe: string
  /** Pitch marking lines. */
  line: string
  /** Whether to render a starry night dome. */
  night: boolean
  /** Ambient/key light intensity multiplier. */
  lightMul: number
}

export const PITCH_THEMES: PitchTheme[] = [
  {
    id: "neon-night",
    label: "Neon Night",
    env: "night",
    background: "#05070a",
    grass: "#0c1f14",
    grassStripe: "#0f2a1a",
    line: "#5ef2a0",
    night: true,
    lightMul: 0.9,
  },
  {
    id: "day-park",
    label: "Daylight Park",
    env: "park",
    background: "#8fc7e8",
    grass: "#2f8f43",
    grassStripe: "#37a04d",
    line: "#f4fbf6",
    night: false,
    lightMul: 1.35,
  },
  {
    id: "classic",
    label: "Classic Stadium",
    env: "city",
    background: "#1a2230",
    grass: "#1d6a34",
    grassStripe: "#22753a",
    line: "#eef4f0",
    night: false,
    lightMul: 1.1,
  },
  {
    id: "arena",
    label: "Blue Arena",
    env: "warehouse",
    background: "#070b14",
    grass: "#0d1a2a",
    grassStripe: "#112238",
    line: "#7db4ff",
    night: true,
    lightMul: 1.0,
  },
]

export function themeById(id: PitchThemeId): PitchTheme {
  return PITCH_THEMES.find((t) => t.id === id) ?? PITCH_THEMES[0]
}

/** A team's kit — jersey colours and the number/name print colour. */
export interface Kit {
  name: string
  primary: string
  secondary: string
  /** Colour of the printed number + name. */
  print: string
}

export const DEFAULT_HOME_KIT: Kit = { name: "Home", primary: "#39d98a", secondary: "#0b3d27", print: "#04140c" }
export const DEFAULT_AWAY_KIT: Kit = { name: "Away", primary: "#2b3446", secondary: "#0c1017", print: "#e7eef7" }

export const KIT_PRESETS: Kit[] = [
  DEFAULT_HOME_KIT,
  DEFAULT_AWAY_KIT,
  { name: "Blood", primary: "#e23b4e", secondary: "#3a0d12", print: "#fff5f6" },
  { name: "Royal", primary: "#3b6fe2", secondary: "#0d1c3a", print: "#f3f7ff" },
  { name: "Gold", primary: "#e2b53b", secondary: "#3a2d0d", print: "#1a1405" },
  { name: "Violet", primary: "#8b5cf6", secondary: "#241540", print: "#f5f0ff" },
  { name: "Mono", primary: "#e7eef7", secondary: "#8b95a5", print: "#0b0e13" },
  { name: "Ink", primary: "#101521", secondary: "#05070a", print: "#e7eef7" },
]

/** Per-player fantasy overrides (all optional — real data shows through). */
export interface PlayerOverride {
  name?: string
  number?: number
  /** 1..99 EA-style overall rating, shown on the chip. */
  rating?: number
}

/** The complete fantasy config for one fixture's board. */
export interface FantasyConfig {
  version: 1
  themeId: PitchThemeId
  homeKit: Kit
  awayKit: Kit
  /** Keyed by playerId. */
  overrides: Record<string, PlayerOverride>
  /** Whether ratings are shown on chips. */
  showRatings: boolean
}

export function defaultFantasyConfig(): FantasyConfig {
  return {
    version: 1,
    themeId: "neon-night",
    homeKit: { ...DEFAULT_HOME_KIT },
    awayKit: { ...DEFAULT_AWAY_KIT },
    overrides: {},
    showRatings: true,
  }
}

/* ------------------------------------------------------------------ */
/* Local persistence                                                   */
/* ------------------------------------------------------------------ */

const KEY_PREFIX = "vsn.fantasy.v1."
const SQUAD_INDEX_KEY = "vsn.fantasy.squads.v1"

function keyFor(fixtureId: string): string {
  return `${KEY_PREFIX}${fixtureId}`
}

/** Load the working config for a fixture (falls back to defaults). */
export function loadFantasyConfig(fixtureId: string | null): FantasyConfig {
  if (typeof window === "undefined" || !fixtureId) return defaultFantasyConfig()
  try {
    const raw = window.localStorage.getItem(keyFor(fixtureId))
    if (!raw) return defaultFantasyConfig()
    const parsed = JSON.parse(raw) as FantasyConfig
    if (parsed.version !== 1) return defaultFantasyConfig()
    return { ...defaultFantasyConfig(), ...parsed }
  } catch {
    return defaultFantasyConfig()
  }
}

/** Persist the working config for a fixture. */
export function saveFantasyConfig(fixtureId: string | null, cfg: FantasyConfig): void {
  if (typeof window === "undefined" || !fixtureId) return
  try {
    window.localStorage.setItem(keyFor(fixtureId), JSON.stringify(cfg))
  } catch {
    /* storage full / unavailable — non-fatal for scratch config */
  }
}

/* ---- named squad save/load (reusable across fixtures) ------------- */

export interface SavedSquad {
  id: string
  name: string
  savedAt: string
  config: FantasyConfig
}

export function listSquads(): SavedSquad[] {
  if (typeof window === "undefined") return []
  try {
    const raw = window.localStorage.getItem(SQUAD_INDEX_KEY)
    if (!raw) return []
    return JSON.parse(raw) as SavedSquad[]
  } catch {
    return []
  }
}

export function saveSquad(name: string, config: FantasyConfig): SavedSquad {
  const squad: SavedSquad = {
    id: `sq-${Date.now()}`,
    name: name.trim() || "Untitled squad",
    savedAt: new Date().toISOString(),
    config: JSON.parse(JSON.stringify(config)),
  }
  const all = [squad, ...listSquads()].slice(0, 24)
  try {
    window.localStorage.setItem(SQUAD_INDEX_KEY, JSON.stringify(all))
  } catch {
    /* non-fatal */
  }
  return squad
}

export function deleteSquad(id: string): SavedSquad[] {
  const all = listSquads().filter((s) => s.id !== id)
  try {
    window.localStorage.setItem(SQUAD_INDEX_KEY, JSON.stringify(all))
  } catch {
    /* non-fatal */
  }
  return all
}
