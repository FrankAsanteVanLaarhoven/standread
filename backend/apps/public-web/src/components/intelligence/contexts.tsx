import Link from "next/link";

import { StateBadge } from "@/components/workspace/anatomy";
import {
  Coverage,
  OpenWorldEmpty,
  Origin,
  Pagination,
  Scope,
  TierRefusal,
  Warnings,
  Withheld,
} from "@/components/intelligence/shared";
import type { ApiError } from "@/lib/client";
import type {
  CapabilityRefusal,
  CustomerContradictionsResponse,
  CustomerCorroborationResponse,
  CustomerEntityClaimsResponse,
  CustomerEntityRelationshipsResponse,
  CustomerFirstAssertionResponse,
  CustomerRevisionChain,
  CustomerSearchResponse,
  CustomerSourceResponse,
} from "@/lib/intelligence";

/**
 * The four intelligence contexts.
 *
 * Each is a view of one active object, rendered in the established anatomy —
 * identity, state, time, evidence, confidence, warnings, relationships,
 * actions. No new dashboard and no feed: this is the same workspace showing a
 * different subject.
 *
 * Every context reads the URL and nothing else. Selecting a candidate, opening a
 * claim and following a source are links, so back, forward, reload and a shared
 * link all work because they are one mechanism.
 */

export type Outcome<T> =
  | { ok: true; value: T }
  | { ok: false; refusal: CapabilityRefusal }
  | { ok: false; error: ApiError };

function refusalOf<T>(outcome: Outcome<T>): CapabilityRefusal | null {
  return !outcome.ok && "refusal" in outcome ? outcome.refusal : null;
}

function errorOf<T>(outcome: Outcome<T>): ApiError | null {
  return !outcome.ok && "error" in outcome ? outcome.error : null;
}

function Unavailable<T>({ outcome, what }: { outcome: Outcome<T>; what: string }) {
  const refusal = refusalOf(outcome);
  if (refusal) return <TierRefusal refusal={refusal} />;
  const error = errorOf(outcome);
  return <p className="empty">{error ? error.userFacing : `No ${what} could be read.`}</p>;
}

// ------------------------------------------------------------- intelligence

/**
 * Search. Candidates, never an identification.
 *
 * A candidate that is not `auto_selectable` is rendered as a candidate and
 * nothing links straight through it. The reason a mononym is unanswerable is
 * that the evidence does not distinguish two people — so opening one on the
 * member's behalf would be the product making an identity decision it has
 * explicitly refused to make.
 */
export function IntelligenceContext({
  query,
  outcome,
}: {
  query: string;
  outcome: Outcome<CustomerSearchResponse> | null;
}) {
  return (
    <>
      <div className="ws-headline">
        <p className="kindline">Intelligence</p>
        <h1>Search the evidence graph</h1>
        <p className="qualifier">
          Results are candidates. NQ-FIN will not decide which person a name refers to when the
          evidence does not, and no membership tier changes that.
        </p>
      </div>

      <section className="obj" aria-label="Search">
        <div className="obj-band obj-ident">
          <div className="row-item">
            <span className="lead">
              <span className="name">Find an entity</span>
            </span>
          </div>
        </div>
        <div className="obj-band">
          {/* Plain GET, so the query lives in the URL and a result page can be
              shared, reloaded and stepped back through. */}
          <form method="get" className="inline" style={{ gap: "var(--s-3)", alignItems: "end" }}>
            <input type="hidden" name="context" value="intelligence" />
            <span className="field" style={{ marginBottom: 0, minWidth: "18rem" }}>
              <label htmlFor="q">Name</label>
              <input id="q" name="q" type="search" defaultValue={query} autoComplete="off" />
            </span>
            <button className="btn" type="submit">
              Search
            </button>
          </form>
        </div>
      </section>

      {outcome === null ? (
        <section className="obj">
          <div className="obj-band">
            <p className="empty">Enter a name to search.</p>
          </div>
        </section>
      ) : !outcome.ok ? (
        <section className="obj">
          <div className="obj-band">
            <Unavailable outcome={outcome} what="result" />
          </div>
        </section>
      ) : (
        <section className="obj" aria-label="Candidates">
          <div className="obj-band obj-ident">
            <div className="row-item">
              <span className="lead">
                <span className="name">Candidates for “{outcome.value.query}”</span>
              </span>
              <StateBadge
                tone={outcome.value.ambiguous ? "caution" : "neutral"}
                label={outcome.value.ambiguous ? "Ambiguous" : `${outcome.value.entities.length} found`}
              />
            </div>
          </div>
          <div className="obj-band">
            {outcome.value.entities.length === 0 ? (
              <OpenWorldEmpty what="entity matching that name" />
            ) : (
              <div className="rows">
                {outcome.value.entities.map((candidate) => (
                  <div className="row-item" key={candidate.entity_id}>
                    <span className="lead">
                      <Link href={`/portal?context=entity&entity_id=${encodeURIComponent(candidate.entity_id)}`}>
                        {candidate.display_name}
                      </Link>
                      <span className="empty"> · {candidate.kind.replace(/_/g, " ")}</span>
                      <span className="empty"> · matched on “{candidate.matched_on}”</span>
                    </span>
                    <span className="inline" style={{ gap: "var(--s-3)" }}>
                      {candidate.requires_context ? (
                        <StateBadge tone="caution" label="Needs context" />
                      ) : null}
                      <StateBadge
                        tone={candidate.auto_selectable ? "verified" : "caution"}
                        label={candidate.auto_selectable ? "Unambiguous" : "Choose explicitly"}
                      />
                    </span>
                  </div>
                ))}
              </div>
            )}
            {outcome.value.ambiguous ? (
              <p className="empty" role="note">
                More than one candidate matched, or a name matched that cannot identify a person on
                its own. Nothing has been opened for you — choose one deliberately.
              </p>
            ) : null}
            <Warnings warnings={outcome.value.warnings} />
            <p className="empty">
              Categories searched at this tier: {outcome.value.categories_searched.join(", ")}
            </p>
            <Scope
              tier={outcome.value.membership_tier}
              capability={outcome.value.capability_applied}
              policy={outcome.value.redaction_policy}
            />
          </div>
        </section>
      )}
    </>
  );
}

/**
 * A validity interval, with an open end stated rather than blank.
 *
 * An empty `valid_to` means the interval is open — not that it ended and nobody
 * recorded when. Printing nothing for it would make those read identically.
 */
function interval(from: string | null, to: string | null): string {
  const start = from === null ? "start unrecorded" : from.slice(0, 10);
  return to === null ? `${start} — open` : `${start} — ${to.slice(0, 10)}`;
}

// -------------------------------------------------------------------- entity

export function EntityContext({
  entityId,
  relationships,
  claims,
}: {
  entityId: string;
  relationships: Outcome<CustomerEntityRelationshipsResponse>;
  claims: Outcome<CustomerEntityClaimsResponse>;
}) {
  return (
    <>
      <div className="ws-headline">
        <p className="kindline">Entity · {entityId}</p>
        <h1>{entityId}</h1>
        <p className="qualifier">
          Resolved to canonical identity, so an alias and the entity it merged into answer the same
          question.
        </p>
      </div>

      <section className="obj" aria-label="Relationships">
        <div className="obj-band obj-ident">
          <div className="row-item">
            <span className="lead">
              <span className="name">Relationships in force</span>
            </span>
            {relationships.ok ? (
              <StateBadge tone="neutral" label={`${relationships.value.rows.length} recorded`} />
            ) : (
              <StateBadge tone="caution" label="Unavailable" />
            )}
          </div>
        </div>
        <div className="obj-band">
          {!relationships.ok ? (
            <Unavailable outcome={relationships} what="relationship" />
          ) : relationships.value.rows.length === 0 ? (
            <OpenWorldEmpty what="confirmed relationship" />
          ) : (
            <div className="rows">
              {relationships.value.rows.map((row, index) => (
                <div className="row-item" key={`${row.relationship}-${row.object_entity_id}-${index}`}>
                  <span className="lead">
                    <span className="name">{row.relationship}</span>
                    <span className="sub"> · {row.subject_entity_id} → {row.object_entity_id}</span>
                  </span>
                  <span className="inline" style={{ gap: "var(--s-3)" }}>
                    <span className="meta">{interval(row.valid_from, row.valid_to)}</span>
                    {/* Two counts, never one. Three claims tracing to a single
                        press release are three claims and one lineage, and a
                        reader shown only the claim count reads that as
                        three-way corroboration. */}
                    <span className="meta">
                      {row.justifying_claim_ids.length} claim
                      {row.justifying_claim_ids.length === 1 ? "" : "s"} ·{" "}
                      {row.independent_lineages} lineage
                      {row.independent_lineages === 1 ? "" : "s"}
                    </span>
                  </span>
                </div>
              ))}
            </div>
          )}
          {relationships.ok ? (
            <>
              <Coverage coverage={relationships.value.coverage} />
              <Warnings warnings={relationships.value.warnings} />
              <Pagination page={relationships.value.pagination} />
              <Scope
                tier={relationships.value.membership_tier}
                capability={relationships.value.capability_applied}
                policy={relationships.value.redaction_policy}
              />
            </>
          ) : null}
        </div>
      </section>

      <section className="obj" aria-label="Claims">
        <div className="obj-band obj-ident">
          <div className="row-item">
            <span className="lead">
              <span className="name">Claims about this entity</span>
              <span className="sub"> · proposition-scoped</span>
            </span>
          </div>
        </div>
        <div className="obj-band">
          {!claims.ok ? (
            <Unavailable outcome={claims} what="claim" />
          ) : claims.value.rows.length === 0 ? (
            <OpenWorldEmpty what="proposition-bearing claim" />
          ) : (
            <div className="rows">
              {claims.value.rows.map((row) => (
                <div className="row-item" key={row.claim_id}>
                  <span className="lead">
                    <Link
                      href={`/portal?context=claim&claim_id=${encodeURIComponent(row.claim_id)}`}
                    >
                      {row.claim_id}
                    </Link>
                  </span>
                </div>
              ))}
            </div>
          )}
          {claims.ok ? (
            <>
              <Coverage coverage={claims.value.coverage} />
              <Warnings warnings={claims.value.warnings} />
              <Pagination page={claims.value.pagination} />
            </>
          ) : null}
        </div>
      </section>
    </>
  );
}

// --------------------------------------------------------------------- claim

export function ClaimContext({
  claimId,
  provenance,
  corroboration,
  contradictions,
  revisions,
}: {
  claimId: string;
  provenance: Outcome<CustomerFirstAssertionResponse>;
  corroboration: Outcome<CustomerCorroborationResponse>;
  contradictions: Outcome<CustomerContradictionsResponse>;
  revisions: Outcome<CustomerRevisionChain>;
}) {
  return (
    <>
      <div className="ws-headline">
        <p className="kindline">Claim · {claimId}</p>
        <h1>{claimId}</h1>
        <p className="qualifier">
          Every revision is shown, not only the one in force. A claim flattened to its final state
          is a graph with the corrections stripped out.
        </p>
      </div>

      <section className="obj" aria-label="First assertion">
        <div className="obj-band obj-ident">
          <div className="row-item">
            <span className="lead">
              <span className="name">First assertion and lineage</span>
            </span>
          </div>
        </div>
        <div className="obj-band">
          {!provenance.ok ? (
            <Unavailable outcome={provenance} what="provenance" />
          ) : (
            <>
              <div className="rows">
                {provenance.value.rows.slice(0, 10).map((row) => (
                  <div className="row-item" key={row.claim_id}>
                    <span className="lead">
                      <span className="mono">{row.claim_id}</span>
                      <Origin origin={row.origin} attributable={row.attributable} />
                    </span>
                    <span className="inline" style={{ gap: "var(--s-3)" }}>
                      <span className="meta">{row.certainty}</span>
                      <span className="meta">
                        repeated by {row.republisher_count}
                      </span>
                    </span>
                  </div>
                ))}
              </div>
              <Coverage coverage={provenance.value.coverage} />
              <Warnings warnings={provenance.value.warnings} />
              <Scope
                tier={provenance.value.membership_tier}
                capability={provenance.value.capability_applied}
                policy={provenance.value.redaction_policy}
              />
            </>
          )}
        </div>
      </section>

      <section className="obj" aria-label="Corroboration">
        <div className="obj-band obj-ident">
          <div className="row-item">
            <span className="lead">
              <span className="name">Corroboration</span>
              <span className="sub"> · computed from evidence ancestry, not a count of reports</span>
            </span>
          </div>
        </div>
        <div className="obj-band">
          {!corroboration.ok ? (
            <Unavailable outcome={corroboration} what="corroboration" />
          ) : (
            <>
              <div className="rows">
                {corroboration.value.rows.map((row) => (
                  <div className="row-item" key={row.claim_id}>
                    <span className="lead">
                      {/* Reported and checkable stay two numbers. A single
                          confidence figure is the collapse this product
                          exists to refuse. */}
                      <span className="name">Reported through {row.independent_count}</span>
                      <span className="sub">
                        {" "}
                        · independently checkable through {row.verifiable_count}
                      </span>
                    </span>
                    <span className="inline" style={{ gap: "var(--s-3)" }}>
                      <span className="meta">
                        {row.lineages.length} lineage{row.lineages.length === 1 ? "" : "s"}
                      </span>
                      <Withheld redactions={row.redactions} />
                    </span>
                  </div>
                ))}
              </div>
              <Coverage coverage={corroboration.value.coverage} />
            </>
          )}
        </div>
      </section>

      <section className="obj" aria-label="Contradictions">
        <div className="obj-band obj-ident">
          <div className="row-item">
            <span className="lead">
              <span className="name">Contradictions</span>
            </span>
          </div>
        </div>
        <div className="obj-band">
          {!contradictions.ok ? (
            <Unavailable outcome={contradictions} what="contradiction" />
          ) : contradictions.value.rows.length === 0 ? (
            <OpenWorldEmpty what="contradiction" />
          ) : (
            <>
              <div className="rows">
                {contradictions.value.rows.map((row, index) => (
                  <div className="row-item" key={`${row.evidence_ref ?? "withheld"}-${index}`}>
                    <span className="lead">
                      <span className="name">{row.stance}</span>
                      <Origin origin={row.origin} attributable />
                      {/* A withdrawn denial stays in the list. Removing it
                          would erase the fact that the claim was contested. */}
                      {row.active ? null : <span className="sub"> · retracted</span>}
                      {row.against_superseded_revision ? (
                        <span className="sub"> · against a since-corrected revision</span>
                      ) : null}
                    </span>
                    <span className="inline" style={{ gap: "var(--s-3)" }}>
                      <span className="meta">
                        {row.origin_lineage_count} origin
                        {row.origin_lineage_count === 1 ? "" : "s"}
                        {row.redacted_lineage_count > 0
                          ? ` · ${row.redacted_lineage_count} withheld`
                          : ""}
                      </span>
                      <StateBadge
                        tone={row.verifiable_origin ? "neutral" : "caution"}
                        label={row.verifiable_origin ? "Checkable" : "Unverifiable origin"}
                      />
                    </span>
                  </div>
                ))}
              </div>
              <Warnings warnings={contradictions.value.warnings} />
            </>
          )}
        </div>
      </section>

      <section className="obj" aria-label="Revision history">
        <div className="obj-band obj-ident">
          <div className="row-item">
            <span className="lead">
              <span className="name">Revision history</span>
            </span>
            {revisions.ok ? (
              <StateBadge tone="neutral" label={`${revisions.value.nodes.length} revisions`} />
            ) : (
              <StateBadge tone="caution" label="Unavailable" />
            )}
          </div>
        </div>
        <div className="obj-band">
          {!revisions.ok ? (
            <Unavailable outcome={revisions} what="revision history" />
          ) : (
            <>
              <div className="rows">
                {revisions.value.nodes.map((node) => (
                  <div className="row-item" key={node.revision_id}>
                    <span className="lead">
                      <span className="mono">{node.revision_id}</span>
                      <span className="empty"> — {node.statement_summary}</span>
                      {node.superseded_at ? (
                        <span className="empty"> · superseded {node.superseded_at}</span>
                      ) : null}
                    </span>
                    <span className="inline" style={{ gap: "var(--s-3)" }}>
                      <span className="meta">{node.status}</span>
                      <StateBadge
                        tone={node.active_as_of ? "verified" : "neutral"}
                        label={node.active_as_of ? "In force" : "Superseded"}
                      />
                    </span>
                  </div>
                ))}
              </div>
              <p className="empty">
                Lineage <span className="mono">{revisions.value.lineage_id}</span> · clock{" "}
                <span className="mono">{revisions.value.clock_name}</span> ·{" "}
                {revisions.value.transitions.length} correction
                {revisions.value.transitions.length === 1 ? "" : "s"}
              </p>
              <Coverage coverage={revisions.value.coverage} />
              <Warnings warnings={revisions.value.warnings} />
            </>
          )}
        </div>
      </section>
    </>
  );
}

// -------------------------------------------------------------------- source

/**
 * A source, and for a protected one only the fact that it is protected.
 *
 * There is nothing here that could render an identity: the type carries no
 * name, no publisher and no URL, and `source_ref` is absent entirely when the
 * source is protected. A component cannot leak a field that does not exist.
 */
export function SourceContext({
  sourceId,
  outcome,
}: {
  sourceId: string;
  outcome: Outcome<CustomerSourceResponse>;
}) {
  if (!outcome.ok) {
    return (
      <>
        <div className="ws-headline">
          <p className="kindline">Source</p>
          <h1>{sourceId}</h1>
        </div>
        <section className="obj">
          <div className="obj-band">
            <Unavailable outcome={outcome} what="source" />
          </div>
        </section>
      </>
    );
  }

  const { profile } = outcome.value;
  return (
    <>
      <div className="ws-headline">
        <p className="kindline">Source</p>
        <h1>{profile.display_label}</h1>
        <p className="qualifier">
          Publication and correction history only. NQ-FIN does not score or rank sources.
        </p>
      </div>

      {profile.redacted ? (
        <div className="warn-list" role="status">
          <p className="warn blocking">
            <span className="tagword">Identity withheld</span>
            <span>
              This is a protected source. No customer-visible reference exists, and none is
              derived — a stable stand-in would let claims be correlated back to one hidden
              source. Redaction reason: <span className="mono">{profile.redaction_reason}</span>.
            </span>
          </p>
        </div>
      ) : null}

      <section className="obj" aria-label="Source profile">
        <div className="obj-band obj-ident">
          <div className="row-item">
            <span className="lead">
              <span className="name">{profile.display_label}</span>
              <span className="sub"> · {profile.source_type}</span>
            </span>
            <StateBadge
              tone={profile.redacted ? "caution" : "neutral"}
              label={profile.redacted ? "Protected" : profile.origin_role}
            />
          </div>
        </div>
        <div className="obj-band">
          <div className="rows">
            <div className="row-item">
              <span className="lead">Reference</span>
              <span className="meta">
                {profile.source_ref ?? "no customer-visible reference"}
              </span>
            </div>
            <div className="row-item">
              <span className="lead">Publications recorded</span>
              <span className="meta">{profile.publication_count}</span>
            </div>
            <div className="row-item">
              <span className="lead">Corrections recorded</span>
              <span className="meta">{profile.correction_count}</span>
            </div>
            <div className="row-item">
              <span className="lead">Reported through</span>
              <span className="meta">{profile.independent_lineages} independent lineages</span>
            </div>
            <div className="row-item">
              <span className="lead">Independently checkable through</span>
              <span className="meta">
                {profile.verifiable_independent_lineages} lineages
              </span>
            </div>
          </div>
          <p className="empty">
            Reported and checkable are separate numbers on purpose. A lineage resting on a source
            nobody can retrieve was still reported; it just cannot be verified, and one combined
            figure would hide the difference.
          </p>
          {profile.redactions.length > 0 ? (
            <p className="empty">
              Withheld: {profile.redactions.map((r) => r.field).join(", ")} —{" "}
              {profile.redactions[0]!.reason}
            </p>
          ) : null}
          <Coverage coverage={profile.coverage} />
          <Scope
            tier={outcome.value.membership_tier}
            capability={outcome.value.capability_applied}
            policy={outcome.value.redaction_policy}
          />
        </div>
      </section>
    </>
  );
}
