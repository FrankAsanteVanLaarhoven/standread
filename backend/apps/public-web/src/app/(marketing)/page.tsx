import Link from "next/link";

import { Reveal } from "@/components/Reveal";
import { HeroCommandCentre, HeroTacticalGrid } from "@/components/scenes";

export const dynamic = "force-static";

/**
 * The landing page: one argument in nine beats.
 *
 * Not a feature catalogue. A catalogue asks a reader to assemble the case for
 * the product themselves out of a grid of equal-weight tiles; a narrative makes
 * the case in an order, which is what a serious buyer — a newsroom, a club, a
 * broadcaster — actually needs before they will believe a claim about evidence.
 *
 * Each section is independently understandable, so a reader arriving at an
 * anchor mid-page is not stranded, and the scroll reveal carries hierarchy
 * rather than decoration.
 *
 * Every claim is either implemented or explicitly labelled as planned. That is
 * not caution for its own sake: a platform selling provenance cannot have a
 * marketing page that asserts more than the system knows, and the first person
 * to notice would be exactly the journalist it is pitched at.
 */
export default function Home() {
  return (
    <>
      {/* 1 — Mission. */}
      <section className="hero">
        <HeroCommandCentre />
        <div className="scene-mask" />
        <div className="wrap hero-copy">
          <p className="eyebrow">Evidence-backed football intelligence</p>
          <h1>The Intelligence Operating System for Football</h1>
          <p>
            Most football products tell you what happened. This one tells you how it knows —
            and shows you the evidence, the corrections and the contradictions behind every
            claim it makes.
          </p>
          <div className="hero-cta">
            <Link className="btn primary" href="/signup">
              Start free
            </Link>
            <Link className="btn" href="/pricing">
              Compare membership
            </Link>
          </div>
        </div>
      </section>

      {/* 2 — The canvas: what the product actually is. */}
      <Reveal>
        <section className="band" id="canvas">
          <div className="wrap split">
            <div>
              <p className="eyebrow">One connected context</p>
              <h2>Not a feed. A workspace.</h2>
              <p className="sub">
                Select a claim, a source, a player or a hypothesis and the whole environment
                reorganises around it. Evidence, time, relationships and rights stop being
                separate screens and become four views of the one thing you are looking at.
              </p>
              <p className="sub">
                There is no recommendation rail, no infinite scroll and nothing competing for
                your attention with the object you came to understand.
              </p>
            </div>
            <HeroTacticalGrid className="inline" />
          </div>
        </section>
      </Reveal>

      {/* 3 — How evidence becomes intelligence. The core argument. */}
      <Reveal>
        <section className="band" id="evidence">
          <div className="wrap">
            <p className="eyebrow">How evidence becomes intelligence</p>
            <h2>Eleven outlets repeating one briefing is one source, not eleven.</h2>
            <p className="sub">
              Corroboration is computed from evidence ancestry, never from a byline count. That
              single decision is what separates an intelligence system from an aggregator.
            </p>
            <div className="steps">
              {EVIDENCE_STEPS.map((step, index) => (
                <div className="step" key={step.title}>
                  <span className="n">{String(index + 1).padStart(2, "0")}</span>
                  <div>
                    <h3>{step.title}</h3>
                    <p>{step.body}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      </Reveal>

      {/* 4 — Live command centre. */}
      <Reveal>
        <section className="band" id="live">
          <div className="wrap">
            <p className="eyebrow">Live match command centre</p>
            <h2>The match, its evidence and its rights on one surface.</h2>
            <p className="sub">
              Adaptive screens around a single master context — score and official clock, event
              timeline, provider disagreement where two feeds time the same event differently,
              and the rights state governing every one of them.
            </p>
            <p>
              <span className="tag planned">Planned for M6.11</span>
            </p>
          </div>
        </section>
      </Reveal>

      {/* 5 — Tactical analysis. */}
      <Reveal>
        <section className="band" id="tactical">
          <div className="wrap split">
            <div>
              <p className="eyebrow">Tactical analysis</p>
              <h2>Draw over the game. Keep the evidence attached.</h2>
              <p className="sub">
                Annotations are vector layers bound to a match clock and a source timecode —
                never burned into video. When a licence ends, a diagram drawn over that footage
                is recorded as resting on a source that can no longer be reached, and says so.
              </p>
              <p>
                <span className="tag planned">Planned for M6.9</span>
              </p>
            </div>
            <HeroTacticalGrid className="inline" />
          </div>
        </section>
      </Reveal>

      {/* 6 — Professional reporting. */}
      <Reveal>
        <section className="band" id="reporting">
          <div className="wrap">
            <p className="eyebrow">Professional reporting</p>
            <h2>Export the finding. The evidence goes with it.</h2>
            <p className="sub">
              A report leaves NQ-FIN carrying the lineage behind every figure it states, so the
              person who receives it can check the claim rather than trust the sender.
            </p>
            <p>
              <span className="tag planned">Planned for M8</span>
            </p>
          </div>
        </section>
      </Reveal>

      {/* 7 — Membership and rights. The honest section. */}
      <Reveal>
        <section className="band" id="rights">
          <div className="wrap">
            <p className="eyebrow">Membership and rights</p>
            <h2>Three ways to watch, and one of them is honest about not watching.</h2>
            <p className="sub">
              NQ-FIN shows match video only through streams it is licensed or explicitly
              authorised to distribute. Membership buys tools; content rights are held by
              broadcasters or licensed separately. Neither implies the other, and the product
              will not let them.
            </p>
            <div className="claimlines">
              {RIGHTS_MODES.map((mode) => (
                <div className="claimline" key={mode.title}>
                  <div>
                    <h3>{mode.title}</h3>
                    <p>{mode.body}</p>
                  </div>
                  <span className={`tag ${mode.tone}`}>{mode.status}</span>
                </div>
              ))}
            </div>
          </div>
        </section>
      </Reveal>

      {/* 8 — Enterprise. */}
      <Reveal>
        <section className="band" id="enterprise">
          <div className="wrap">
            <p className="eyebrow">Built for</p>
            <h2>Everyone who has to be right about football.</h2>
            <div className="claimlines">
              {AUDIENCES.map((audience) => (
                <div className="claimline" key={audience.title}>
                  <div>
                    <h3>{audience.title}</h3>
                    <p>{audience.body}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      </Reveal>

      {/* 9 — Join. */}
      <Reveal>
        <section className="band" id="join">
          <div className="wrap">
            <h2>Start free, or ask about professional access.</h2>
            <p className="sub">
              A free account gives you scores, commentary, basic analysis and the provenance
              behind them. Professional tiers add the investigation and reporting tools.
            </p>
            <div className="hero-cta">
              <Link className="btn primary" href="/signup">
                Create an account
              </Link>
              <Link className="btn" href="/pricing">
                Compare membership
              </Link>
            </div>
          </div>
        </section>
      </Reveal>
    </>
  );
}

const EVIDENCE_STEPS: readonly { title: string; body: string }[] = [
  {
    title: "Every claim keeps its first source",
    body: "A statement enters the graph attached to who said it, when, and where they got it. Repetition downstream adds reach, not weight.",
  },
  {
    title: "Corroboration is traced, not counted",
    body: "Independence is computed by walking evidence ancestry. Two outlets sharing an origin corroborate nothing, however many times they publish.",
  },
  {
    title: "Corrections stay visible",
    body: "The graph is append-only. A correction is a new record linked to what it replaced, so what was believed — and when — remains answerable.",
  },
  {
    title: "Contradictions are surfaced, never filtered",
    body: "Contested claims stay on screen. Hiding them would let the sheer volume of reporting decide what you see.",
  },
  {
    title: "Unreachable citations are marked as such",
    body: "A report citing something nobody can retrieve is recorded honestly. Structurally it is support; evidentially it is nothing, and the interface says which.",
  },
];

const RIGHTS_MODES: readonly {
  title: string;
  body: string;
  status: string;
  tone: string;
}[] = [
  {
    title: "Your own subscription",
    body: "Link a broadcaster account you already pay for. NQ-FIN never asks for, receives or stores the password — you authenticate with the provider directly.",
    status: "Sandbox provider only",
    tone: "planned",
  },
  {
    title: "Licensed feeds",
    body: "Where NQ-FIN negotiates rights, playback, replay and permitted recording run inside the platform.",
    status: "Not started",
    tone: "planned",
  },
  {
    title: "Metadata companion",
    body: "Where the video right sits elsewhere: live score, official clock, timeline, commentary, tactical data and intelligence. A complete product, not a degraded one.",
    status: "Available",
    tone: "verified",
  },
];

const AUDIENCES: readonly { title: string; body: string }[] = [
  {
    title: "Journalists",
    body: "Trace a transfer story to its first source and see who repeated whom before you publish.",
  },
  {
    title: "Clubs and analysts",
    body: "Opposition structure, pressing triggers and squad intelligence with the evidence attached.",
  },
  {
    title: "Agents",
    body: "Representation history, contract context and market signals, each traceable to its origin.",
  },
  {
    title: "Broadcasters",
    body: "Talking points with citations attached, ready for air and checkable on air.",
  },
];
