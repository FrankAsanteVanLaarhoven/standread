import Link from "next/link"

export function LandingNav() {
  return (
    <header className="fixed inset-x-0 top-0 z-50 border-b border-border/60 bg-background/80 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6 md:px-10">
        <Link href="/" className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-primary" aria-hidden="true" />
          <span className="font-mono text-sm font-semibold tracking-tight text-foreground">Standread</span>
        </Link>
        <nav className="hidden items-center gap-6 font-mono text-xs uppercase tracking-wide text-muted-foreground md:flex">
          <a href="#family" className="transition-colors hover:text-foreground">
            Family
          </a>
          <a href="#features" className="transition-colors hover:text-foreground">
            Tools
          </a>
          <a href="#tiers" className="transition-colors hover:text-foreground">
            Access tiers
          </a>
          <Link href="/tacticalmind" className="transition-colors hover:text-foreground">
            TacticalMind
          </Link>
          <Link href="/intelligence" className="transition-colors hover:text-foreground">
            Intelligence
          </Link>
          <Link href="/coach" className="transition-colors hover:text-foreground">
            Coach
          </Link>
          <Link href="/scouting" className="transition-colors hover:text-foreground">
            Scouting
          </Link>
          <Link href="/academy" className="transition-colors hover:text-foreground">
            Academy
          </Link>
          <Link href="/studio" className="transition-colors hover:text-foreground">
            Studio
          </Link>
          <Link href="/players" className="transition-colors hover:text-foreground">
            Players
          </Link>
          <Link href="/director" className="transition-colors hover:text-foreground">
            Director
          </Link>
          <Link href="/simulation" className="transition-colors hover:text-foreground">
            Simulation
          </Link>
          <Link href="/enterprise" className="transition-colors hover:text-foreground">
            Enterprise
          </Link>
          <Link href="/live" className="transition-colors hover:text-foreground">
            Live
          </Link>
          <Link href="/play" className="transition-colors hover:text-foreground">
            Play
          </Link>
          <Link href="/app" className="transition-colors hover:text-foreground">
            God View
          </Link>
        </nav>
        <div className="flex items-center gap-3">
          <Link href="/sign-in" className="text-sm font-medium text-foreground/80 hover:text-foreground">
            Sign in
          </Link>
          <Link
            href="/sign-up"
            className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Sign up
          </Link>
        </div>
      </div>
    </header>
  )
}
