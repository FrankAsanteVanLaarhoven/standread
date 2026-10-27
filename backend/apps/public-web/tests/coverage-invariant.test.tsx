import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { Coverage } from "@/components/intelligence/shared";
import { executable, frontendSources, read } from "./source-text";
import type { CustomerCoverage, CustomerEnvelopeCoverage } from "@/lib/intelligence";

/**
 * One invariant, tested four ways.
 *
 * > No customer intelligence context may render without a non-empty coverage
 * > declaration.
 *
 * Coverage is what a response does *not* look at. A context that renders
 * without it shows a member a partial answer with nothing saying it is partial,
 * and a blank coverage line is worse than none — it reads as "nothing is out of
 * scope", the exact inverse of what it would be saying.
 *
 * This nearly shipped. The facade names the field `scope` on a source profile
 * and `summary` inside a list envelope; one mirrored interface satisfied `tsc`
 * for both, and every envelope-backed context rendered an empty coverage line
 * while type-checking perfectly.
 */

afterEach(cleanup);

const CONTEXTS = ["IntelligenceContext", "EntityContext", "ClaimContext", "SourceContext"] as const;

function contextsSource(): string {
  return executable(read(frontendSources().find((f) => f.endsWith("intelligence/contexts.tsx"))!));
}

describe("every context declares coverage", () => {
  it.each(CONTEXTS)("%s renders a Coverage element", (name) => {
    /* Structural rather than a render assertion: each context needs live
       backend outcomes to render, and a component that only renders coverage on
       the happy path still fails the invariant. */
    const source = contextsSource();
    const start = source.indexOf(`export function ${name}(`);
    const next = CONTEXTS.map((c) => source.indexOf(`export function ${c}(`))
      .filter((i) => i > start)
      .sort((a, b) => a - b)[0];
    const body = source.slice(start, next === undefined ? source.length : next);

    expect(start).toBeGreaterThan(-1);
    // The search context declares coverage through the response's own
    // categories and warnings; the other three mount <Coverage/> directly.
    const declares = body.includes("<Coverage") || body.includes("categories_searched");
    expect(declares).toBe(true);
  });

  it("the anti-vacuity check: the parser actually found the contexts", () => {
    /* A scan that found nothing passes every assertion above it. */
    const source = contextsSource();

    for (const name of CONTEXTS) {
      expect(source).toContain(`export function ${name}(`);
    }
    expect(source.length).toBeGreaterThan(2000);
  });
});

describe("a coverage line is never blank", () => {
  it("renders the scope of a profile-shaped coverage", () => {
    const coverage: CustomerCoverage = { scope: "publication history only", known_gaps: [] };

    render(<Coverage coverage={coverage} />);

    expect(screen.getByText("publication history only")).toBeTruthy();
  });

  it("renders the summary of an envelope-shaped coverage", () => {
    /* The defect this file exists for. Reading `scope` from an envelope yields
       undefined, which React renders as nothing at all. */
    const coverage: CustomerEnvelopeCoverage = {
      summary: "relationship-bearing claims only",
      known_gaps: [],
    };

    render(<Coverage coverage={coverage} />);

    expect(screen.getByText("relationship-bearing claims only")).toBeTruthy();
  });

  it("never renders an empty statement for either shape", () => {
    for (const coverage of [
      { scope: "a", known_gaps: [] },
      { summary: "b", known_gaps: [] },
    ] as (CustomerCoverage | CustomerEnvelopeCoverage)[]) {
      const { container, unmount } = render(<Coverage coverage={coverage} />);
      expect((container.querySelector(".cov span")?.textContent ?? "").trim().length).toBeGreaterThan(0);
      unmount();
    }
  });

  it("lists the known gaps rather than implying there are none", () => {
    render(
      <Coverage coverage={{ scope: "s", known_gaps: ["legacy subjects are not included"] }} />,
    );

    expect(screen.getByText("legacy subjects are not included")).toBeTruthy();
  });

  it("does not silently substitute fallback text for a malformed response", () => {
    /* A default like "coverage unavailable" would let a wrong field name render
       as a plausible sentence, which is how the original defect stayed
       invisible. Better that a malformed shape is obviously wrong. */
    const source = executable(
      read(frontendSources().find((f) => f.endsWith("intelligence/shared.tsx"))!),
    );
    /* Bounded at the next export. The slice ran to the end of the file, so
       every component declared after `Coverage` was scanned by a rule written
       about `Coverage` — which is a guard that grows stricter by accident and
       reports the wrong component when it fires. */
    const start = source.indexOf("export function Coverage");
    const next = source.indexOf("export function", start + 1);
    expect(start).toBeGreaterThan(-1);
    expect(next).toBeGreaterThan(start);
    const coverageFn = source.slice(start, next);

    expect(coverageFn).not.toMatch(/\?\?\s*["'`]/);
    expect(coverageFn).toContain('"scope" in coverage');
  });
});

describe("the two coverage shapes stay distinct in the type layer", () => {
  it("the mirror declares both, and neither is optional", () => {
    /* Normalising them to one optional interface would make the wrong field
       name a compile-time success again. */
    const mirror = executable(
      read(frontendSources().find((f) => f.endsWith("lib/intelligence.ts"))!),
    );

    expect(mirror).toMatch(/interface CustomerCoverage\s*\{[^}]*scope:\s*string/);
    expect(mirror).toMatch(/interface CustomerEnvelopeCoverage\s*\{[^}]*summary:\s*string/);
    expect(mirror).not.toMatch(/scope\?:/);
    expect(mirror).not.toMatch(/summary\?:/);
  });

  it("the envelope uses the envelope shape and the profile uses the profile shape", () => {
    const mirror = executable(
      read(frontendSources().find((f) => f.endsWith("lib/intelligence.ts"))!),
    );
    /* Anchored on the generic parameter list, because the envelope became
       `CustomerEnvelope<Row>` when the row shapes were pinned. An anchor that
       stops matching makes `indexOf` return -1 and slices one character, which
       fails loudly here rather than passing on an empty string. */
    const start = mirror.indexOf("interface CustomerEnvelope<");
    expect(start).toBeGreaterThan(-1);
    const envelope = mirror.slice(start);
    const profile = mirror.slice(
      mirror.indexOf("interface CustomerSourceProfile"),
      mirror.indexOf("interface CustomerSourceResponse"),
    );

    expect(envelope).toMatch(/coverage:\s*CustomerEnvelopeCoverage/);
    expect(profile).toMatch(/coverage:\s*CustomerCoverage/);
  });
});
