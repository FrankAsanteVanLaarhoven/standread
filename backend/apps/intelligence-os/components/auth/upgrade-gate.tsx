"use client"

import { useViewer } from "@/components/auth/tier-context"
import { cn } from "@/lib/utils"
import { Lock } from "lucide-react"

/**
 * Inline banner shown when a view-only (Free) viewer reaches an editing
 * surface. Points them to sign up / upgrade without blocking the read view.
 */
export function UpgradeGate({ feature, className }: { feature: string; className?: string }) {
  const { authed } = useViewer()
  const href = authed ? "/account" : "/sign-up"
  const cta = authed ? "Upgrade to Professional" : "Sign up for full access"

  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-[11px] text-warning",
        className,
      )}
    >
      <Lock className="h-3.5 w-3.5 shrink-0" />
      <span className="text-foreground/80">
        {feature} is a Professional feature. You&apos;re in view-only mode.
      </span>
      <a
        href={href}
        className="ml-auto rounded-md border border-primary/50 bg-primary/10 px-2 py-1 font-medium text-primary hover:bg-primary/20"
      >
        {cta}
      </a>
    </div>
  )
}
