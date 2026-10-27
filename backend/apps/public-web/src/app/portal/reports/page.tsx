import { StateBadge } from "@/components/workspace/anatomy";

export const dynamic = "force-dynamic";

/**
 * Reports.
 *
 * A context that is honestly empty. The export pipeline arrives in M8, and this
 * page says so rather than showing a disabled toolbar, a sample report, or an
 * empty table with column headings — each of which implies the feature exists
 * and merely has no data in it. It does not exist.
 */

const FORMATS = ["PDF", "DOCX", "PPTX", "XLSX", "CSV", "JSON"] as const;

export default function ReportsContext() {
  return (
    <>
      <div className="ws-headline">
        <p className="kindline">Reports</p>
        <h1>Nothing to export yet</h1>
        <p className="qualifier">
          Reporting turns an investigation into a document that carries its own provenance. It has
          not been built.
        </p>
      </div>

      <section className="obj" aria-label="Reporting">
        <div className="obj-band obj-ident">
          <div className="row-item">
            <span className="lead">
              <span className="name">Report exports</span>
              <span className="sub"> · every figure traceable to the claim behind it</span>
            </span>
            <StateBadge tone="planned" label="Planned · M8" />
          </div>
        </div>
        <div className="obj-band">
          <div className="rows">
            {FORMATS.map((format) => (
              <div className="row-item" key={format}>
                <span className="lead">{format}</span>
                <span className="meta">M8</span>
              </div>
            ))}
          </div>
          <p className="empty">
            There is no draft, template or sample behind this. When it exists, an export will carry
            the evidence for each figure it states.
          </p>
        </div>
      </section>
    </>
  );
}
