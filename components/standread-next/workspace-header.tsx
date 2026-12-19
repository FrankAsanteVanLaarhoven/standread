import Link from 'next/link'

type WorkspaceKey = 'tacticalmind' | 'intelligence' | 'coach' | 'scouting' | 'academy' | 'studio' | 'players' | 'director' | 'simulation' | 'enterprise' | 'live' | 'play'

const NAV_ITEMS: Array<{ key: WorkspaceKey | 'home' | 'app'; href: string; label: string }> = [
  { key: 'home', href: '/', label: 'Home' },
  { key: 'tacticalmind', href: '/tacticalmind', label: 'TacticalMind' },
  { key: 'intelligence', href: '/intelligence', label: 'Intelligence' },
  { key: 'coach', href: '/coach', label: 'Coach' },
  { key: 'scouting', href: '/scouting', label: 'Scouting' },
  { key: 'academy', href: '/academy', label: 'Academy' },
  { key: 'studio', href: '/studio', label: 'Studio' },
  { key: 'players', href: '/players', label: 'Players' },
  { key: 'director', href: '/director', label: 'Director' },
  { key: 'simulation', href: '/simulation', label: 'Simulation' },
  { key: 'enterprise', href: '/enterprise', label: 'Enterprise' },
  { key: 'live', href: '/live', label: 'Live' },
  { key: 'play', href: '/play', label: 'Play' },
  { key: 'app', href: '/app', label: 'God View' },
]

export function WorkspaceHeader({
  active,
  title,
  badge,
}: {
  active: WorkspaceKey
  title: string
  badge: string
}) {
  return (
    <header className="sticky top-0 z-40 border-b border-slate-800 bg-slate-950/95 backdrop-blur">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <Link href="/" className="flex items-center gap-2 text-slate-100 hover:text-cyan-400">
            <span className="h-2.5 w-2.5 rounded-full bg-cyan-400" aria-hidden="true" />
            <span className="font-mono text-sm font-semibold tracking-tight">STANDREAD</span>
          </Link>
          <span className="text-slate-600">/</span>
          <span className="text-sm font-medium text-slate-100">{title}</span>
          <span className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-amber-300">
            {badge}
          </span>
        </div>
        <nav className="flex flex-wrap items-center gap-1.5 font-mono text-xs uppercase tracking-wide">
          {NAV_ITEMS.map((item) => {
            const isActive = item.key === active
            return (
              <Link
                key={item.href}
                href={item.href}
                className={
                  isActive
                    ? 'rounded bg-cyan-500/20 px-2.5 py-1.5 text-cyan-300 ring-1 ring-cyan-500/40'
                    : 'rounded px-2.5 py-1.5 text-slate-400 transition-colors hover:bg-slate-800 hover:text-slate-100'
                }
              >
                {item.label}
              </Link>
            )
          })}
        </nav>
      </div>
    </header>
  )
}

