import type { Coverage, Envelope, ExplanationStep } from "@/lib/types";

/**
 * Shared rendering for the parts of an answer that are not the answer.
 *
 * Coverage, warnings, clock and explanation are what separate this from a
 * football website. They are rendered on every surface rather than tucked into
 * a details pane, because a partial result read as complete is the failure the
 * backend spends most of its invariants preventing.
 */

export function CoveragePanel({ coverage }: { coverage: Coverage }) {
  return (
    <div className="panel">
      <h2 className="section">Coverage</h2>
      <dl className="kv">
        <dt>scope</dt>
        <dd className="mono">{coverage.scope}</dd>
        <dt>unstructured claims</dt>
        <dd>
          <span className={coverage.includes_unstructured_claims ? "pill ok" : "pill no"}>
            {coverage.includes_unstructured_claims ? "included" : "excluded"}
          </span>
        </dd>
        <dt>legacy subjects</dt>
        <dd>
          <span className={coverage.legacy_subjects_included ? "pill ok" : "pill no"}>
            {coverage.legacy_subjects_included ? "included" : "excluded"}
          </span>
        </dd>
      </dl>
      {coverage.reason ? <p className="sub" style={{ marginTop: 8 }}>{coverage.reason}</p> : null}
    </div>
  );
}

export function Warnings({ warnings }: { warnings: string[] }) {
  if (warnings.length === 0) return null;
  return (
    <div>
      {warnings.map((warning) => (
        <p className="warn" key={warning}>
          {warning}
        </p>
      ))}
    </div>
  );
}

export function ClockBadge({ envelope }: { envelope: Envelope<unknown> }) {
  return (
    <p className="sub">
      ordered by <code>{envelope.clock_name}</code>
      {envelope.as_of ? (
        <>
          {" · as of "}
          <code>{envelope.as_of}</code>
        </>
      ) : (
        " · no as_of applied"
      )}
    </p>
  );
}

export function Explanation({ steps }: { steps: ExplanationStep[] }) {
  if (steps.length === 0) return null;
  return (
    <div className="panel">
      <h2 className="section">Explanation</h2>
      <table>
        <tbody>
          {steps.map((step) => (
            <tr key={`${step.kind}-${step.id}-${step.detail}`}>
              <td className="mono" style={{ whiteSpace: "nowrap" }}>{step.kind}</td>
              <td className="mono">{step.id}</td>
              <td>{step.detail}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * The open-world empty state.
 *
 * Never "this player has no agent". The API returns no confirmed negative
 * propositions, so a UI that phrased absence as a fact would be asserting
 * something about a real person that no source ever claimed.
 */
export function NoRecord({ what }: { what: string }) {
  return (
    <p className="empty">
      No confirmed {what} recorded. Absence of a record is not evidence that none exists.
    </p>
  );
}

export function Lineages({
  structural,
  verifiable,
}: {
  structural: number;
  verifiable: number;
}) {
  return (
    <div className="panel">
      <h2 className="section">Lineages</h2>
      <dl className="kv">
        <dt>reported origins</dt>
        <dd className="count">{structural}</dd>
        <dt>independently checkable</dt>
        <dd className="count" style={{ color: verifiable === 0 ? "var(--bad)" : undefined }}>
          {verifiable}
        </dd>
      </dl>
      {verifiable === 0 && structural > 0 ? (
        <p className="warn bad">
          No independently checkable origin. Every support traces to a source we cannot reach,
          so this is not corroboration.
        </p>
      ) : null}
    </div>
  );
}
