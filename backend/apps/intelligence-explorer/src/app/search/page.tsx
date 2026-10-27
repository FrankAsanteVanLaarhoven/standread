import Link from "next/link";

import { api, attempt } from "@/lib/client";
import { CoveragePanel, Warnings } from "@/components/panels";
import type {
  CategoryResult,
  ClaimMatch,
  EntityMatch,
  RelationshipMatch,
  SourceMatch,
} from "@/lib/types";

export const dynamic = "force-dynamic";

/**
 * Four answers, labelled, never merged.
 *
 * The API keeps the categories apart because their scores measure different
 * things; this page keeps them apart on screen for the same reason. Every
 * category is rendered even when it matched nothing, so a reader can tell
 * "no sources matched" from "sources are not searched".
 */

function CategoryHeader<T>({ title, result }: { title: string; result: CategoryResult<T> }) {
  return (
    <h2 className="section">
      {title}
      <span className="sub" style={{ float: "right", fontWeight: 400 }}>
        {result.truncated
          ? `showing ${result.rows.length} of ${result.matched}`
          : `${result.matched} matched`}
      </span>
    </h2>
  );
}

/**
 * The badge that stops a candidate reading as an identification.
 *
 * `auto_selectable` comes from the API and is not recomputed here. A row that
 * is not auto-selectable still links — a journalist may absolutely open it —
 * but it is labelled so that opening it is a choice rather than a default.
 */
function MatchBadge({ row }: { row: EntityMatch }) {
  if (row.match_type === "ambiguous") {
    return <span className="pill no">ambiguous — others match this equally</span>;
  }
  if (row.requires_context) {
    return <span className="pill no">single-token name — needs corroborating context</span>;
  }
  if (row.resolution_status === "awaiting_review") {
    return <span className="pill no">identity awaiting review</span>;
  }
  if (!row.auto_selectable) {
    return <span className="pill">candidate — {row.match_type.replace(/_/g, " ")}</span>;
  }
  return <span className="pill ok">{row.match_type.replace(/_/g, " ")}</span>;
}

function Entities({ result }: { result: CategoryResult<EntityMatch> }) {
  return (
    <section>
      <CategoryHeader title="Entities" result={result} />
      {result.rows.length === 0 ? (
        <p className="empty">
          No entity recorded under that name. Absence of a record is not evidence that none exists.
        </p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Kind</th>
              <th>Matched on</th>
              <th>How</th>
              <th>Also known as</th>
              <th>Context</th>
            </tr>
          </thead>
          <tbody>
            {result.rows.map((row) => (
              <tr key={row.entity_id}>
                <td>
                  <Link href={`/entities/${encodeURIComponent(row.entity_id)}`}>
                    {row.canonical_name}
                  </Link>
                  <br />
                  <span className="mono sub">{row.entity_id}</span>
                </td>
                <td className="mono">{row.entity_kind}</td>
                <td>{row.matched_on}</td>
                <td>
                  <MatchBadge row={row} />
                </td>
                <td className="sub">{row.aliases.join(", ") || "—"}</td>
                <td className="sub">{row.context.join(", ") || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function Claims({ result }: { result: CategoryResult<ClaimMatch> }) {
  return (
    <section>
      <CategoryHeader title="Claims" result={result} />
      {result.rows.length === 0 ? (
        <p className="empty">
          No claim statement matches that text. Absence of a record is not evidence that none
          exists.
        </p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Statement in force</th>
              <th>Status</th>
              <th>Recorded</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {result.rows.map((row) => (
              <tr key={row.claim_lineage_id}>
                <td>
                  <Link href={`/claims/${encodeURIComponent(row.revision_in_force)}`}>
                    {row.statement}
                  </Link>
                  <br />
                  <span className="mono sub">{row.claim_lineage_id}</span>
                </td>
                <td className="mono">{row.status}</td>
                <td className="mono">{row.recorded_at}</td>
                <td>
                  {row.superseded ? (
                    <span className="pill no">matched a corrected revision</span>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function Sources({ result }: { result: CategoryResult<SourceMatch> }) {
  return (
    <section>
      <CategoryHeader title="Sources" result={result} />
      {result.rows.length === 0 ? (
        <p className="empty">
          No source name matches that text. Protected sources are never matchable by name, so an
          empty result here says nothing about whether one exists.
        </p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Source</th>
              <th>Directness</th>
              <th>Matched</th>
            </tr>
          </thead>
          <tbody>
            {result.rows.map((row) => (
              <tr key={row.source_id}>
                <td>
                  <Link href={`/sources/${encodeURIComponent(row.source_id)}`}>
                    {row.display_name}
                  </Link>
                  <br />
                  <span className="mono sub">{row.source_id}</span>
                </td>
                <td className="mono">{row.directness}</td>
                <td className="sub">{row.match_type.replace(/_/g, " ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function Relationships({ result }: { result: CategoryResult<RelationshipMatch> }) {
  return (
    <section>
      <CategoryHeader title="Relationships" result={result} />
      {result.rows.length === 0 ? (
        <p className="empty">
          No projected relationship reached through a matching entity. Absence of an edge is not
          evidence that no relationship exists.
        </p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Edge</th>
              <th>Subject</th>
              <th>Predicate</th>
              <th>Object</th>
              <th>Reached as</th>
              <th>Valid</th>
            </tr>
          </thead>
          <tbody>
            {result.rows.map((row) => (
              <tr key={`${row.edge_id}-${row.matched_as}`}>
                <td>
                  <Link href={`/relationships/${encodeURIComponent(row.edge_id)}`}>explain</Link>
                </td>
                <td className="mono">{row.subject_entity_id}</td>
                <td className="mono">{row.predicate}</td>
                <td className="mono">{row.object_entity_id}</td>
                <td className="sub">{row.matched_as}</td>
                <td className="mono">
                  {row.valid_from ?? "—"} → {row.valid_to ?? "open"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const raw = params.q;
  const query = ((Array.isArray(raw) ? raw[0] : raw) ?? "").trim();

  if (!query) {
    return (
      <>
        <h1>Search</h1>
        <p className="sub">
          Type a name, a club, a source or a phrase from a claim. Press <kbd>/</kbd> to focus the
          search box from anywhere.
        </p>
        <p className="empty">Nothing searched yet.</p>
      </>
    );
  }

  const result = await attempt(() => api.globalSearch(query, { limit: 10 }));

  if (!result.ok) {
    return (
      <>
        <h1>Search</h1>
        <p className="warn bad">{result.error.userFacing}</p>
      </>
    );
  }

  const found = result.value;
  return (
    <>
      <h1>
        Results for <span className="mono">{found.query}</span>
      </h1>
      <p className="sub">
        Four categories, ranked separately. Nothing here chooses which category answers your
        question, and nothing selects an entity on your behalf.
      </p>
      <Warnings warnings={found.warnings} />
      <Entities result={found.entities} />
      <Claims result={found.claims} />
      <Sources result={found.sources} />
      <Relationships result={found.relationships} />
      <CoveragePanel coverage={found.coverage} />
    </>
  );
}
