import Link from "next/link";
import { api, attempt } from "@/lib/client";
import { configurationStatus } from "@/lib/config";

export const dynamic = "force-dynamic";

/**
 * What this deployment can currently answer.
 *
 * Counts come from the API or are shown as unavailable. Nothing is inferred:
 * a number this page invented would be the first fabricated figure in a
 * product whose whole premise is not fabricating.
 */
export default async function Overview() {
  const config = configurationStatus();
  const [pending, blocked, assertions] = await Promise.all([
    attempt(() => api.pendingMentions({ limit: 200 })),
    attempt(() => api.blockedProjections({ limit: 200 })),
    attempt(() => api.firstAssertions({ limit: 200 })),
  ]);

  // Generic over row type: three different families feed this, and a signature
  // pinned to one of them would only widen by casting.
  const count = <T,>(result: { ok: true; value: { rows: T[] } } | { ok: false }) =>
    result.ok ? String(result.value.rows.length) : "not available";

  return (
    <>
      <h1>Intelligence overview</h1>
      <p className="sub">
        Read-only research preview. Counts are what the API returned for this snapshot, not
        totals for the deployment.
      </p>

      <div className="panel">
        <h2 className="section">Connectivity</h2>
        <dl className="kv">
          <dt>configuration</dt>
          <dd>
            <span className={config.configured ? "pill ok" : "pill no"}>
              {config.configured ? "credential present" : "unconfigured"}
            </span>
          </dd>
          <dt>API</dt>
          <dd>
            <span className={assertions.ok ? "pill ok" : "pill no"}>
              {assertions.ok ? "reachable and authenticated" : "unavailable"}
            </span>
          </dd>
          <dt>projection snapshot</dt>
          <dd className="mono">
            {assertions.ok ? "read families answering" : assertions.error.userFacing}
          </dd>
        </dl>
        {!config.configured ? <p className="warn bad">{config.detail}</p> : null}
      </div>

      <h2 className="section">Queues</h2>
      <table>
        <thead>
          <tr><th>Surface</th><th>Rows in snapshot</th><th /></tr>
        </thead>
        <tbody>
          <tr>
            <td>Mentions awaiting identity adjudication</td>
            <td className="count">{count(pending)}</td>
            <td><Link href="/editorial/pending-mentions">open</Link></td>
          </tr>
          <tr>
            <td>Claims blocked from projection</td>
            <td className="count">{count(blocked)}</td>
            <td><Link href="/editorial/blocked-projections">open</Link></td>
          </tr>
          <tr>
            <td>Claims with first-assertion attribution</td>
            <td className="count">{count(assertions)}</td>
            <td><Link href="/system/integrity">integrity</Link></td>
          </tr>
        </tbody>
      </table>

      <h2 className="section">What this preview is not</h2>
      <p className="sub">
        It shows what the graph holds and how it is known. It does not predict transfer
        completion, score sources, or publish anything. Those depend on work that has not been
        done, and showing a number for them would be inventing one.
      </p>
    </>
  );
}
