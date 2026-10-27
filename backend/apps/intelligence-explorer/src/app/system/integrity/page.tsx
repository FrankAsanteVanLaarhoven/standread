import { api, attempt } from "@/lib/client";
import { CoveragePanel } from "@/components/panels";

export const dynamic = "force-dynamic";

/**
 * The panel that makes partial coverage impossible to present as complete.
 *
 * Everything here is either returned by the API or a statement about work that
 * has not been done. Nothing is estimated.
 */
const KNOWN_GAPS: { item: string; state: string; note: string }[] = [
  {
    item: "Legacy subject migration",
    state: "Blocked",
    note: "needs a dry-run census against a production snapshot; cannot be produced from the repository",
  },
  {
    item: "Confidence reproducibility (Article VIII)",
    state: "Not implemented",
    note: "no model version or evaluation time is recorded, so replay cannot separate an evidence change from an algorithm change",
  },
  {
    item: "Administrator recovery",
    state: "Not started",
    note: "a lost bootstrap credential currently requires database-level intervention",
  },
  { item: "Source reputation", state: "Not started", note: "M5.3" },
  { item: "Journalist terminal", state: "Not started", note: "M7" },
  { item: "Public portal", state: "Not started", note: "M8" },
  { item: "Tactical and predictive analytics", state: "Not started", note: "M9" },
];

export default async function Integrity() {
  const [assertions, blocked] = await Promise.all([
    attempt(() => api.firstAssertions({ limit: 200 })),
    attempt(() => api.blockedProjections({ limit: 200 })),
  ]);

  /* Read from the response rather than re-derived here. `certainty === "stub"`
     is the backend's rule for attributability, and a copy of it in the browser
     goes silently wrong the day a third certainty is added — the row now states
     the conclusion so there is one place it is decided. */
  const unattributable = assertions.ok
    ? assertions.value.rows.filter((row) => !row.is_attributable).length
    : null;

  return (
    <>
      <h1>Coverage and integrity</h1>
      <p className="sub">What this deployment can answer, and what it cannot.</p>

      <h2 className="section">Provenance quality</h2>
      {!assertions.ok ? (
        <p className="warn bad">{assertions.error.userFacing}</p>
      ) : (
        <dl className="kv">
          <dt>claims with attribution</dt>
          <dd className="count">{assertions.value.rows.length}</dd>
          <dt>origins not ingested</dt>
          <dd className="count" style={{ color: unattributable ? "var(--warn)" : undefined }}>
            {unattributable}
          </dd>
        </dl>
      )}
      {unattributable ? (
        <p className="warn">
          {unattributable} claim(s) cite a source we do not hold. Their originator is not
          attributable, and the earliest source we do hold is a republisher.
        </p>
      ) : null}

      <h2 className="section">Editorial backlog</h2>
      {blocked.ok ? (
        <p className="sub">{blocked.value.rows.length} claim(s) blocked from projection.</p>
      ) : (
        <p className="warn bad">{blocked.error.userFacing}</p>
      )}

      <h2 className="section">Known gaps</h2>
      <table>
        <thead><tr><th>Item</th><th>State</th><th>Why</th></tr></thead>
        <tbody>
          {KNOWN_GAPS.map((gap) => (
            <tr key={gap.item}>
              <td>{gap.item}</td>
              <td><span className="pill no">{gap.state}</span></td>
              <td className="sub">{gap.note}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {blocked.ok ? <CoveragePanel coverage={blocked.value.coverage} /> : null}
    </>
  );
}
