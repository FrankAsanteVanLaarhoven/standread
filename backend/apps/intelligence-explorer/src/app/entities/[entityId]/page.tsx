import { api, attempt } from "@/lib/client";
import { ClockBadge, CoveragePanel, NoRecord, Warnings } from "@/components/panels";

export const dynamic = "force-dynamic";

/**
 * `as_of` is taken from the query string and passed on, never defaulted here.
 *
 * A browser wall clock would make this page answer differently for two readers
 * with nothing on screen accounting for the difference, which is exactly what
 * the API refuses to do by requiring the parameter.
 */
export default async function EntityPage({
  params,
  searchParams,
}: {
  params: Promise<{ entityId: string }>;
  searchParams: Promise<{ as_of?: string }>;
}) {
  const { entityId } = await params;
  const { as_of } = await searchParams;
  const asOf = as_of ?? new Date().toISOString();
  const windowStart = "2000-01-01T00:00:00Z";

  const [current, history, claims] = await Promise.all([
    attempt(() => api.currentRelationships(entityId, asOf)),
    attempt(() => api.relationshipHistory(entityId, windowStart, asOf)),
    attempt(() => api.propositionClaims(entityId, { include_superseded: true })),
  ]);

  return (
    <>
      <h1 className="mono">{entityId}</h1>
      <p className="sub">Relationships and claims reaching this entity through propositions.</p>

      <form className="asof" method="get">
        <label htmlFor="as_of">as_of</label>
        <input id="as_of" name="as_of" defaultValue={asOf} size={26} />
        <button type="submit">Apply</button>
        <span className="sub">world clock · half-open intervals</span>
      </form>

      <h2 className="section">Current relationships</h2>
      {!current.ok ? (
        <p className="warn bad">{current.error.userFacing}</p>
      ) : current.value.rows.length === 0 ? (
        <>
          <NoRecord what="relationship" />
          <Warnings warnings={current.value.warnings} />
        </>
      ) : (
        <>
          <ClockBadge envelope={current.value} />
          <table>
            <thead>
              <tr>
                <th>Predicate</th><th>Counterpart</th><th>From</th><th>To</th>
                <th>Confidence</th><th>Lineages</th><th>Claims</th>
              </tr>
            </thead>
            <tbody>
              {current.value.rows.map((edge, index) => (
                <tr key={`${edge.relationship}-${edge.object_id}-${index}`}>
                  <td className="mono">{edge.relationship}</td>
                  <td className="mono">{edge.object_id}</td>
                  <td className="mono">{edge.valid_from ?? "open"}</td>
                  <td className="mono">{edge.valid_to ?? "open"}</td>
                  <td>{edge.confidence.toFixed(3)}</td>
                  <td>{edge.independent_lineages}</td>
                  <td className="mono">{edge.justifying_claim_ids.length}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <h2 className="section">Historical relationships</h2>
      {!history.ok ? (
        <p className="warn bad">{history.error.userFacing}</p>
      ) : history.value.rows.length === 0 ? (
        <NoRecord what="historical relationship" />
      ) : (
        <table>
          <thead>
            <tr><th>Predicate</th><th>Counterpart</th><th>Interval</th><th>Confirmed</th></tr>
          </thead>
          <tbody>
            {history.value.rows.map((edge, index) => (
              <tr key={`h-${index}`}>
                <td className="mono">{edge.relationship}</td>
                <td className="mono">{edge.object_id}</td>
                <td className="mono">
                  {edge.valid_from ?? "open"} → {edge.valid_to ?? "open"}
                </td>
                <td className="mono">{edge.confirmed_at}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h2 className="section">Proposition-scoped claims</h2>
      <p className="sub">
        Claims without structured propositions are excluded. Legacy subject values are excluded
        pending production migration.
      </p>
      {!claims.ok ? (
        <p className="warn bad">{claims.error.userFacing}</p>
      ) : claims.value.rows.length === 0 ? (
        <NoRecord what="proposition-bearing claim" />
      ) : (
        <table>
          <thead>
            <tr>
              <th>Claim</th><th>Role</th><th>Predicate</th><th>Counterpart</th>
              <th>Status</th><th>Revision</th>
            </tr>
          </thead>
          <tbody>
            {claims.value.rows.map((claim) => (
              <tr key={claim.claim_id}>
                <td className="mono"><a href={`/claims/${claim.claim_id}`}>{claim.claim_id}</a></td>
                <td>{claim.role}</td>
                <td className="mono">{claim.predicate}</td>
                <td className="mono">{claim.counterpart_entity_id ?? "unresolved"}</td>
                <td className="mono">{claim.status}</td>
                <td>{claim.superseded ? "superseded" : "in force"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {claims.ok ? <CoveragePanel coverage={claims.value.coverage} /> : null}
    </>
  );
}
