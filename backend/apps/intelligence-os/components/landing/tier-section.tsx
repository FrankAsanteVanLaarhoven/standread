"use client"

import Link from "next/link"
import { Check } from "lucide-react"
import { cn } from "@/lib/utils"
import { TIER_ORDER, TIERS } from "@/lib/tiers"

export function TierSection() {
  return (
    <section id="tiers" className="relative border-t border-border/60 px-6 py-24 md:px-10">
      <div className="mx-auto max-w-6xl">
        <div className="mx-auto max-w-2xl text-center">
          <span className="font-mono text-xs uppercase tracking-[0.3em] text-primary/80">Access tiers</span>
          <h2 className="mt-3 text-balance text-3xl font-semibold text-foreground md:text-4xl">
            One platform, three levels of access
          </h2>
          <p className="mt-3 text-pretty text-sm leading-relaxed text-muted-foreground md:text-base">
            Free viewers get the full picture, read-only. Professionals get the full toolkit. Organizations get the
            whole team wired in. Choose whichever tier fits — you are never blocked by budget from picking Pro or
            Enterprise if it's the right fit for you.
          </p>
        </div>

        <div className="mt-14 grid gap-6 md:grid-cols-3">
          {TIER_ORDER.map((id) => {
            const tier = TIERS[id]
            const featured = id === "pro"
            return (
              <div
                key={id}
                className={cn(
                  "relative flex flex-col rounded-2xl border p-6",
                  featured
                    ? "border-primary/60 bg-primary/[0.06] shadow-[0_0_40px_-12px_var(--primary)]"
                    : "border-border/60 bg-card",
                )}
              >
                {featured && (
                  <span className="absolute -top-3 left-6 rounded-full bg-primary px-3 py-1 font-mono text-[10px] uppercase tracking-widest text-primary-foreground">
                    Most popular
                  </span>
                )}
                <h3 className="text-lg font-semibold text-foreground">{tier.name}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{tier.tagline}</p>
                <div className="mt-5 flex items-baseline gap-1.5">
                  <span className="text-3xl font-semibold text-foreground">{tier.price}</span>
                  <span className="text-xs text-muted-foreground">{tier.priceNote}</span>
                </div>
                <p className="mt-1 font-mono text-[11px] uppercase tracking-wide text-muted-foreground/80">
                  {tier.audience}
                </p>

                <ul className="mt-6 flex flex-1 flex-col gap-2.5">
                  {tier.highlights.map((h) => (
                    <li key={h} className="flex items-start gap-2 text-sm text-foreground/90">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                      <span>{h}</span>
                    </li>
                  ))}
                </ul>

                <Link
                  href={`/sign-up?tier=${id}`}
                  className={cn(
                    "mt-6 inline-flex items-center justify-center rounded-lg px-4 py-2.5 text-sm font-medium transition-colors",
                    featured
                      ? "bg-primary text-primary-foreground hover:bg-primary/90"
                      : "border border-border/70 text-foreground hover:bg-accent",
                  )}
                >
                  {id === "enterprise" ? "Talk to us" : `Sign up as ${tier.name}`}
                </Link>
              </div>
            )
          })}
        </div>

        <p className="mx-auto mt-8 max-w-xl text-center text-xs leading-relaxed text-muted-foreground">
          Any user can sign up for any tier — the pre-signup questions only suggest a best fit, they never restrict
          your choice. Upgrade or change tiers any time from your account portal.
        </p>
      </div>
    </section>
  )
}
