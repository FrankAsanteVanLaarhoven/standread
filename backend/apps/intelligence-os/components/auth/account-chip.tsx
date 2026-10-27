"use client"

import { useViewer } from "@/components/auth/tier-context"
import { TIERS } from "@/lib/tiers"
import { cn } from "@/lib/utils"
import { LogIn, UserRound } from "lucide-react"

/** Top-bar entry point: sign in when anonymous, or open the account portal. */
export function AccountChip() {
  const { authed, name, tier } = useViewer()

  if (!authed) {
    // No account on this device yet, or unknown either way: send to the public
    // landing/demo page, which offers a clear fork — "Sign in" for a straight
    // login if you already have an account, or "Sign up" to create one.
    return (
      <a
        href="/"
        title="Sign in or create an account"
        className="flex items-center gap-1.5 rounded-lg border border-primary/50 px-2.5 py-1.5 text-[11px] font-medium text-primary transition-colors hover:bg-primary/10 neon-halo"
      >
        <LogIn className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">Sign in</span>
      </a>
    )
  }

  const initial = (name ?? "?").charAt(0).toUpperCase()
  return (
    <a
      href="/account"
      className="flex items-center gap-2 rounded-lg border border-border px-2 py-1 transition-colors hover:border-primary/50"
      title={`${name ?? "Account"} · ${TIERS[tier].name}`}
    >
      <span
        className={cn(
          "flex h-6 w-6 items-center justify-center rounded-md text-[11px] font-semibold",
          "bg-primary/15 text-primary",
        )}
      >
        {initial || <UserRound className="h-3.5 w-3.5" />}
      </span>
      <span className="hidden leading-none md:block">
        <span className="block max-w-[8rem] truncate text-[11px] font-medium">{name}</span>
        <span className="block text-[9px] uppercase tracking-wider text-muted-foreground">{TIERS[tier].name}</span>
      </span>
    </a>
  )
}
