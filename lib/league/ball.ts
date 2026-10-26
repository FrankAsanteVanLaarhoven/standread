export type Pattern = 'classic' | 'thermal'

export type BallConfig = {
  name: string
  pentagon: string
  hexagon: string
  seam: string
  pebble: number
  pattern: Pattern
}

export const PRESETS: readonly BallConfig[] = [
  {
    name: 'Night match',
    pentagon: '#16191c',
    hexagon: '#f3efe4',
    seam: '#0c0d0c',
    pebble: 0.72,
    pattern: 'classic',
  },
  {
    name: 'Floodlight',
    pentagon: '#d6ff4a',
    hexagon: '#f7f7f2',
    seam: '#14180e',
    pebble: 0.38,
    pattern: 'classic',
  },
  {
    name: 'Clay',
    pentagon: '#9c3b22',
    hexagon: '#f0d2b8',
    seam: '#2a140e',
    pebble: 0.86,
    pattern: 'classic',
  },
  {
    name: 'Thermal white',
    pentagon: '#f7f4ee',
    hexagon: '#cfc8ba',
    seam: '#6e6a62',
    pebble: 0.32,
    pattern: 'thermal',
  },
]

export const HOUSE_PRICE = 180

const HEX = /^#[0-9a-fA-F]{6}$/

export function sanitizeConfig(input: Partial<BallConfig> | null | undefined): BallConfig {
  const base = PRESETS[0]
  if (!input) return { ...base }
  const pattern = input.pattern === 'thermal' ? 'thermal' : 'classic'
  return {
    name: typeof input.name === 'string' && input.name.trim() ? input.name.trim().slice(0, 40) : base.name,
    pentagon: HEX.test(input.pentagon ?? '') ? (input.pentagon as string) : base.pentagon,
    hexagon: HEX.test(input.hexagon ?? '') ? (input.hexagon as string) : base.hexagon,
    seam: HEX.test(input.seam ?? '') ? (input.seam as string) : base.seam,
    pebble: clamp01(input.pebble, base.pebble),
    pattern,
  }
}

function clamp01(value: unknown, fallback: number): number {
  const n = typeof value === 'number' ? value : Number.NaN
  if (!Number.isFinite(n)) return fallback
  return Math.max(0, Math.min(1, n))
}

export function hexToLinear(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16)
  const channels = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
  return channels.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [
    number,
    number,
    number,
  ]
}
