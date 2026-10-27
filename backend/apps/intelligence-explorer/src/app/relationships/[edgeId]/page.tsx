import { api, attempt } from "@/lib/client";
import { Explanation, Lineages, Warnings } from "@/components/panels";

export const dynamic = "force-dynamic";

export default async function RelationshipPage({
  params,
  searchParams,
}: {
  params: Promise<{ edgeId: string }>;
  searchParams: Promise<{ as_of?: string }>;
}) {
  const { edgeId } = await params;
  const { as_of } = await searchParams;
  const result = await attempt(() => api.relationship(edgeId, { as_of }));

  if (!result.ok) {
    return (
      <>
        <h1 className="mono">{edgeId}</h1>
        <p className="warn bad">{result.error.userFacing}</p>
      </>
    );
  }
  const found = result.value.rows[0];
  if (!found) {
    return (
      <>
        <h1 className="mono">{edgeId}</h1>
        <p className="empty">No projected relationship with that identifier.</p>
      </>
    );
  }

  return (
    <>
      <h1 className="mono">
        {found.subject_entity_id} — {found.predicate} — {found.object_entity_id}
      </h1>
      <p className="sub mono">{found.edge_id}</p>
      <Warnings warnings={result.value.warnings} />

      <h2 className="section">Validity and clocks</h2>
      <dl className="kv">
        <dt>valid from</dt><dd className="mono">{found.valid_from ?? "open"}</dd>
        <dt>valid to</dt><dd className="mono">{found.valid_to ?? "open"}</dd>
        <dt>asserted at</dt><dd className="mono">{found.asserted_at}</dd>
        <dt>published at</dt><dd className="mono">{found.published_at}</dd>
        <dt>confirmed at</dt><dd className="mono">{found.confirmed_at}</dd>
        <dt>projected at</dt><dd className="mono">{found.projected_at}</dd>
        <dt>query as_of</dt><dd className="mono">{found.query_as_of ?? "none"}</dd>
      </dl>

      <h2 className="section">Justification</h2>
      <dl className="kv">
        <dt>claim in force</dt>
        <dd className="mono">
          <a href={`/claims/${found.claim_revision_in_force}`}>{found.claim_revision_in_force}</a>
        </dd>
        <dt>justifying claims</dt>
        <dd className="mono">{found.justifying_claim_ids.join(", ")}</dd>
        <dt>confidence</dt>
        <dd>{found.confidence.toFixed(4)}</dd>
      </dl>
      <ul className="sub">
        {found.confidence_components.map((component) => (
          <li key={component} className="mono">{component}</li>
        ))}
      </ul>

      <h2 className="section">Identity resolution</h2>
      <table>
        <thead>
          <tr><th>End</th><th>Mention</th><th>Entity</th><th>Decision</th><th>By</th></tr>
        </thead>
        <tbody>
          {[
            ["subject", found.subject_resolution] as const,
            ["object", found.object_resolution] as const,
          ].map(([end, resolution]) => (
            <tr key={end}>
              <td>{end}</td>
              <td className="mono">{resolution?.mention_id ?? "—"}</td>
              <td className="mono">{resolution?.entity_id ?? "unresolved"}</td>
              <td className="mono">{resolution?.decision ?? "—"}</td>
              <td className="mono">{resolution?.resolved_by ?? "matcher"}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {found.exclusions.length > 0 ? (
        <>
          <h2 className="section">Exclusions</h2>
          <table>
            <thead><tr><th>Code</th><th>Claim</th><th>Detail</th></tr></thead>
            <tbody>
              {found.exclusions.map((exclusion, index) => (
                <tr key={`${exclusion.code}-${index}`}>
                  <td className="mono">{exclusion.code}</td>
                  <td className="mono">{exclusion.claim_id ?? "—"}</td>
                  <td>{exclusion.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}

      <Lineages
        structural={found.independent_lineages}
        verifiable={found.verifiable_independent_lineages}
      />
      <Explanation steps={found.explanation.steps} />
    </>
  );
}
