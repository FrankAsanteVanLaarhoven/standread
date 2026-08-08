"use client"

import { cn } from "@/lib/utils"
import { motion } from "framer-motion"
import { ScanSearch, ShieldCheck, TriangleAlert } from "lucide-react"
import { useMemo, useState } from "react"
import { useInvestigation } from "@/lib/client/api"
import type { AssertionStatus, EvidenceFamily } from "@/lib/contracts"
import { useSound } from "./sound-engine"
import { ConfidencePill, DataStateBadge, Glass, Label, LineageChip, Mono } from "./ui"

const FAMILY_LABEL: Record<EvidenceFamily, string> = {
  DOCUMENTS: "Documents",
  PUBLIC_RECORDS: "Public records",
  LICENSED_DATA: "Licensed data",
  SOURCE_SUBMISSIONS: "Source submissions",
  MATCH_EVIDENCE: "Match evidence",
  SOCIAL_PUBLIC_SOURCE: "Public social",
  ENTITY_RELATIONSHIPS: "Entity relationships",
  EDITORIAL_OBSERVATIONS: "Editorial observations",
}

const STATUS_TONE: Record<AssertionStatus, string> = {
  asserted: "text-muted-foreground",
  pending: "text-[color:var(--warning)]",
  corroborated: "text-primary",
  confirmed: "text-primary",
  conflict: "text-[color:var(--destructive)]",
  superseded: "text-muted-foreground line-through",
}

export function Investigation() {
  const { play } = useSound()
  const { data, isLoading } = useInvestigation()
  const inv = data?.data ?? null
  const [activeFinding, setActiveFinding] = useState<string | null>(null)

  const selected = useMemo(
    () => inv?.findings.find((f) => f.id === activeFinding) ?? inv?.findings[0] ?? null,
    [inv, activeFinding],
  )
  const supportingClaims = useMemo(
    () => (inv && selected ? inv.claims.filter((c) => selected.supportingClaimIds.includes(c.id)) : []),
    [inv, selected],
  )
  const totalLineages = supportingClaims.reduce((s, c) => s + c.provenance.independentLineages, 0)

  if (isLoading || !inv) {
    return (
      <div className="flex h-full items-center justify-center px-4 py-6">
        <Glass className="p-6 text-sm text-muted-foreground">Loading case board…</Glass>
      </div>
    )
  }

  return (
    <div className="mx-auto grid max-w-[1400px] grid-cols-1 gap-4 px-4 py-6 xl:grid-cols-[1fr_360px]">
      {/* Findings + supporting claims */}
      <div className="flex flex-col gap-4">
        <Glass strong className="p-5">
          <div className="mb-1 flex items-center gap-2">
            <ScanSearch className="h-4 w-4 text-primary" />
            <Label>Investigation Board · {inv.caseId}</Label>
            <DataStateBadge state={inv.dataState} className="ml-auto" />
          </div>
          <h2 className="text-xl font-semibold tracking-tight text-balance">{inv.title}</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            {inv.subject} · status: {inv.status} · opened {new Date(inv.openedAt).toLocaleDateString()}
          </p>
        </Glass>

        {/* Findings */}
        <div className="grid gap-3 md:grid-cols-2">
          {inv.findings.map((f, i) => {
            const on = selected?.id === f.id
            return (
              <motion.button
                key={f.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.05 }}
                onMouseEnter={() => play("hover")}
                onClick={() => {
                  play("click")
                  setActiveFinding(f.id)
                }}
                className={cn(
                  "flex flex-col gap-2 rounded-xl border p-4 text-left transition-all",
                  on ? "border-primary/60 bg-primary/[0.07] neon-halo" : "border-border bg-input/20 hover:border-primary/30",
                )}
              >
                <div className="flex items-center gap-2">
                  <Mono className="text-[10px] text-muted-foreground">{f.id.toUpperCase()}</Mono>
                  <ConfidencePill state={f.confidence} className="ml-auto" />
                </div>
                <p className="text-sm leading-relaxed">{f.statement}</p>
                <Label>{f.supportingClaimIds.length} supporting claim(s)</Label>
              </motion.button>
            )
          })}
        </div>

        {/* Supporting claims for the selected finding */}
        {selected && (
          <Glass className="p-5">
            <div className="mb-3 flex items-center gap-2">
              {totalLineages >= 2 ? (
                <ShieldCheck className="h-4 w-4 text-primary" />
              ) : (
                <TriangleAlert className="h-4 w-4 text-[color:var(--warning)]" />
              )}
              <h3 className="text-sm font-semibold tracking-tight">Evidence chain</h3>
              <LineageChip count={totalLineages} className="ml-auto" />
            </div>
            <div className="flex flex-col gap-2.5">
              {supportingClaims.map((c, i) => (
                <motion.div
                  key={c.id}
                  initial={{ opacity: 0, x: -8 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: i * 0.05 }}
                  className="rounded-xl border border-border bg-input/20 p-3"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md border border-primary/30 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                      {FAMILY_LABEL[c.family]}
                    </span>
                    <span className={cn("text-[10px] font-semibold uppercase tracking-wider", STATUS_TONE[c.status])}>
                      {c.status}
                    </span>
                    <span className="ml-auto">
                      <LineageChip count={c.provenance.independentLineages} />
                    </span>
                  </div>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{c.statement}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-[10px] text-muted-foreground">
                    <span>src · {c.provenance.sourceName}</span>
                    <span>·</span>
                    <span>{new Date(c.provenance.assertedAt).toLocaleTimeString()}</span>
                    {c.provenance.warnings.map((w) => (
                      <span key={w} className="rounded bg-[color:var(--warning)]/15 px-1.5 py-0.5 text-[color:var(--warning)]">
                        {w}
                      </span>
                    ))}
                  </div>
                </motion.div>
              ))}
              <p className="mt-1 border-t border-border pt-3 text-sm">
                <span className="font-semibold">Standing: </span>
                <span className={totalLineages >= 2 ? "text-primary" : "text-[color:var(--warning)]"}>
                  {totalLineages >= 2
                    ? "Independently corroborated — safe to surface as a supported finding."
                    : "Single lineage — surface only with an explicit unverified caveat."}
                </span>
              </p>
            </div>
          </Glass>
        )}
      </div>

      {/* Reasoning trace (not a chatbot) */}
      <Glass strong className="flex h-fit flex-col p-4">
        <Label>Reasoning trace</Label>
        <div className="mt-3 flex flex-col gap-2">
          {inv.reasoningTrace.map((r, i) => (
            <motion.div
              key={i}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.06 }}
              className="flex items-start gap-3 rounded-xl border border-border bg-input/20 p-3"
            >
              <Mono className="mt-0.5 text-[11px] text-primary">{r.at}</Mono>
              <p className="text-xs leading-relaxed text-muted-foreground">{r.step}</p>
            </motion.div>
          ))}
        </div>
        <p className="mt-3 text-[10px] leading-relaxed text-muted-foreground">
          Every step is an auditable transition. Findings resolve only through independent, admissible
          evidence families — no sensitive-class ingestion is wired until legal controls exist.
        </p>
      </Glass>
    </div>
  )
}
