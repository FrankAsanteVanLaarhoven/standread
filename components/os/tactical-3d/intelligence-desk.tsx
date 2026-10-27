"use client"

import { UpgradeGate } from "@/components/auth/upgrade-gate"
import { useViewer } from "@/components/auth/tier-context"
import { cn } from "@/lib/utils"
import { Brain, Copy, Lightbulb, Send, Share2, Sparkles, Trash2 } from "lucide-react"
import { useCallback, useEffect, useMemo, useState } from "react"
import {
  type BoardContext,
  type IntelRequest,
  LENSES,
  type LensId,
  type ModelReading,
  buildBrief,
  getLens,
  loadRequests,
  requestToText,
  saveRequests,
} from "@/lib/tactical/intel"
import { Label, Mono } from "../ui"

/**
 * Hypothesis Intelligence Desk — a multi-lens request menu. Pick the lens that
 * matches who you are, pose a hypothesis about the current board, and get a
 * structured, provenance-honest reasoning brief you can save, copy, or share.
 */
export function IntelligenceDesk({ context }: { context: BoardContext }) {
  const { can } = useViewer()
  const canGenerate = can("intel.generate")
  const [lens, setLens] = useState<LensId>("coach")
  const [hypothesis, setHypothesis] = useState("")
  const [requests, setRequests] = useState<IntelRequest[]>([])
  const [openId, setOpenId] = useState<string | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [model, setModel] = useState("")
  const [link, setLink] = useState<{ configured: boolean; model: string; models: { id: string; label: string }[]; note: string } | null>(null)

  useEffect(() => {
    setRequests(loadRequests())
  }, [])

  useEffect(() => {
    if (!canGenerate) return
    let alive = true
    fetch("/api/intelligence/link")
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (!alive || !data?.models) return
        setLink(data)
        setModel(data.model)
      })
      .catch(() => {
        /* The scaffold still works when the link cannot be read. */
      })
    return () => {
      alive = false
    }
  }, [canGenerate])

  const activeLens = getLens(lens)
  const brief = useMemo(() => buildBrief(lens, hypothesis, context), [lens, hypothesis, context])

  const persist = useCallback((next: IntelRequest[]) => {
    setRequests(next)
    saveRequests(next)
  }, [])

  const submit = useCallback(async () => {
    if (!canGenerate || pending) return
    setPending(true)
    let modelReading: ModelReading | undefined
    if (link?.configured) {
      try {
        const response = await fetch("/api/intelligence/read", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ lens, hypothesis, model, context }),
        })
        const body = await response.json()
        if (typeof body?.text === "string") {
          modelReading = {
            state: body.state === "MODEL_READING" ? "MODEL_READING" : "UNAVAILABLE",
            model: typeof body.model === "string" ? body.model : null,
            text: body.text,
          }
        }
      } catch {
        modelReading = {
          state: "UNAVAILABLE",
          model: null,
          text: "The model link did not answer. This brief stays the reasoning scaffold.",
        }
      }
    }
    const req: IntelRequest = {
      id: `intel-${Date.now().toString(36)}`,
      createdAt: Date.now(),
      lens,
      hypothesis: hypothesis.trim(),
      context,
      brief: buildBrief(lens, hypothesis, context),
      provenance: "HYPOTHESIS",
      modelReading,
    }
    persist([req, ...requests])
    setOpenId(req.id)
    setHypothesis("")
    setPending(false)
  }, [canGenerate, pending, link, lens, hypothesis, model, context, requests, persist])

  const remove = useCallback(
    (id: string) => persist(requests.filter((r) => r.id !== id)),
    [requests, persist],
  )

  const copy = useCallback(async (r: IntelRequest) => {
    try {
      await navigator.clipboard.writeText(requestToText(r))
      setCopiedId(r.id)
      setTimeout(() => setCopiedId(null), 1500)
    } catch {
      /* clipboard blocked — no-op */
    }
  }, [])

  const share = useCallback(async (r: IntelRequest) => {
    const text = requestToText(r)
    const nav = navigator as Navigator & { share?: (d: { title: string; text: string }) => Promise<void> }
    if (nav.share) {
      try {
        await nav.share({ title: "Hypothesis Intelligence Brief", text })
        return
      } catch {
        /* cancelled — fall through to copy */
      }
    }
    try {
      await navigator.clipboard.writeText(text)
      setCopiedId(r.id)
      setTimeout(() => setCopiedId(null), 1500)
    } catch {
      /* no-op */
    }
  }, [])

  if (!canGenerate) {
    return (
      <div className="flex w-full flex-col gap-3 overflow-y-auto p-3">
        <UpgradeGate feature="The hypothesis desk" />
      </div>
    )
  }

  return (
    <div className="flex w-full flex-col gap-4 overflow-y-auto p-3 text-foreground">
      {/* Intro */}
      <div className="rounded-lg border border-primary/30 bg-primary/5 p-2.5">
        <div className="flex items-center gap-1.5">
          <Brain className="h-3.5 w-3.5 text-primary" />
          <span className="text-xs font-semibold uppercase tracking-wider">Hypothesis Intelligence</span>
        </div>
        <Mono className="mt-1 block text-[9px] leading-relaxed text-muted-foreground">
          Pose a question about this board through your lens. You get a reasoning brief — a thinking tool, tagged
          HYPOTHESIS, never presented as observed data.
          {link ? ` ${link.note}` : ""}
        </Mono>
      </div>

      {link?.configured && (
        <section>
          <Label>Model</Label>
          <select
            aria-label="Model"
            value={model}
            onChange={(event) => setModel(event.target.value)}
            className="mt-1.5 w-full rounded-lg border border-border bg-input px-2.5 py-2 text-xs outline-none focus:border-primary/60"
          >
            {link.models.map((choice) => (
              <option key={choice.id} value={choice.id}>
                {choice.label}
              </option>
            ))}
          </select>
        </section>
      )}

      {/* Lens selector */}
      <section>
        <Label>Your lens</Label>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {LENSES.map((l) => (
            <button
              key={l.id}
              onClick={() => setLens(l.id)}
              className={cn(
                "rounded-full border px-2.5 py-1 text-[11px] transition-colors",
                lens === l.id
                  ? "border-primary/60 bg-primary/15 text-primary"
                  : "border-border text-muted-foreground hover:border-primary/40 hover:text-foreground",
              )}
            >
              {l.label}
            </button>
          ))}
        </div>
        <Mono className="mt-1.5 block text-[9px] leading-relaxed text-muted-foreground">{activeLens.angle}</Mono>
      </section>

      {/* Hypothesis input */}
      <section>
        <Label>Your hypothesis</Label>
        <textarea
          value={hypothesis}
          onChange={(e) => setHypothesis(e.target.value)}
          placeholder={activeLens.prompts[0]}
          rows={3}
          className="mt-1.5 w-full resize-none rounded-lg border border-border bg-input px-2.5 py-2 text-xs leading-relaxed outline-none focus:border-primary/60"
        />
        {/* Prompt suggestions for this lens */}
        <div className="mt-1.5 space-y-1">
          {activeLens.prompts.map((p) => (
            <button
              key={p}
              onClick={() => setHypothesis(p)}
              className="flex w-full items-start gap-1.5 rounded-md border border-border/60 px-2 py-1 text-left text-[10px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
            >
              <Lightbulb className="mt-0.5 h-3 w-3 shrink-0 text-primary/70" />
              {p}
            </button>
          ))}
        </div>
        <button
          onClick={() => void submit()}
          disabled={pending}
          className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-primary/50 bg-primary/15 px-3 py-2 text-xs font-medium text-primary transition-colors hover:bg-primary/25 disabled:opacity-50"
        >
          <Send className="h-3.5 w-3.5" /> {pending ? "Asking the model…" : "Generate brief"}
        </button>
      </section>

      {/* Live preview of the brief for the current input */}
      <section>
        <Label>Preview</Label>
        <BriefBody brief={brief} />
      </section>

      {/* Saved requests */}
      {requests.length > 0 && (
        <section>
          <Label>Saved requests ({requests.length})</Label>
          <ul className="mt-1.5 space-y-1.5">
            {requests.map((r) => {
              const l = getLens(r.lens)
              const open = openId === r.id
              return (
                <li key={r.id} className="rounded-lg border border-border">
                  <div className="flex items-center gap-2 px-2 py-1.5">
                    <button onClick={() => setOpenId(open ? null : r.id)} className="flex min-w-0 flex-1 items-center gap-1.5 text-left">
                      <Sparkles className="h-3 w-3 shrink-0 text-primary/70" />
                      <span className="truncate text-[11px]">{r.hypothesis || l.prompts[0]}</span>
                    </button>
                    <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[8px] uppercase text-muted-foreground">
                      {l.label}
                    </span>
                  </div>
                  {open && (
                    <div className="border-t border-border p-2">
                      <BriefBody brief={r.brief} reading={r.modelReading} />
                      <div className="mt-2 flex items-center gap-1.5">
                        <ActionBtn onClick={() => copy(r)} label={copiedId === r.id ? "Copied" : "Copy"} icon={Copy} />
                        <ActionBtn onClick={() => share(r)} label="Share" icon={Share2} />
                        <button
                          onClick={() => remove(r.id)}
                          aria-label="Delete request"
                          className="ml-auto text-muted-foreground hover:text-destructive"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      )}
    </div>
  )
}

function BriefBody({ brief, reading }: { brief: ReturnType<typeof buildBrief>; reading?: ModelReading }) {
  return (
    <div className="mt-1.5 space-y-2 rounded-lg border border-border bg-background/40 p-2.5">
      <div>
        <Mono className="text-[9px] uppercase text-primary/80">{brief.claimLabel}</Mono>
        <p className="mt-0.5 text-[11px] leading-relaxed text-foreground">{brief.claim}</p>
      </div>
      <BriefList title="Assumptions" items={brief.assumptions} tone="muted" />
      <BriefList title="Would support it" items={brief.evidenceFor} tone="pos" />
      <BriefList title="Would weaken it" items={brief.evidenceAgainst} tone="neg" />
      <div>
        <Mono className="text-[9px] uppercase text-muted-foreground">Counter-view</Mono>
        <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">{brief.counterView}</p>
      </div>
      <div>
        <Mono className="text-[9px] uppercase text-muted-foreground">Falsifiable</Mono>
        <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">{brief.falsifiable}</p>
      </div>
      {reading && (
        <div>
          <Mono className="text-[9px] uppercase text-amber-400/90">
            Model reading{reading.model ? ` · ${reading.model}` : ""} — not an observation
          </Mono>
          <p className="mt-0.5 text-[11px] leading-relaxed text-foreground">{reading.text}</p>
        </div>
      )}
      <div className="flex items-center gap-1.5 pt-0.5">
        <span
          className={cn(
            "rounded-full px-1.5 py-0.5 text-[8px] uppercase",
            brief.confidence === "moderate" ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground",
          )}
        >
          {brief.confidence} confidence
        </span>
        <span className="rounded-full bg-amber-400/10 px-1.5 py-0.5 text-[8px] uppercase text-amber-400/90">
          Hypothesis
        </span>
      </div>
    </div>
  )
}

function BriefList({ title, items, tone }: { title: string; items: string[]; tone: "muted" | "pos" | "neg" }) {
  const dot = tone === "pos" ? "text-primary" : tone === "neg" ? "text-destructive/80" : "text-muted-foreground"
  return (
    <div>
      <Mono className="text-[9px] uppercase text-muted-foreground">{title}</Mono>
      <ul className="mt-0.5 space-y-0.5">
        {items.map((it, i) => (
          <li key={i} className="flex items-start gap-1.5 text-[10px] leading-relaxed text-muted-foreground">
            <span className={cn("mt-1 h-1 w-1 shrink-0 rounded-full bg-current", dot)} />
            {it}
          </li>
        ))}
      </ul>
    </div>
  )
}

function ActionBtn({ onClick, label, icon: Icon }: { onClick: () => void; label: string; icon: typeof Copy }) {
  return (
    <button
      onClick={onClick}
      className="flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[10px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
    >
      <Icon className="h-3 w-3" /> {label}
    </button>
  )
}
