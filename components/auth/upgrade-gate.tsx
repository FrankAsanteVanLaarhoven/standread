"use client"

import { useViewer } from "@/components/auth/tier-context"
import { cn } from "@/lib/utils"
import { Lock } from "lucide-react"

/**
 * Inline banner when the current plan does not include a tool.
 * The account page is where that plan is chosen. No charge is taken.
 */
export function UpgradeGate({ feature, className }: { feature: string; className?: string }) {
  const { authed } = useViewer()
  const href = authed ? "/account" : "/sign-up"
  const cta = authed ? "Choose a plan" : "Sign up"

  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-[11px] text-warning",
        className,
      )}
    >
      <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span className="text-foreground/80">
        {feature} is on a higher plan. Choose that plan on your account. No charge is taken on this server.
      </span>
      <a
        href={href}
        className="ml-auto rounded-md border border-primary/50 bg-primary/10 px-2 py-1 font-medium text-primary hover:bg-primary/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        {cta}
      </a>
    </div>
  )
}
