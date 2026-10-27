export const dynamic = "force-static";

/**
 * Company.
 *
 * Short, and free of the things a company page usually invents: no team
 * photographs, no customer logos, no founding anecdote, no traction figures.
 * NQ-FIN is early, and a page implying otherwise on a site selling provenance
 * would undermine the only thing the product is asking to be trusted about.
 */
export default function About() {
  return (
    <section className="band" style={{ paddingTop: "calc(var(--s-9) + var(--s-7))" }}>
      <div className="wrap">
        <p className="eyebrow">Company</p>
        <h2>NQ-FIN is being built in the open, and is early.</h2>
        <p className="sub">
          The thesis is narrow: football coverage has enormous volume and almost no provenance.
          Eleven outlets repeating one briefing reads as eleven confirmations, and there is no
          widely used system that can tell you it was one. NQ-FIN is that system.
        </p>
        <p className="sub">
          What exists today is the evidence graph, the truth-status machine, the source
          independence model, the discovery layer, a durable write path, and the membership and
          rights engine behind this site. The match domain, the live command centre, tactical
          analysis and reporting are specified and not yet built — each is labelled as planned
          wherever it appears.
        </p>
        <p className="sub">
          There is no agreement with any broadcaster. The only provider integration is a sandbox,
          named for what it is.
        </p>
      </div>
    </section>
  );
}
