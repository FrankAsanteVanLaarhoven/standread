import Link from "next/link"

export function LandingFooter() {
  return (
    <footer className="border-t border-border/60 px-6 py-10 md:px-10">
      <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 text-sm text-muted-foreground md:flex-row">
        <p className="text-center font-mono text-xs uppercase tracking-wide">
          Standread &middot; Feel the game. Read the game.
        </p>
        <div className="flex items-center gap-6">
          <Link href="/app" className="hover:text-foreground">
            View-only demo
          </Link>
          <Link href="/sign-in" className="hover:text-foreground">
            Sign in
          </Link>
          <Link href="/sign-up" className="hover:text-foreground">
            Sign up
          </Link>
        </div>
      </div>
    </footer>
  )
}
