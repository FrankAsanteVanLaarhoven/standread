import { api, attempt } from "@/lib/client";
import { ClockBadge } from "@/components/panels";
import { Pagination, readPageState } from "@/components/pagination";

export const dynamic = "force-dynamic";

/**
 * Read-only, and deliberately without adjudication controls.
 *
 * Resolving a mention decides which real person a claim is about. That is an
 * editorial act with its own authorisation and audit trail, and putting a
 * button here would route it around both.
 */
export default async function PendingMentions({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const page = readPageState(await searchParams, 50);
  const result = await attempt(() =>
    api.pendingMentions({ cursor: page.cursor, limit: page.pageSize }),
  );

  return (
    <>
      <h1>Mentions awaiting identity adjudication</h1>
      <p className="sub">
        Read-only. Adjudication is an attributable editorial act and is not exposed here.
      </p>
      {!result.ok ? (
        <p className="warn bad">{result.error.userFacing}</p>
      ) : result.value.rows.length === 0 ? (
        <>
          <ClockBadge envelope={result.value} />
          <p className="empty">Nothing is waiting. The queue is empty in this snapshot.</p>
        </>
      ) : (
        <>
          <ClockBadge envelope={result.value} />
          <table>
            <thead>
              <tr>
                <th>Mention</th><th>Name</th><th>Kind</th><th>Observed</th>
                <th>Evidence</th><th>Candidates</th><th>Score</th><th>Waiting since</th>
              </tr>
            </thead>
            <tbody>
              {result.value.rows.map((row) => (
                <tr key={row.mention_id}>
                  <td className="mono">{row.mention_id}</td>
                  <td>{row.name}</td>
                  <td className="mono">{row.kind}</td>
                  <td className="mono">{row.observed_at ?? "—"}</td>
                  <td className="mono">{row.evidence_id ?? "—"}</td>
                  <td className="mono">{row.candidate_entity_ids.length}</td>
                  <td>{row.score === null ? "—" : row.score.toFixed(2)}</td>
                  <td className="mono">{row.waiting_since ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pagination
            basePath="/editorial/pending-mentions"
            state={page}
            shown={result.value.rows.length}
            nextCursor={result.value.pagination.next_cursor}
            hasMore={result.value.pagination.has_more}
            totalMatched={result.value.pagination.total_matched}
          />
        </>
      )}
    </>
  );
}
