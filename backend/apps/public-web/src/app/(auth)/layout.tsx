import Link from "next/link";

import { HeroTacticalGrid } from "@/components/scenes";

/**
 * Split screen: an original tactical scene on one side, a plain form on the
 * other.
 *
 * The form side is deliberately undecorated. Ornament around a password field
 * does not read as secure, and this is the one page where feeling secure and
 * being secure should point the same way.
 *
 * No broadcaster buttons here. Sky, DAZN and the rest are *content provider*
 * connections made from inside the portal after signing in — putting them on a
 * sign-in page would teach members that entering a broadcaster credential into
 * an NQ-FIN screen is normal, which is the habit that makes phishing work.
 */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="auth">
      <aside className="auth-scene" aria-hidden="true">
        <HeroTacticalGrid />
        <div className="scene-mask" />
        <div style={{ position: "relative", zIndex: 2 }}>
          <p className="eyebrow">NQ-FIN</p>
          <h2>Football intelligence with the evidence attached.</h2>
          <p>
            Provenance, corrections and contradictions on every claim. Rights-aware match access.
            Tactical analysis that keeps its sources.
          </p>
        </div>
      </aside>
      <main className="auth-form" id="main">
        <div className="auth-inner">
          <p className="eyebrow">
            <Link href="/">← NQ-FIN</Link>
          </p>
          {children}
        </div>
      </main>
    </div>
  );
}
