import "./globals.css";
import type { Metadata } from "next";
import Link from "next/link";

import { SearchBar } from "@/components/search-bar";

export const metadata: Metadata = {
  title: "NQ-FIN Intelligence Explorer — Internal Research Preview",
  description: "Read-only research preview over the NQ-FIN Football Intelligence Read API.",
};

/** Limitations shown on every page, not tucked behind an About link. */
const LIMITATIONS = [
  "structured proposition coverage only",
  "legacy subject migration blocked pending production census",
  "no editorial writes",
  "no source-reputation model",
  "no confidence reproducibility (Article VIII)",
  "no tactical analytics",
  "no real-time streaming",
];

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div className="banner">
          NQ-FIN Football Intelligence Explorer
          <span>Internal Research Preview</span>
          <span>Read-only</span>
        </div>
        {/* In the layout, so the query typed on one page survives navigation to
            the next — and so the recent-query list, which lives only in React
            state, is not thrown away on every route change. */}
        <SearchBar />
        <div className="shell">
          <nav className="rail">
            <h2>Intelligence</h2>
            <ul>
              <li><Link href="/">Overview</Link></li>
              <li><Link href="/search">Search</Link></li>
              <li><Link href="/system/integrity">Integrity</Link></li>
            </ul>
            <h2>Editorial</h2>
            <ul>
              <li><Link href="/editorial/pending-mentions">Pending mentions</Link></li>
              <li><Link href="/editorial/blocked-projections">Blocked projections</Link></li>
            </ul>
            <h2>Lookup</h2>
            <ul>
              <li className="sub">
                Search by name, or address a record directly:
                <br />
                <code>/entities/&lt;id&gt;</code>
                <br />
                <code>/claims/&lt;id&gt;</code>
                <br />
                <code>/relationships/&lt;id&gt;</code>
                <br />
                <code>/sources/&lt;id&gt;</code>
              </li>
            </ul>
            <h2>Not in this preview</h2>
            <ul>
              {LIMITATIONS.map((limitation) => (
                <li key={limitation} className="sub">{limitation}</li>
              ))}
            </ul>
          </nav>
          <main>{children}</main>
          <aside className="rail">
            <h2>About this preview</h2>
            <p className="sub">
              Every panel is served from the authenticated <code>/v1/intelligence</code> read
              API. Nothing here writes, resolves identity, or rebuilds a projection.
            </p>
            <p className="sub">
              Absence of a record is never rendered as a negative finding. Where the graph
              holds nothing, the panel says so and says why.
            </p>
          </aside>
        </div>
      </body>
    </html>
  );
}
