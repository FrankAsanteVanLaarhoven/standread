import Link from "next/link";
import type { EvidenceItem, Warning } from "@/lib/workspace";
import { EvidenceEntry, StateBadge } from "./anatomy";

/**
 * The workspace shell: status, dock, canvas, evidence, time.
 *
 * There is exactly one navigation system in the authenticated product and this
 * is it. Route-specific navigation is how an application acquires six vocabularies
 * for one idea — a member learns where "providers" lives on one screen and finds
 * it somewhere else on the next — so the dock is identical everywhere and the
 * route only changes what the canvas holds.
 *
 * The dock is deliberately short. Ten settings-style routes were consolidated
 * into seven contexts here, because "profile", "membership", "privacy" and
 * "notifications" are four doors into one subject — your account — and giving
 * each its own destination is the same fragmentation as giving each object its
 * own card shape.
 */

export interface DockItem {
  href: string;
  label: string;
  glyph: string;
  /** Stated rather than hidden. Hidden navigation is not authorisation — the
   *  API enforces every entitlement server-side regardless of what is rendered
   *  — and concealing a destination teaches a member the product is smaller
   *  than it is. */
  blockedBy?: string;
}

/** The six contexts. Every one is a route that exists and returns real state. */
export const DOCK: readonly DockItem[] = [
  { href: "/portal", label: "Space", glyph: "◈" },
  { href: "/portal?context=intelligence", label: "Search", glyph: "⌕" },
  { href: "/portal/rights", label: "Rights", glyph: "⊞" },
  { href: "/portal/providers", label: "Sources", glyph: "⇄" },
  { href: "/portal/sessions", label: "Devices", glyph: "▤" },
  { href: "/portal/membership", label: "Plan", glyph: "◇" },
  { href: "/portal/account", label: "Account", glyph: "◐" },
  { href: "/portal/reports", label: "Reports", glyph: "▦" },
];

/**
 * The one permanently-visible surface.
 *
 * It carries exactly what must survive every context transition: account
 * standing, membership, and whether any licensed video applies. These are the
 * facts a member can act wrongly on if they miss them, so none of them is ever
 * behind a hover, inside a transient panel, or expressed only as a colour.
 */
export function StatusBar({
  items,
}: {
  items: readonly { label: string; value: string; tone: Parameters<typeof StateBadge>[0]["tone"] }[];
}) {
  return (
    <header className="ws-status">
      <span className="brand">
        NQ<em>·</em>FIN
      </span>
      <div className="ws-status-items">
        {items.map((item) => (
          <span key={item.label} className="inline" style={{ gap: "6px" }}>
            <span style={{ color: "var(--c-text-faint)" }}>{item.label}</span>
            <StateBadge tone={item.tone} label={item.value} />
          </span>
        ))}
      </div>
      <span className="spacer" />
      <span style={{ color: "var(--c-text-faint)", fontFamily: "var(--f-mono)" }}>⌘K</span>
    </header>
  );
}

/**
 * Evidence, when evidence is relevant.
 *
 * Absent from the DOM when closed rather than hidden, so it is never in the tab
 * order of a screen it is not on. A permanently-open evidence rail would be the
 * "dense with permanent panels" surface this design corrects; a rail that opens
 * on request is the same information without the cost.
 */
export function EvidenceRail({
  items,
  coverageNote,
  closeHref,
}: {
  items: readonly EvidenceItem[];
  coverageNote?: string;
  closeHref: string;
}) {
  return (
    <aside className="ws-evidence" aria-label="Evidence">
      <div className="head">
        <span>Evidence</span>
        <Link href={closeHref} style={{ marginLeft: "auto", color: "var(--c-text-faint)" }}>
          close
        </Link>
      </div>
      {items.length === 0 ? (
        <p className="empty">
          No evidence is recorded against this object. That is a statement about this record,
          not about the world.
        </p>
      ) : (
        items.map((item) => <EvidenceEntry key={item.id} item={item} />)
      )}
      {coverageNote ? <p className="empty">{coverageNote}</p> : null}
    </aside>
  );
}

/**
 * Warnings that must outlive a context transition.
 *
 * Rendered by the shell rather than by a page so that moving between contexts
 * cannot drop one. A warning a member saw on the previous screen and not on this
 * one reads as resolved.
 */
export function PersistentWarnings({ warnings }: { warnings: readonly Warning[] }) {
  if (warnings.length === 0) return null;
  return (
    <div className="warn-list" role="status">
      {warnings.map((warning) => (
        <p key={warning.message} className={`warn ${warning.severity}`}>
          <span className="tagword">
            {warning.severity === "blocking" ? "Blocking" : warning.severity === "caution" ? "Caution" : "Note"}
          </span>
          <span>{warning.message}</span>
        </p>
      ))}
    </div>
  );
}
