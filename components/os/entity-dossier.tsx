"use client"

import { AnimatePresence, motion } from "framer-motion"
import {
  Activity,
  ArrowLeft,
  ArrowLeftRight,
  Banknote,
  Building2,
  FileSignature,
  Globe,
  Handshake,
  HeartPulse,
  MapPin,
  Network,
  Plane,
  Shield,
  Sparkles,
  Trophy,
  User,
  Users,
  X,
} from "lucide-react"
import { useEffect, useState } from "react"
import type {
  BrandChannel,
  CommercialDeal,
  EntityKind,
  EntityRef,
  MoneyEstimate,
  TransferRecord,
} from "@/lib/contracts"
import { useEntityDossier } from "@/lib/client/api"
import { useSound } from "./sound-engine"
import { EntityGraphOverlay } from "./entity-graph"
import { EvidenceCoverage, Fact, LineageProvider } from "./evidence-drawer"
import { DataStateBadge, Glass, Label, Mono, NeonButton } from "./ui"

export type EntityTarget = { kind: EntityKind; id: string }

/* ------------------------------------------------------------------ */
/* Small building blocks                                               */
/* ------------------------------------------------------------------ */

function MoneyCard({
  title,
  money,
  icon: Icon,
  fieldId,
}: {
  title: string
  money: MoneyEstimate | null
  icon: typeof Banknote
  fieldId?: string
}) {
  const valueEl = money ? <Mono className="text-2xl font-bold text-primary">{money.display}</Mono> : null
  return (
    <Glass className="flex flex-col gap-2 p-4">
      <div className="flex items-center justify-between">
        <Label className="flex items-center gap-1.5">
          <Icon className="h-3.5 w-3.5" /> {title}
        </Label>
        {money && <DataStateBadge state={money.dataState} />}
      </div>
      {money ? (
        <>
          {fieldId ? <Fact fieldId={fieldId}>{valueEl}</Fact> : valueEl}
          <p className="text-[11px] leading-relaxed text-muted-foreground">{money.method}</p>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">Not available.</p>
      )}
    </Glass>
  )
}

function Row({ label, value, fieldId }: { label: string; value: React.ReactNode; fieldId?: string }) {
  const content = value ?? <span className="text-muted-foreground">—</span>
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-border/40 py-2 last:border-0">
      <Label>{label}</Label>
      <div className="text-right text-sm font-medium">
        {fieldId && value != null ? (
          <Fact fieldId={fieldId} inline>
            {content}
          </Fact>
        ) : (
          content
        )}
      </div>
    </div>
  )
}

const TRANSFER_LABEL: Record<TransferRecord["direction"], string> = {
  in: "In",
  out: "Out",
  "loan-in": "Loan in",
  "loan-out": "Loan out",
}

function TransferRow({ t, onOpen }: { t: TransferRecord; onOpen: (target: EntityTarget) => void }) {
  const dirTone = t.direction === "in" || t.direction === "loan-in" ? "text-primary" : "text-muted-foreground"
  return (
    <div className="flex items-center justify-between gap-3 border-b border-border/40 py-2 last:border-0">
      <div className="flex min-w-0 items-center gap-2">
        <span className={`shrink-0 rounded bg-secondary/60 px-1.5 py-0.5 text-[9px] font-semibold uppercase ${dirTone}`}>
          {TRANSFER_LABEL[t.direction]}
        </span>
        {t.counterpartyRef ? (
          <button
            onClick={() => onOpen({ kind: t.counterpartyRef!.kind, id: t.counterpartyRef!.id })}
            className="truncate text-sm font-medium transition-colors hover:text-primary"
          >
            {t.counterparty}
          </button>
        ) : (
          <span className="truncate text-sm font-medium">{t.counterparty}</span>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {t.season && <Mono className="text-[10px] text-muted-foreground">{t.season}</Mono>}
        {t.fee && <Mono className="text-xs font-bold text-primary">{t.fee.display}</Mono>}
        <DataStateBadge state={t.dataState} />
      </div>
    </div>
  )
}

const DEAL_LABEL: Record<CommercialDeal["kind"], string> = {
  "shirt-sponsor": "Shirt Sponsor",
  "kit-supplier": "Kit Supplier",
  endorsement: "Endorsement",
  royalty: "Royalty",
  "naming-rights": "Naming Rights",
  broadcast: "Broadcast",
}

function DealCard({ deal }: { deal: CommercialDeal }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-border/60 bg-input/30 px-3 py-2.5">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="truncate text-sm font-semibold">{deal.partner}</span>
          <span className="shrink-0 rounded bg-secondary/60 px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wide text-secondary-foreground">
            {DEAL_LABEL[deal.kind]}
          </span>
        </div>
        {deal.term && <Mono className="text-[10px] text-muted-foreground">{deal.term}</Mono>}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {deal.value && <Mono className="text-sm font-bold text-primary">{deal.value.display}</Mono>}
        <DataStateBadge state={deal.dataState} />
      </div>
    </div>
  )
}

function BrandRow({ brand }: { brand: BrandChannel[] }) {
  if (!brand.length) return null
  return (
    <div className="flex flex-wrap gap-2">
      {brand.map((b) => (
        <a
          key={b.platform + b.handle}
          href={b.url}
          target="_blank"
          rel="noreferrer noopener"
          className="flex items-center gap-1.5 rounded-lg border border-border/60 bg-input/30 px-2.5 py-1.5 text-xs font-medium transition-colors hover:border-primary/50 hover:text-primary"
        >
          <Globe className="h-3 w-3" />
          {b.platform === "website" ? "Website" : `@${b.handle}`}
        </a>
      ))}
    </div>
  )
}

function RefTile({ r, onOpen }: { r: EntityRef; onOpen: (t: EntityTarget) => void }) {
  const { play } = useSound()
  return (
    <button
      onMouseEnter={() => play("hover")}
      onClick={() => {
        play("open")
        onOpen({ kind: r.kind, id: r.id })
      }}
      className="flex items-center gap-3 rounded-lg border border-border/50 bg-input/20 p-2 text-left transition-colors hover:border-primary/50 hover:bg-input/40"
    >
      <div className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full bg-secondary/50">
        {r.image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={r.image || "/placeholder.svg"} alt="" className="h-full w-full object-cover" crossOrigin="anonymous" />
        ) : (
          <User className="h-4 w-4 text-muted-foreground" />
        )}
      </div>
      <div className="min-w-0">
        <div className="truncate text-sm font-medium">{r.name}</div>
        <Mono className="truncate text-[10px] text-muted-foreground">{r.subtitle}</Mono>
      </div>
    </button>
  )
}

/* ------------------------------------------------------------------ */
/* Positioning pitch marker                                            */
/* ------------------------------------------------------------------ */

function PitchMarker({ x, y, label }: { x: number; y: number; label: string }) {
  return (
    <div className="relative aspect-[3/2] w-full overflow-hidden rounded-xl border border-border/60 bg-gradient-to-b from-primary/5 to-input/20">
      {/* pitch lines */}
      <div className="absolute inset-3 rounded border border-border/50" />
      <div className="absolute inset-y-3 left-1/2 w-px -translate-x-1/2 bg-border/50" />
      <div className="absolute left-1/2 top-1/2 h-12 w-12 -translate-x-1/2 -translate-y-1/2 rounded-full border border-border/50" />
      <motion.div
        initial={{ scale: 0, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: "spring", stiffness: 260, damping: 18, delay: 0.1 }}
        className="absolute -translate-x-1/2 -translate-y-1/2"
        style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
      >
        <div className="grid place-items-center">
          <span className="absolute h-6 w-6 animate-ping rounded-full bg-primary/40" />
          <span className="relative grid h-5 w-5 place-items-center rounded-full bg-primary text-[9px] font-bold text-primary-foreground neon-halo">
            <MapPin className="h-3 w-3" />
          </span>
          <span className="absolute top-6 whitespace-nowrap rounded bg-background/80 px-1.5 py-0.5 text-[9px] font-medium">
            {label}
          </span>
        </div>
      </motion.div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Dossier body                                                        */
/* ------------------------------------------------------------------ */

function DossierBody({ target, onOpen }: { target: EntityTarget; onOpen: (t: EntityTarget) => void }) {
  const { data, isLoading } = useEntityDossier(target)
  const dossier = data?.data

  if (isLoading || !dossier) {
    return (
      <div className="grid flex-1 place-items-center py-24">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary/30 border-t-primary" />
          <Mono className="text-xs text-muted-foreground">Assembling dossier…</Mono>
        </div>
      </div>
    )
  }

  if (dossier.kind === "club") {
    return (
      <LineageProvider lineage={dossier.lineage}>
      <div className="flex flex-col gap-5">
        {/* Identity */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <div className="grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-2xl border border-border/60 bg-input/30">
            {dossier.badge ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={dossier.badge || "/placeholder.svg"} alt={`${dossier.name} badge`} className="h-full w-full object-contain p-1.5" crossOrigin="anonymous" />
            ) : (
              <Shield className="h-8 w-8 text-muted-foreground" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-primary" />
              <Label>Club Dossier</Label>
              <DataStateBadge state={dossier.dataState} />
            </div>
            <h2 className="mt-1 text-2xl font-bold tracking-tight text-balance">{dossier.name}</h2>
            <Mono className="text-xs text-muted-foreground">
              {[dossier.competition, dossier.country].filter(Boolean).join(" · ")}
            </Mono>
          </div>
          <BrandRow brand={dossier.brand} />
        </div>

        {/* Valuation */}
        <div className="grid gap-3 sm:grid-cols-2">
          <MoneyCard title="Enterprise Value" money={dossier.clubValue} icon={Banknote} fieldId="valuation.clubValue" />
          <MoneyCard title="Squad Value" money={dossier.squadValue} icon={Users} fieldId="valuation.squadValue" />
        </div>

        <div className="grid gap-5 lg:grid-cols-2">
          {/* Identity facts */}
          <Glass className="p-4">
            <Label className="mb-2 flex items-center gap-1.5">
              <Shield className="h-3.5 w-3.5" /> Identity
            </Label>
            <Row label="Founded" value={dossier.formedYear} fieldId="identity.formedYear" />
            <Row label="Stadium" value={dossier.stadium} fieldId="identity.stadium" />
            <Row label="Capacity" value={dossier.stadiumCapacity?.toLocaleString()} fieldId="identity.stadiumCapacity" />
            <Row label="Country" value={dossier.country} fieldId="identity.country" />
            {dossier.ownership && (
              <>
                <Row
                  label="Owner"
                  value={dossier.ownership.owner}
                  fieldId={dossier.lineage["ownership.owner"] ? "ownership.owner" : undefined}
                />
                <Row label="Structure" value={<span className="capitalize">{dossier.ownership.structure.replace("-", " ")}</span>} />
              </>
            )}
            {dossier.bio && <p className="mt-3 line-clamp-4 text-[12px] leading-relaxed text-muted-foreground">{dossier.bio}</p>}
          </Glass>

          {/* Commercial */}
          <Glass className="p-4">
            <Label className="mb-3 flex items-center gap-1.5">
              <Handshake className="h-3.5 w-3.5" /> Sponsors, Rights & Royalties
            </Label>
            <div className="flex flex-col gap-2">
              {dossier.deals.length ? dossier.deals.map((d) => <DealCard key={d.id} deal={d} />) : <p className="text-sm text-muted-foreground">No deals on record.</p>}
            </div>
          </Glass>
        </div>

        {/* Transfers */}
        {dossier.transfers.length > 0 && (
          <Glass className="p-4">
            <Label className="mb-2 flex items-center gap-1.5">
              <ArrowLeftRight className="h-3.5 w-3.5" /> Recent Transfers
            </Label>
            <div>
              {dossier.transfers.map((t) => (
                <TransferRow key={t.id} t={t} onOpen={onOpen} />
              ))}
            </div>
          </Glass>
        )}

        {/* Roster */}
        <Glass className="p-4">
          <Label className="mb-3 flex items-center gap-1.5">
            <Users className="h-3.5 w-3.5" /> Squad · {dossier.players.length} players
          </Label>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {dossier.players.map((r) => (
              <RefTile key={r.id} r={r} onOpen={onOpen} />
            ))}
          </div>
        </Glass>

        {dossier.staff.length > 0 && (
          <Glass className="p-4">
            <Label className="mb-3 flex items-center gap-1.5">
              <User className="h-3.5 w-3.5" /> Backroom Staff · {dossier.staff.length}
            </Label>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {dossier.staff.map((r) => (
                <RefTile key={r.id} r={r} onOpen={onOpen} />
              ))}
            </div>
          </Glass>
        )}

        {/* Dossier-wide evidence audit */}
        <EvidenceCoverage lineage={dossier.lineage} />
      </div>
      </LineageProvider>
    )
  }

  // Person dossier
  const p = dossier
  const visaTone =
    p.eligibility.workAuthorisation.status === "visa-required"
      ? "text-destructive"
      : p.eligibility.workAuthorisation.status === "domestic" || p.eligibility.workAuthorisation.status === "eu-freedom"
        ? "text-primary"
        : "text-muted-foreground"

  return (
    <LineageProvider lineage={p.lineage}>
    <div className="flex flex-col gap-5">
      {/* Identity */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
        <div className="grid h-24 w-24 shrink-0 place-items-center overflow-hidden rounded-2xl border border-border/60 bg-input/30">
          {p.image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={p.image || "/placeholder.svg"} alt={p.name} className="h-full w-full object-cover" crossOrigin="anonymous" />
          ) : (
            <User className="h-9 w-9 text-muted-foreground" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <User className="h-4 w-4 text-primary" />
            <Label>{p.kind === "player" ? "Player Dossier" : "Staff Dossier"}</Label>
            <DataStateBadge state={p.dataState} />
          </div>
          <h2 className="mt-1 text-2xl font-bold tracking-tight text-balance">{p.name}</h2>
          <Mono className="text-xs text-muted-foreground">
            {[p.role, p.club].filter(Boolean).join(" · ")}
          </Mono>
          <div className="mt-2 flex flex-wrap gap-2">
            {p.club && p.clubId && (
              <NeonButton variant="outline" className="h-7 px-2.5 text-[11px]" sound="open" onClick={() => onOpen({ kind: "club", id: p.clubId! })}>
                <Building2 className="h-3 w-3" /> Open club
              </NeonButton>
            )}
          </div>
          <BrandRow brand={p.brand} />
        </div>
        {p.marketValue && (
          <div className="rounded-xl border border-primary/40 bg-primary/5 p-3 text-center neon-halo">
            <Label className="justify-center">Market Value</Label>
            <Fact fieldId="valuation.marketValue">
              <Mono className="mt-1 block text-2xl font-bold text-primary">{p.marketValue.display}</Mono>
            </Fact>
            <DataStateBadge state={p.marketValue.dataState} />
          </div>
        )}
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Positioning */}
        {p.positioning && (
          <Glass className="p-4">
            <div className="mb-3 flex items-center justify-between">
              <Label className="flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5" /> Positioning
              </Label>
              <DataStateBadge state={p.positioning.dataState} />
            </div>
            <PitchMarker x={p.positioning.x} y={p.positioning.y} label={p.positioning.position} />
            <div className="mt-3">
              <Row label="Position" value={p.positioning.position} fieldId="positioning.position" />
              <Row label="Preferred foot" value={<span className="capitalize">{p.positioning.foot}</span>} fieldId="positioning.foot" />
              <Row label="Shirt" value={p.positioning.shirtNumber ? `#${p.positioning.shirtNumber}` : null} />
            </div>
          </Glass>
        )}

        {/* Profile facts */}
        <Glass className="p-4">
          <Label className="mb-2 flex items-center gap-1.5">
            <User className="h-3.5 w-3.5" /> Profile
          </Label>
          <Row label="Date of birth" value={p.dateOfBirth} fieldId="identity.dateOfBirth" />
          <Row label="Age" value={p.age} />
          <Row label="Height" value={p.height} fieldId="identity.height" />
          <Row label="Weight" value={p.weight} />
          {p.bio && <p className="mt-3 line-clamp-4 text-[12px] leading-relaxed text-muted-foreground">{p.bio}</p>}
        </Glass>
      </div>

      {/* Performance & availability */}
      {p.performance && (
        <Glass className="p-4">
          <div className="mb-2 flex items-center justify-between">
            <Label className="flex items-center gap-1.5">
              <Activity className="h-3.5 w-3.5" /> Performance{p.performance.season ? ` · ${p.performance.season}` : ""}
            </Label>
            <DataStateBadge state={p.performance.dataState} />
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { k: "Apps", v: p.performance.appearances, f: "performance.appearances" },
              { k: "Goals", v: p.performance.goals, f: "performance.goals" },
              { k: "Assists", v: p.performance.assists, f: "performance.assists" },
              { k: "Minutes", v: p.performance.minutes, f: "performance.minutes" },
            ].map((s) => (
              <div key={s.k} className="rounded-lg border border-border/50 bg-input/20 p-2.5 text-center">
                <Label className="justify-center">{s.k}</Label>
                <Fact fieldId={p.lineage[s.f] ? s.f : "__none"}>
                  <Mono className="mt-0.5 block text-lg font-bold">{s.v ?? "—"}</Mono>
                </Fact>
              </div>
            ))}
          </div>
          <div className="mt-3">
            <Row
              label="Availability"
              value={<span className="capitalize">{p.performance.availability}</span>}
              fieldId={p.lineage["performance.availability"] ? "performance.availability" : undefined}
            />
          </div>
          {p.performance.injuries.length > 0 && (
            <div className="mt-3 space-y-2">
              <Label className="flex items-center gap-1.5">
                <HeartPulse className="h-3.5 w-3.5" /> Injury record
              </Label>
              {p.performance.injuries.map((inj) => (
                <div key={inj.id} className="flex items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">{inj.description}</div>
                    <Mono className="text-[10px] text-muted-foreground">
                      {[inj.since && `since ${inj.since}`, inj.expectedReturn && `est. return ${inj.expectedReturn}`].filter(Boolean).join(" · ")}
                    </Mono>
                  </div>
                  <DataStateBadge state={inj.dataState} />
                </div>
              ))}
            </div>
          )}
        </Glass>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Contract */}
        <Glass className="p-4">
          <div className="mb-2 flex items-center justify-between">
            <Label className="flex items-center gap-1.5">
              <FileSignature className="h-3.5 w-3.5" /> Contract & Deal
            </Label>
            <DataStateBadge state={p.contract.dataState} />
          </div>
          <Row label="Club" value={p.contract.club} />
          <Row label="Since" value={p.contract.since} fieldId={p.lineage["contract.since"] ? "contract.since" : undefined} />
          <Row label="Until" value={p.contract.until} fieldId={p.lineage["contract.until"] ? "contract.until" : undefined} />
          <Row label="Wage" value={p.contract.wage} fieldId={p.lineage["contract.wage"] ? "contract.wage" : undefined} />
          <Row
            label="Release clause"
            value={p.contract.releaseClause ? <span className="text-primary">{p.contract.releaseClause.display}</span> : null}
            fieldId={p.lineage["contract.releaseClause"] ? "contract.releaseClause" : undefined}
          />
          <Row label="Status" value={<span className="capitalize">{p.contract.status}</span>} />
          {p.agent && (
            <div className="mt-3 flex items-center justify-between rounded-lg border border-border/60 bg-input/30 px-3 py-2">
              <div>
                <Label>Representation</Label>
                <div>
                  <Fact fieldId={p.lineage["representation.agent"] ? "representation.agent" : "__none"} inline>
                    <span className="text-sm font-medium">{p.agent.name}</span>
                  </Fact>
                  {p.agent.agency && <Mono className="ml-1 text-[10px] text-muted-foreground">{p.agent.agency}</Mono>}
                </div>
              </div>
              <DataStateBadge state={p.agent.dataState} />
            </div>
          )}
        </Glass>

        {/* Citizenship + visa */}
        <Glass className="p-4">
          <div className="mb-2 flex items-center justify-between">
            <Label className="flex items-center gap-1.5">
              <Plane className="h-3.5 w-3.5" /> Citizenship & Work Authorisation
            </Label>
            <DataStateBadge state={p.eligibility.workAuthorisation.dataState} />
          </div>
          <Row label="Nationality" value={p.eligibility.nationality} />
          <Row label="Birthplace" value={p.eligibility.birthLocation} />
          <Row
            label="Citizenships"
            value={p.eligibility.citizenships.length ? p.eligibility.citizenships.join(", ") : null}
          />
          <div className="mt-3 rounded-lg border border-border/60 bg-input/30 p-3">
            <Label className="flex items-center gap-1.5">
              <Plane className="h-3 w-3" /> Visa / Permit
            </Label>
            <Fact fieldId={p.lineage["immigration.workAuthorisation"] ? "immigration.workAuthorisation" : "__none"} inline>
              <span className={`mt-1 inline-block text-sm font-semibold capitalize ${visaTone}`}>
                {p.eligibility.workAuthorisation.status.replace("-", " ")}
              </span>
            </Fact>
            <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">{p.eligibility.workAuthorisation.note}</p>
          </div>
        </Glass>
      </div>

      {/* Transfer history */}
      {p.transferHistory.length > 0 && (
        <Glass className="p-4">
          <Label className="mb-2 flex items-center gap-1.5">
            <ArrowLeftRight className="h-3.5 w-3.5" /> Transfer History
          </Label>
          <div>
            {p.transferHistory.map((t) => (
              <TransferRow key={t.id} t={t} onOpen={onOpen} />
            ))}
          </div>
        </Glass>
      )}

      {/* Honours */}
      {p.honours.length > 0 && (
        <Glass className="p-4">
          <Label className="mb-3 flex items-center gap-1.5">
            <Trophy className="h-3.5 w-3.5" /> Honours
          </Label>
          <div className="flex flex-wrap gap-2">
            {p.honours.map((h) => (
              <span key={h.id} className="flex items-center gap-1.5 rounded-lg border border-border/60 bg-input/30 px-2.5 py-1.5 text-xs font-medium">
                <Trophy className="h-3 w-3 text-primary" />
                {h.title}
                {h.year && <Mono className="text-[10px] text-muted-foreground">{h.year}</Mono>}
              </span>
            ))}
          </div>
        </Glass>
      )}

      {/* Agent: represented players + deal graph */}
      {p.representedPlayers.length > 0 && (
        <Glass className="p-4">
          <Label className="mb-3 flex items-center gap-1.5">
            <Network className="h-3.5 w-3.5" /> Represented Players · {p.representedPlayers.length}
          </Label>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {p.representedPlayers.map((r) => (
              <RefTile key={r.id} r={r} onOpen={onOpen} />
            ))}
          </div>
          {p.dealGraph.length > 0 && (
            <div className="mt-3 space-y-1.5">
              <Label>Deal graph</Label>
              {p.dealGraph.map((e) => (
                <div key={e.id} className="flex items-center justify-between gap-2 rounded-lg border border-border/50 bg-input/20 px-3 py-1.5">
                  <Mono className="truncate text-[11px]">{e.label}</Mono>
                  <DataStateBadge state={e.dataState} />
                </div>
              ))}
            </div>
          )}
        </Glass>
      )}

      {/* Endorsements / royalties */}
      {p.deals.length > 0 && (
        <Glass className="p-4">
          <Label className="mb-3 flex items-center gap-1.5">
            <Handshake className="h-3.5 w-3.5" /> Endorsements & Royalties
          </Label>
          <div className="grid gap-2 sm:grid-cols-2">
            {p.deals.map((d) => (
              <DealCard key={d.id} deal={d} />
            ))}
          </div>
        </Glass>
      )}

      {/* Dossier-wide evidence audit */}
      <EvidenceCoverage lineage={p.lineage} />
    </div>
    </LineageProvider>
  )
}

/* ------------------------------------------------------------------ */
/* Overlay shell — owns a small back-stack for cross-navigation        */
/* ------------------------------------------------------------------ */

export function EntityDossierOverlay({ target, onClose }: { target: EntityTarget; onClose: () => void }) {
  const { play } = useSound()
  const [stack, setStack] = useState<EntityTarget[]>([target])
  const [graphOpen, setGraphOpen] = useState(false)
  const current = stack[stack.length - 1]

  // Reset the stack when the entry target changes (opened fresh from outside).
  // Restore the graph overlay from ?graph=1 so a shared/reloaded link that had
  // the relationship graph open lands back on it.
  useEffect(() => {
    setStack([target])
    const p = new URLSearchParams(window.location.search)
    setGraphOpen(p.get("graph") === "1")
  }, [target.kind, target.id])

  // Keep ?graph=1 in sync so the relationship graph is reload-safe.
  const setGraph = (openState: boolean) => {
    setGraphOpen(openState)
    const p = new URLSearchParams(window.location.search)
    if (openState) p.set("graph", "1")
    else p.delete("graph")
    const qs = p.toString()
    window.history.replaceState(null, "", qs ? `?${qs}` : window.location.pathname)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])

  const open = (t: EntityTarget) => setStack((s) => [...s, t])
  const back = () => {
    play("soft")
    setStack((s) => (s.length > 1 ? s.slice(0, -1) : s))
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-stretch justify-end bg-background/70 backdrop-blur-sm"
      onClick={onClose}
    >
      <motion.aside
        initial={{ x: "100%" }}
        animate={{ x: 0 }}
        exit={{ x: "100%" }}
        transition={{ type: "spring", stiffness: 260, damping: 30 }}
        className="flex h-full w-full max-w-2xl flex-col border-l border-border bg-card/95 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <header className="flex items-center justify-between gap-3 border-b border-border px-5 py-3">
          <div className="flex items-center gap-2">
            {stack.length > 1 && (
              <button
                onClick={back}
                onMouseEnter={() => play("hover")}
                className="grid h-8 w-8 place-items-center rounded-lg border border-border/60 text-muted-foreground transition-colors hover:border-primary/50 hover:text-primary"
                aria-label="Back"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            <Sparkles className="h-4 w-4 text-primary" />
            <span className="text-sm font-semibold tracking-tight">Entity Dossier</span>
          </div>
          <div className="flex items-center gap-2">
            <NeonButton
              variant="outline"
              className="h-8 px-2.5 text-[11px]"
              sound="open"
              onClick={() => setGraph(true)}
            >
              <Network className="h-3.5 w-3.5" /> Relationship graph
            </NeonButton>
            <button
              onClick={onClose}
              onMouseEnter={() => play("hover")}
              className="grid h-8 w-8 place-items-center rounded-lg border border-border/60 text-muted-foreground transition-colors hover:border-destructive/60 hover:text-destructive"
              aria-label="Close dossier"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          <DossierBody target={current} onOpen={open} />
        </div>

        {/* Provenance footer */}
        <footer className="border-t border-border px-5 py-2.5">
          <p className="text-[10px] leading-relaxed text-muted-foreground">
            Identity, roster & bios are real (TheSportsDB). Values, contract terms, sponsors, royalties, agents and visa
            status are labelled model estimates — wire a Transfermarkt-class provider to replace them with observed data.
          </p>
        </footer>
      </motion.aside>

      <AnimatePresence>
        {graphOpen && (
          <EntityGraphOverlay
            target={current}
            onClose={() => setGraph(false)}
            onOpenDossier={(t) => {
              setGraph(false)
              open(t)
            }}
          />
        )}
      </AnimatePresence>
    </motion.div>
  )
}
