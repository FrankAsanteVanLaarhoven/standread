"use client"

import { completeOnboarding } from "@/app/actions/profile"
import { NeonButton } from "@/components/os/ui"
import { signUp } from "@/lib/auth-client"
import {
  type IntentAnswers,
  type Role,
  recommendTier,
  ROLE_OPTIONS,
  TIERS,
  USE_CASE_OPTIONS,
} from "@/lib/tiers"
import { cn } from "@/lib/utils"
import { ArrowLeft, ArrowRight, Check, Loader2 } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useMemo, useState } from "react"
import { AuthField } from "./auth-field"
import { TierCards } from "./tier-cards"

type Step = "intent" | "plan" | "account"

const ORG_ROLES: Role[] = ["governance", "club"]

export function SignUpFlow() {
  const router = useRouter()
  const [step, setStep] = useState<Step>("intent")

  // Intent answers
  const [role, setRole] = useState<Role | null>(null)
  const [useCases, setUseCases] = useState<string[]>([])
  const [purpose, setPurpose] = useState("")
  const [orgName, setOrgName] = useState("")

  // Plan
  const answers: IntentAnswers = useMemo(
    () => ({ role, useCases, purpose, orgName }),
    [role, useCases, purpose, orgName],
  )
  const recommendation = useMemo(() => recommendTier(answers), [answers])

  // Account
  const [name, setName] = useState("")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [planNote, setPlanNote] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const showOrg = role ? ORG_ROLES.includes(role) : false

  function toggleUseCase(id: string) {
    setUseCases((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  async function createAccount(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setLoading(true)
    const { error: signErr } = await signUp.email({ email, password, name })
    if (signErr) {
      setLoading(false)
      setError(signErr.message ?? "Could not create your account. Try a different email.")
      return
    }
    try {
      await completeOnboarding({ answers, tier: "free" })
    } catch (err) {
      setLoading(false)
      setError(err instanceof Error ? err.message : "The account exists, but the profile was not saved. Sign in and try again.")
      return
    }
    setLoading(false)
    router.push("/app")
    router.refresh()
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Progress */}
      <div className="flex items-center gap-2">
        {(["intent", "plan", "account"] as Step[]).map((s, i) => {
          const idx = ["intent", "plan", "account"].indexOf(step)
          const done = i < idx
          const activeStep = i === idx
          return (
            <div key={s} className="flex flex-1 items-center gap-2">
              <span
                className={cn(
                  "flex h-6 w-6 items-center justify-center rounded-full border text-[11px] font-semibold",
                  done && "border-primary bg-primary text-primary-foreground",
                  activeStep && "border-primary text-primary",
                  !done && !activeStep && "border-border text-muted-foreground",
                )}
              >
                {done ? <Check className="h-3 w-3" /> : i + 1}
              </span>
              <span className={cn("text-[11px] capitalize", activeStep ? "text-foreground" : "text-muted-foreground")}>
                {s === "intent" ? "About you" : s}
              </span>
              {i < 2 && <span className="h-px flex-1 bg-border" />}
            </div>
          )
        })}
      </div>

      {/* STEP 1 — Intent */}
      {step === "intent" && (
        <div className="flex flex-col gap-4">
          <div>
            <p className="mb-2 text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground">
              Which best describes you?
            </p>
            <div className="grid grid-cols-2 gap-2">
              {ROLE_OPTIONS.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setRole(r.id)}
                  className={cn(
                    "flex flex-col rounded-xl border px-3 py-2 text-left transition-colors",
                    role === r.id ? "border-primary/70 bg-primary/10" : "border-border bg-input/30 hover:border-primary/40",
                  )}
                >
                  <span className="text-xs font-medium">{r.label}</span>
                  <span className="text-[10px] text-muted-foreground">{r.hint}</span>
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="mb-2 text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground">
              What do you want to do here? (pick any)
            </p>
            <div className="flex flex-wrap gap-2">
              {USE_CASE_OPTIONS.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => toggleUseCase(u.id)}
                  className={cn(
                    "rounded-full border px-3 py-1.5 text-[11px] transition-colors",
                    useCases.includes(u.id)
                      ? "border-primary/70 bg-primary/10 text-primary"
                      : "border-border bg-input/30 text-muted-foreground hover:text-foreground",
                  )}
                >
                  {u.label}
                </button>
              ))}
            </div>
          </div>

          {showOrg && (
            <AuthField label="Organization name" value={orgName} onChange={setOrgName} placeholder="Club, media outlet, or body" />
          )}

          <label className="flex flex-col gap-1.5">
            <span className="text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground">
              In a sentence, what for? (optional)
            </span>
            <textarea
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
              rows={2}
              placeholder="e.g. Break down opponent shape for my weekly column."
              className="resize-none rounded-lg border border-input bg-input/40 px-3 py-2 text-sm outline-none placeholder:text-muted-foreground/60 focus:border-primary/60 focus:ring-2 focus:ring-ring/40"
            />
          </label>

          <NeonButton onClick={() => setStep("plan")} disabled={!role} className="w-full">
            Continue <ArrowRight className="h-4 w-4" />
          </NeonButton>
          <p className="text-center text-xs text-muted-foreground">
            Already have an account?{" "}
            <Link href="/sign-in" className="text-primary hover:underline">
              Sign in
            </Link>
          </p>
        </div>
      )}

      {/* STEP 2 — Plan */}
      {step === "plan" && (
        <div className="flex flex-col gap-4">
          <div className="rounded-xl border border-primary/30 bg-primary/5 px-3 py-2">
            <p className="text-[11px] text-muted-foreground">
              Based on your answers, <span className="font-semibold text-primary">{TIERS[recommendation.tier].name}</span> is
              the fit. {recommendation.reason} This form opens a Supporter account. After you sign in, Account is where
              you choose Professional or Enterprise. No charge is taken on this server.
            </p>
          </div>
          {planNote ? <p className="text-sm text-muted-foreground">{planNote}</p> : null}
          <TierCards
            selected="free"
            recommended={recommendation.tier}
            onSelect={(t) => {
              if (t === "free") {
                setPlanNote(null)
                return
              }
              setPlanNote(
                `${TIERS[t].name} is chosen on the account page after you sign in. This form opens as Supporter. No charge is taken.`,
              )
            }}
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setStep("intent")}
              className="inline-flex items-center gap-1 rounded-xl border border-border px-4 py-2 text-sm text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="h-4 w-4" /> Back
            </button>
            <NeonButton onClick={() => setStep("account")} className="flex-1">
              Continue as Supporter <ArrowRight className="h-4 w-4" />
            </NeonButton>
          </div>
        </div>
      )}

      {/* STEP 3 — Account */}
      {step === "account" && (
        <form onSubmit={createAccount} className="flex flex-col gap-4">
          <AuthField label="Full name" value={name} onChange={setName} autoComplete="name" required />
          <AuthField label="Email" type="email" value={email} onChange={setEmail} autoComplete="email" required />
          <AuthField
            label="Password"
            type="password"
            value={password}
            onChange={setPassword}
            autoComplete="new-password"
            required
          />
          <p className="text-[11px] text-muted-foreground">
            You&apos;re opening a Supporter account. It is free. After you sign in, Account is where you choose
            Professional, which opens the 3D stadium. No charge is taken.
          </p>
          {error && (
            <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setStep("plan")}
              className="inline-flex items-center gap-1 rounded-xl border border-border px-4 py-2 text-sm text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="h-4 w-4" /> Back
            </button>
            <NeonButton type="submit" disabled={loading} className="flex-1">
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Create account"}
            </NeonButton>
          </div>
        </form>
      )}
    </div>
  )
}
