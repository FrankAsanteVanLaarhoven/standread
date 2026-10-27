import { api, attempt } from "@/lib/client";
import { Explanation, Lineages, NoRecord, Warnings } from "@/components/panels";

export const dynamic = "force-dynamic";

export default async function ClaimPage({
  params,
}: {
  params: Promise<{ claimId: string }>;
}) {
  const { claimId } = await params;
  const [corroboration, contradictions, supersession] = await Promise.all([
    attempt(() => api.corroboration(claimId)),
    attempt(() => api.contradictions(claimId)),
    attempt(() => api.supersession(claimId)),
  ]);

  const detail = corroboration.ok ? corroboration.value.rows[0] : undefined;
  const chain = supersession.ok ? supersession.value.rows[0] : undefined;

  return (
    <>
      <h1 className="mono">{claimId}</h1>
      <p className="sub">Provenance, corroboration, contradictions and revision history.</p>

      <h2 className="section">Corroboration</h2>
      {!corroboration.ok ? (
        <p className="warn bad">{corroboration.error.userFacing}</p>
      ) : !detail ? (
        <NoRecord what="supporting evidence" />
      ) : (
        <>
          <Warnings warnings={corroboration.value.warnings} />
          {detail.lineages.length === 0 ? (
            <NoRecord what="supporting evidence" />
          ) : (
            <table>
              <thead>
                <tr><th>Lineage</th><th>Sources</th><th>Evidence</th><th>Earliest</th><th>Checkable</th></tr>
              </thead>
              <tbody>
                {detail.lineages.map((lineage, index) => (
                  <tr key={`lin-${index}`}>
                    <td>#{index + 1}</td>
                    <td className="mono">{lineage.source_ids.join(", ")}</td>
                    <td className="mono">{lineage.evidence_ids.length}</td>
                    <td className="mono">{lineage.earliest_published_at}</td>
                    <td>
                      <span className={lineage.verifiable ? "pill ok" : "pill no"}>
                        {lineage.verifiable ? "yes" : "no"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}

      <h2 className="section">Contradictions</h2>
      {!contradictions.ok ? (
        <p className="warn bad">{contradictions.error.userFacing}</p>
      ) : contradictions.value.rows.length === 0 ? (
        <NoRecord what="contradiction" />
      ) : (
        <>
          <Warnings warnings={contradictions.value.warnings} />
          <table>
            <thead>
              <tr><th>Evidence</th><th>Source</th><th>Published</th><th>State</th><th>Reason</th></tr>
            </thead>
            <tbody>
              {contradictions.value.rows.map((row) => (
                <tr key={row.contradicting_evidence_id}>
                  <td className="mono">{row.contradicting_evidence_id}</td>
                  <td className="mono">{row.source_id}</td>
                  <td className="mono">{row.published_at}</td>
                  <td>
                    <span className={row.active ? "pill no" : "pill"}>
                      {row.active ? "active" : "withdrawn"}
                    </span>
                    {row.against_superseded_revision ? (
                      <span className="pill">against superseded revision</span>
                    ) : null}
                  </td>
                  <td>{row.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <h2 className="section">Revision history</h2>
      {!supersession.ok ? (
        <p className="warn bad">{supersession.error.userFacing}</p>
      ) : !chain ? (
        <NoRecord what="revision" />
      ) : (
        <table>
          <thead>
            <tr><th>#</th><th>Revision</th><th>Status</th><th>Superseded at</th><th>Successor</th></tr>
          </thead>
          <tbody>
            {chain.steps.map((step, index) => (
              <tr key={step.claim_id}>
                <td>{index + 1}</td>
                <td className="mono">{step.claim_id}</td>
                <td className="mono">{step.status}</td>
                <td className="mono">{step.superseded_at ?? "—"}</td>
                <td className="mono">{step.successor_claim_id ?? "in force"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {detail ? (
        <Lineages structural={detail.independent_count} verifiable={detail.verifiable_count} />
      ) : null}
      {detail ? <Explanation steps={detail.explanation.steps} /> : null}
    </>
  );
}
