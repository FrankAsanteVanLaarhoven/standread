import Link from "next/link";

export const dynamic = "force-static";

/**
 * Membership.
 *
 * No prices are shown. Not an oversight — nothing has been priced, and a
 * plausible number on this page would be the one claim on the whole site that a
 * reader would act on financially. What each tier *includes* is real: it is the
 * capability set the rights engine actually enforces.
 *
 * The line this page exists to hold: membership buys tools, never content. A
 * pricing page is exactly where a product starts implying that paying more gets
 * you more football, and for NQ-FIN that would be false.
 */

const TIERS: readonly {
  name: string;
  intent: string;
  includes: readonly string[];
  featured?: boolean;
}[] = [
  {
    name: "Free",
    intent: "Follow the game with the evidence attached.",
    includes: ["Live score and official clock", "Text commentary", "Basic analysis", "Provenance on every claim"],
  },
  {
    name: "Fan Premium",
    intent: "For readers who want the full evidence trail.",
    includes: ["Everything in Free", "Full lineage and contradiction views", "Replay where a licence permits"],
    featured: true,
  },
  {
    name: "Professional",
    intent: "For journalists, analysts and agents who have to be right.",
    includes: ["Everything in Fan Premium", "Investigation workspace", "Multiview where a licence permits", "Report exports (M8)"],
  },
  {
    name: "Enterprise",
    intent: "For clubs, broadcasters and newsrooms.",
    includes: ["Everything in Professional", "Commercial-use licensing", "Multiple seats", "Negotiated content rights"],
  },
];

export default function Pricing() {
  return (
    <section className="band" style={{ paddingTop: "calc(var(--s-9) + var(--s-7))" }}>
      <div className="wrap">
        <p className="eyebrow">Membership</p>
        <h2>Membership buys tools. It never buys content.</h2>
        <p className="sub">
          The right to show a match is held by a broadcaster or licensed separately. Upgrading
          your membership adds NQ-FIN capabilities; it does not grant you video that somebody
          else licensed, and the product will not pretend otherwise.
        </p>

        <div className="tiers" style={{ marginTop: "var(--s-6)" }}>
          {TIERS.map((tier) => (
            <article className={`tier${tier.featured ? " featured" : ""}`} key={tier.name}>
              <div>
                <h3 style={{ fontSize: "var(--t-h3)" }}>{tier.name}</h3>
                <p style={{ margin: "var(--s-2) 0 0", color: "var(--c-text-dim)", fontSize: "var(--t-small)" }}>
                  {tier.intent}
                </p>
              </div>
              <ul>
                {tier.includes.map((item) => (
                  <li key={item}>
                    <span aria-hidden="true" style={{ color: "var(--c-accent)" }}>
                      ·
                    </span>
                    {item}
                  </li>
                ))}
              </ul>
              <p className="empty" style={{ margin: 0 }}>
                Not yet priced
              </p>
            </article>
          ))}
        </div>

        <p className="note" style={{ marginTop: "var(--s-6)" }}>
          Nothing on this page is priced because nothing has been priced. When it is, the figure
          will appear here and nowhere else.
        </p>

        <p style={{ marginTop: "var(--s-5)" }}>
          <Link className="btn primary" href="/signup">
            Start free
          </Link>
        </p>
      </div>
    </section>
  );
}
