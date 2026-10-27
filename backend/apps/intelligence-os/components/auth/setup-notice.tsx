import Link from "next/link"

/** Shown on auth pages when BETTER_AUTH_SECRET is not yet configured. */
export function SetupNotice() {
  return (
    <div className="flex flex-col gap-3 text-sm">
      <div className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-warning">
        Authentication isn&apos;t switched on yet.
      </div>
      <p className="text-muted-foreground">
        The sign-in system is fully built, but it needs one secret to start signing sessions. Add an environment
        variable named <code className="rounded bg-input/60 px-1 font-mono text-xs">BETTER_AUTH_SECRET</code> (any random
        string of 32+ characters) in your project settings, then reload.
      </p>
      <p className="text-xs text-muted-foreground">
        Generate one quickly with <code className="rounded bg-input/60 px-1 font-mono">openssl rand -base64 32</code>.
      </p>
      <Link href="/app" className="text-primary hover:underline">
        ← Back to the platform (God View only, until sign-in works)
      </Link>
    </div>
  )
}
