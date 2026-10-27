import Link from "next/link";

import { api, attempt } from "@/lib/client";
import { ClockBadge, CoveragePanel, Warnings } from "@/components/panels";
import { Pagination, readPageState } from "@/components/pagination";

export const dynamic = "force-dynamic";

/**
 * A source's recorded history. Not a ranking, and it says so above the fold.
 *
 * The disclaimer comes from the API, on the record itself, and is rendered
 * verbatim. Writing it here as a caption would let the page and the thing it
 * disclaims drift apart, and the drift would be silent — a page still showing
 * "not implemented" after scoring landed is worse than one that never said it.
 *
 * There is no reliability figure on this page because the API's record does not
 * carry one. That is deliberate on both sides: the domain has a
 * `reliability_prior`, it is a prior rather than an earned score, and a reader
 * looking at a publication history has no way to tell those apart.
 */

const LABELS: Record<string, string> = {
  originator: "originated here",
  derivative: "relayed from evidence we hold",
  unverifiable_ancestry: "rests on a source we cannot reach",
};

export default async function SourcePage({
  params,
  searchParams,
}: {
  params: Promise<{ sourceId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { sourceId } = await params;
  const page = readPageState(await searchParams, 25);

  const [detail, claims] = await Promise.all([
    attempt(() => api.source(sourceId)),
    attempt(() => api.sourceClaims(sourceId, { cursor: page.cursor, limit: page.pageSize })),
  ]);

  if (!detail.ok) {
    return (
      <>
        <h1 className="mono">{sourceId}</h1>
        <p className="warn bad">{detail.error.userFacing}</p>
      </>
    );
  }

  const { identity, history, reputation_note: note, warnings } = detail.value;

  return (
    <>
      <h1>{identity.display_name}</h1>
      <p className="sub mono">{identity.id}</p>

      {identity.protected ? (
        <p className="warn">
          This source is protected. Its identity is withheld everywhere it is serialised, and it
          cannot be reached by name search.
        </p>
      ) : null}

      <p className="warn">{note}</p>
      <Warnings warnings={warnings.filter((warning) => warning !== note)} />

      <h2 className="section">Publication record</h2>
      <div className="panel">
        <dl className="kv">
          <dt>directness</dt>
          <dd className="mono">{identity.directness}</dd>
          <dt>first published</dt>
          <dd className="mono">{history.first_published_at ?? "—"}</dd>
          <dt>most recent</dt>
          <dd className="mono">{history.latest_published_at ?? "—"}</dd>
          <dt>evidence items</dt>
          <dd>{history.evidence_count}</dd>
          <dt>claim lineages</dt>
          <dd>{history.claim_lineage_count}</dd>
          <dt>supported</dt>
          <dd>{history.supporting_count}</dd>
          <dt>refuted</dt>
          <dd>{history.refuting_count}</dd>
          <dt>since corrected</dt>
          <dd>{history.corrected_lineage_count}</dd>
          <dt>retraction notices</dt>
          <dd>{history.retracted_evidence_count}</dd>
        </dl>
      </div>

      <h2 className="section">Originating against derivative</h2>
      <div className="panel">
        <dl className="kv">
          <dt>{LABELS.originator}</dt>
          <dd className="count">{history.originating_count}</dd>
          <dt>{LABELS.derivative}</dt>
          <dd className="count">{history.derivative_count}</dd>
          <dt>{LABELS.unverifiable_ancestry}</dt>
          <dd
            className="count"
            style={{ color: history.unverifiable_ancestry_count > 0 ? "var(--bad)" : undefined }}
          >
            {history.unverifiable_ancestry_count}
          </dd>
        </dl>
        <p className="sub" style={{ marginTop: 8 }}>
          A large derivative count is a large footprint, not a failure. These are counts of
          recorded provenance and are not combined into any figure.
        </p>
      </div>

      <h2 className="section">Claims asserted</h2>
      {!claims.ok ? (
        <p className="warn bad">{claims.error.userFacing}</p>
      ) : claims.value.rows.length === 0 ? (
        <p className="empty">
          No claim recorded from this source in this page. Absence of a record is not evidence
          that this source has published nothing.
        </p>
      ) : (
        <>
          <ClockBadge envelope={claims.value} />
          <table>
            <thead>
              <tr>
                <th>Statement in force</th>
                <th>Status</th>
                <th>Stance</th>
                <th>Role</th>
                <th>Published</th>
                <th>Lineages</th>
              </tr>
            </thead>
            <tbody>
              {claims.value.rows.map((row) => (
                <tr key={row.claim_lineage_id}>
                  <td>
                    <Link href={`/claims/${encodeURIComponent(row.revision_in_force)}`}>
                      {row.statement_summary}
                    </Link>
                    {row.revision_in_force !== row.claim_lineage_id ? (
                      <>
                        <br />
                        <span className="pill no">corrected since first published</span>
                      </>
                    ) : null}
                  </td>
                  <td className="mono">{row.status}</td>
                  <td className="mono">{row.stance}</td>
                  <td className="sub">{LABELS[row.origin_role] ?? row.origin_role}</td>
                  <td className="mono">{row.first_published_at}</td>
                  <td
                    className="mono"
                    style={{
                      color:
                        row.verifiable_independent_lineages === 0 ? "var(--bad)" : undefined,
                    }}
                  >
                    {row.independent_lineages} reported / {row.verifiable_independent_lineages}{" "}
                    checkable
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pagination
            basePath={`/sources/${encodeURIComponent(sourceId)}`}
            state={page}
            shown={claims.value.rows.length}
            nextCursor={claims.value.pagination.next_cursor}
            hasMore={claims.value.pagination.has_more}
            totalMatched={claims.value.pagination.total_matched}
          />
          <CoveragePanel coverage={claims.value.coverage} />
        </>
      )}
    </>
  );
}
