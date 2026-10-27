import { StateBadge } from "@/components/workspace/anatomy";
import type {
  CapabilityRefusal,
  CustomerCoverage,
  CustomerEnvelopeCoverage,
  CustomerOriginRef,
  CustomerPagination,
  CustomerRedaction,
} from "@/lib/intelligence";

/**
 * The parts every intelligence context renders the same way.
 *
 * Coverage, warnings and tier scope are not decoration and not per-page
 * wording. A member seeing a narrow answer needs to know it is narrow, and
 * needs to be able to tell "your tier returns less" from "the graph holds
 * nothing" — those are different facts and a surface that renders them alike
 * teaches its reader that absence is evidence.
 */

/** What this response does not look at, always shown. */
export function Coverage({
  coverage,
}: {
  coverage: CustomerCoverage | CustomerEnvelopeCoverage;
}) {
  /* The facade names this field `scope` on a source profile and a revision
     chain, and `summary` inside a list envelope. Narrowed rather than picking
     one: reading the wrong key yields `undefined`, which renders as a blank
     coverage line, and a blank coverage line reads as "nothing is out of
     scope" — the opposite of what it would be saying. */
  const statement = "scope" in coverage ? coverage.scope : coverage.summary;
  return (
    <div className="cov">
      <span>{statement}</span>
      {coverage.known_gaps.length > 0 ? (
        <ul>
          {coverage.known_gaps.map((gap) => (
            <li key={gap}>{gap}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** Warnings, never filtered. A reduced view needs these more, not less. */
export function Warnings({ warnings }: { warnings: readonly string[] }) {
  if (warnings.length === 0) return null;
  return (
    <div className="warn-list" role="status">
      {warnings.map((warning) => (
        <p key={warning} className="warn caution">
          <span className="tagword">Caution</span>
          <span>{warning}</span>
        </p>
      ))}
    </div>
  );
}

/**
 * What tier produced this answer, and under which redaction policy.
 *
 * Stated on every context so "you are seeing this much because of your
 * membership" is never something a member has to infer from an empty screen.
 */
export function Scope({
  tier,
  capability,
  policy,
}: {
  tier: string;
  capability: string;
  policy: string;
}) {
  return (
    <p className="empty">
      Answered for your <strong>{tier.replace(/_/g, " ")}</strong> membership · capability{" "}
      <span className="mono">{capability}</span> · redaction policy{" "}
      <span className="mono">{policy}</span>
    </p>
  );
}

/**
 * A refusal on tier grounds, which is not a fault.
 *
 * Says plainly that the record is unchanged. A member told only "forbidden"
 * cannot tell a permission limit from a broken product, and the difference is
 * the one thing they can act on.
 */
export function TierRefusal({ refusal }: { refusal: CapabilityRefusal }) {
  return (
    <div className="warn-list">
      <p className="warn caution">
        <span className="tagword">Not in your tier</span>
        <span>
          {refusal.detail} Upgrading changes what is returned to you; it does not change what is
          recorded.
        </span>
      </p>
    </div>
  );
}

/** Keyset pagination state, stated rather than implied by an absent button. */
export function Pagination({ page }: { page: CustomerPagination }) {
  return (
    <p className="empty">
      Ordered by <span className="mono">{page.ordered_by}</span>
      {page.total !== null ? ` · ${page.total} matched before this page was cut` : ""}
      {page.has_more ? " · more available" : " · end of results"}
    </p>
  );
}

/**
 * Nothing found, said in open-world terms.
 *
 * "No confirmed relationship is recorded in the current structured coverage" and
 * "this player has no agent" are different statements, and only the first is one
 * this system can make. The wording is a parameter so no context can quietly
 * assert the second.
 */
export function OpenWorldEmpty({ what }: { what: string }) {
  return (
    <p className="empty">
      No {what} is recorded in the current structured coverage. That is a statement about what
      NQ-FIN holds, not about the world.
    </p>
  );
}

/** A row count with the tier's ceiling made visible. */
export function ScopeBadge({ tier }: { tier: string }) {
  return <StateBadge tone="neutral" label={tier.replace(/_/g, " ")} />;
}

/**
 * Where something came from, or the fact that we will not say.
 *
 * Three outcomes, deliberately distinguishable. A reference is shown when there
 * is one; a *withheld* origin says so and names the policy; an *unattributable*
 * one says nobody can tell. Rendering the last two alike would let a member
 * read a deliberate protection as the edge of what is known, and the whole
 * point of naming a redaction is that withheld and missing are different facts.
 */
export function Origin({
  origin,
  attributable,
}: {
  origin: CustomerOriginRef;
  attributable: boolean;
}) {
  if (origin.redacted) {
    /* The reason is printed only when the response carries one. A default like
       "PROTECTED_SOURCE" would name a policy the backend never stated, which is
       the same class of invention as a fabricated coverage line: plausible,
       unfalsifiable from the screen, and wrong. */
    return (
      <span className="sub">
        {" "}
        · source withheld
        {origin.redaction_reason === null ? null : (
          <>
            {" "}
            <span className="tagword">{origin.redaction_reason}</span>
          </>
        )}
      </span>
    );
  }
  /* Guarded rather than printed. An unguarded read renders the empty string,
     which is not "no reference exists" — it is a row that looks broken, and a
     reader cannot tell that from a bug. */
  if (origin.source_ref === null) {
    return (
      <span className="sub"> · {attributable ? "no source recorded" : "earlier origin unknown"}</span>
    );
  }
  return (
    <span className="sub">
      {" "}
      · <span className="mono">{origin.source_ref}</span>
    </span>
  );
}

/** What a row withheld, named rather than silently absent. */
export function Withheld({ redactions }: { redactions: readonly CustomerRedaction[] }) {
  if (redactions.length === 0) return null;
  return (
    <span className="meta">
      withheld: {redactions.map((redaction) => redaction.field).join(", ")}
    </span>
  );
}
