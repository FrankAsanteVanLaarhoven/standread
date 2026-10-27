import { api, attempt } from "@/lib/client";
import { CoveragePanel } from "@/components/panels";
import { Pagination, readPageState } from "@/components/pagination";
import type { BlockedProjection } from "@/lib/types";

export const dynamic = "force-dynamic";

/**
 * Grouped by who unblocks it.
 *
 * An unresolved endpoint is an operations problem; a contested claim is a
 * journalism problem. Merging them into one list would route work to the wrong
 * team, which is why the API separates the codes in the first place.
 */
const OWNERS: { title: string; blurb: string; codes: string[] }[] = [
  {
    title: "Identity review",
    blurb: "A person must decide who this is about.",
    codes: ["unresolved_subject_mention", "unresolved_object_mention"],
  },
  {
    title: "Evidence review",
    blurb: "The claim is not confirmed, or is contested.",
    codes: ["claim_not_confirmed", "claim_disputed", "unverifiable_only_support"],
  },
  {
    title: "Policy restriction",
    blurb: "Recording this is blocked by policy rather than by evidence.",
    codes: ["blocked_relationship_type"],
  },
  {
    title: "Temporal or structural exclusion",
    blurb: "Nothing is wrong; the claim simply projects no edge.",
    codes: ["claim_superseded", "outside_validity_interval", "no_proposition"],
  },
];

export default async function BlockedProjections({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const page = readPageState(await searchParams, 50);
  const result = await attempt(() =>
    api.blockedProjections({ cursor: page.cursor, limit: page.pageSize }),
  );

  if (!result.ok) {
    return (
      <>
        <h1>Claims blocked from projection</h1>
        <p className="warn bad">{result.error.userFacing}</p>
      </>
    );
  }

  const rows = result.value.rows;
  const grouped = OWNERS.map((owner) => ({
    ...owner,
    items: rows.filter((row: BlockedProjection) => owner.codes.includes(row.code)),
  }));
  const ungrouped = rows.filter(
    (row) => !OWNERS.some((owner) => owner.codes.includes(row.code)),
  );

  return (
    <>
      <h1>Claims blocked from projection</h1>
      <p className="sub">
        Absence of a relationship is never a negative finding. These are the reasons a
        relationship is not showing.
      </p>
      {rows.length === 0 ? <p className="empty">Nothing is blocked in this snapshot.</p> : null}
      {result.value.pagination.has_more ? (
        <p className="warn">
          The counts below describe this page only. Paging through the rest is at the foot of
          the page; a group total here is not a total for the queue.
        </p>
      ) : null}

      {grouped.map((owner) => (
        <section key={owner.title}>
          <h2 className="section">
            {owner.title}{" "}
            <span className="pill">
              {owner.items.length}
              {result.value.pagination.has_more ? " on this page" : ""}
            </span>
          </h2>
          <p className="sub">{owner.blurb}</p>
          {owner.items.length === 0 ? (
            <p className="empty">None.</p>
          ) : (
            <table>
              <thead><tr><th>Claim</th><th>Statement</th><th>Code</th><th>Detail</th></tr></thead>
              <tbody>
                {owner.items.map((row) => (
                  <tr key={`${row.claim_id}-${row.code}`}>
                    <td className="mono"><a href={`/claims/${row.claim_id}`}>{row.claim_id}</a></td>
                    <td>{row.statement}</td>
                    <td className="mono">{row.code}</td>
                    <td>{row.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      ))}

      {ungrouped.length > 0 ? (
        <section>
          <h2 className="section">Ungrouped</h2>
          <p className="warn">
            The API returned reason codes this preview does not group. Shown rather than hidden.
          </p>
          <table>
            <thead><tr><th>Claim</th><th>Code</th><th>Detail</th></tr></thead>
            <tbody>
              {ungrouped.map((row) => (
                <tr key={`u-${row.claim_id}-${row.code}`}>
                  <td className="mono">{row.claim_id}</td>
                  <td className="mono">{row.code}</td>
                  <td>{row.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}

      <Pagination
        basePath="/editorial/blocked-projections"
        state={page}
        shown={rows.length}
        nextCursor={result.value.pagination.next_cursor}
        hasMore={result.value.pagination.has_more}
        totalMatched={result.value.pagination.total_matched}
      />
      <CoveragePanel coverage={result.value.coverage} />
    </>
  );
}
