"use client"

import { chooseSeat } from "@/app/actions/seat"
import { AuthShell } from "@/components/auth/auth-shell"
import { TierCards } from "@/components/auth/tier-cards"
import { NeonButton } from "@/components/os/ui"
import { signOut } from "@/lib/auth-client"
import { type Capability, type Tier, TIERS, can } from "@/lib/tiers"
import { cn } from "@/lib/utils"
import { Check, Loader2, LogOut, Lock } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState } from "react"

const CAP_LABELS: Record<Capability, string> = {
  view: "Browse matches, dashboards & dossiers",
  "tactical.edit": "Edit tactical boards (move players & draw)",
  "tactical.3d": "Open the 3D stadium",
  recorder: "Record & replay discussions (with voice)",
  "intel.generate": "Generate Hypothesis Intelligence briefs",
  export: "Download, print & share reports",
  "squads.save": "Save custom squads & setups",
  collaboration: "Invite others & present mode",
  "api.access": "Programmatic API access",
  "org.seats": "Multi-seat organization management",
  "governance.tools": "Governance & integrity tooling",
}

const ALL_CAPS = Object.keys(CAP_LABELS) as Capability[]

export function AccountPortal({
  name,
  email,
  tier,
  role,
  orgName,
  purpose,
}: {
  name: string
  email: string
  tier: Tier
  role: string
  orgName: string | null
  purpose: string | null
}) {
  const router = useRouter()
  const [current, setCurrent] = useState<Tier>(tier)
  const [selected, setSelected] = useState<Tier>(tier)
  const [saving, setSaving] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  function choose(next: Tier) {
    setSelected(next)
    setNote(null)
  }

  async function applyTier() {
    if (selected === current) return
    setSaving(true)
    setNote(null)
    try {
      await chooseSeat(selected)
      setCurrent(selected)
      setNote(`${TIERS[selected].name} is the plan this server is using. No charge was taken.`)
      router.refresh()
    } catch (err) {
      setSelected(current)
      setNote(err instanceof Error ? err.message : "The plan did not change. Try again.")
    } finally {
      setSaving(false)
    }
  }

  async function doSignOut() {
    setSigningOut(true)
    await signOut()
    router.push("/app")
    router.refresh()
  }

  const portalName =
    current === "enterprise" ? "Organization portal" : current === "pro" ? "Professional portal" : "Supporter portal"

  return (
    <AuthShell title={portalName} subtitle={`Signed in as ${email}`} wide>
      <div className="flex flex-col gap-6">
        {/* Identity row */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-input/30 px-4 py-3">
          <div>
            <p className="text-sm font-semibold">{name}</p>
            <p className="text-[11px] capitalize text-muted-foreground">
              {role}
              {orgName ? ` · ${orgName}` : ""} · {TIERS[current].name} plan
            </p>
            {purpose && <p className="mt-1 max-w-md text-[11px] text-muted-foreground/80">&ldquo;{purpose}&rdquo;</p>}
          </div>
          <button
            onClick={doSignOut}
            disabled={signingOut}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground"
          >
            {signingOut ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <LogOut className="h-3.5 w-3.5" />}
            Sign out
          </button>
        </div>

        {/* What your plan unlocks */}
        <div>
          <p className="mb-2 text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground">
            What your plan unlocks
          </p>
          <ul className="grid gap-1.5 sm:grid-cols-2">
            {ALL_CAPS.map((cap) => {
              const allowed = can(current, cap)
              return (
                <li
                  key={cap}
                  className={cn(
                    "flex items-center gap-2 rounded-lg border px-3 py-2 text-[11px]",
                    allowed ? "border-primary/30 bg-primary/5 text-foreground" : "border-border bg-input/20 text-muted-foreground/60",
                  )}
                >
                  {allowed ? (
                    <Check className="h-3.5 w-3.5 shrink-0 text-primary" />
                  ) : (
                    <Lock className="h-3.5 w-3.5 shrink-0" />
                  )}
                  {CAP_LABELS[cap]}
                </li>
              )
            })}
          </ul>
        </div>

        {/* Change plan */}
        <div>
          <p className="mb-2 text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground">
            Change your plan
          </p>
          <TierCards selected={selected} current={current} onSelect={choose} />
          {note ? (
            <p className="mt-3 text-sm" role="status">
              {note}
            </p>
          ) : null}
          <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[11px] text-muted-foreground">
              No charge is taken. The plan you choose is the plan the tools on this server use. The prices on the cards are labels.
            </p>
            <NeonButton
              type="button"
              onClick={applyTier}
              disabled={saving || selected === current}
              aria-busy={saving}
              className="shrink-0 whitespace-nowrap"
            >
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Saving the plan
                </>
              ) : selected === current ? (
                "Current plan"
              ) : (
                `Use ${TIERS[selected].name}`
              )}
            </NeonButton>
          </div>
        </div>

        <a href="/app" className="text-center text-xs text-primary hover:underline">
          ← Back to the platform
        </a>
      </div>
    </AuthShell>
  )
}
