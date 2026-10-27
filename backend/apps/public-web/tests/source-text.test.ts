import { describe, expect, it } from "vitest";

import { executable, frontendSources, read, renderedCopy } from "./source-text";

/**
 * The stripper the static guards depend on.
 *
 * Tested directly because every guard built on it inherits its blind spots, and
 * a stripper that deletes too much makes every guard above it pass. That is the
 * worst failure available to a test suite: silent, green, and total.
 */

describe("a comment cannot delete the code a guard is looking for", () => {
  it("a line comment containing a block opener deletes only that line", () => {
    /* The real defect. `// … /v1/intelligence/* …` opened a block match that
       ran to the next close far below, erasing every route literal in between —
       so the guard checking the route boundary was disabled by the comment
       explaining the route boundary, and still passed. */
    const source = [
      "const a = 1;",
      "// never call `/v1/intelligence/*` from here",
      'const route = "/v1/customer-intelligence/search";',
      "const b = 2;",
    ].join("\n");

    const out = executable(source);

    expect(out).toContain("/v1/customer-intelligence/search");
    expect(out).toContain("const b = 2");
    expect(out).not.toContain("never call");
  });

  it("a real block comment is still removed", () => {
    expect(executable("const a = 1;\n/* explanation */\nconst b = 2;")).not.toContain(
      "explanation",
    );
  });

  it("a JSX comment expression is removed without eating its siblings", () => {
    const source = '<p>before</p>\n{/* a note */}\n<p>after</p>';

    const out = executable(source);

    expect(out).toContain("before");
    expect(out).toContain("after");
    expect(out).not.toContain("a note");
  });

  it("a trailing comment does not remove the statement before it", () => {
    const out = executable('const route = "/v1/customer-intelligence/search"; // the facade');

    expect(out).toContain("/v1/customer-intelligence/search");
    expect(out).not.toContain("the facade");
  });

  it("rendered copy joins a phrase a formatter split across lines", () => {
    /* How a line-wrapped name got past an earlier guard: the phrase a reader
       sees is one string, and the source is two. */
    const out = renderedCopy('<p>\n  Premier\n  League\n</p>');

    expect(out).toContain("Premier League");
  });
});

describe("the stripper does not quietly erase everything", () => {
  it("most of a real module survives", () => {
    /* An over-eager stripper makes every guard above it pass. Before the fix
       this file lost 37% of itself, including all nine facade routes. */
    const source = read(`${frontendSources().find((f) => f.endsWith("client.ts"))}`);

    const kept = executable(source);

    expect(kept.length / source.length).toBeGreaterThan(0.6);
    expect(kept).toContain("customer-intelligence");
  });

  it("every facade route literal survives stripping", () => {
    const client = read(frontendSources().find((f) => f.endsWith("client.ts"))!);

    const kept = executable(client);

    expect((kept.match(/customer-intelligence/g) ?? []).length).toBeGreaterThanOrEqual(9);
  });
});

describe("the file sweep reaches the whole application", () => {
  it("finds sources, and would notice if it stopped", () => {
    /* Anti-vacuity. A guard that scans an empty list passes every assertion in
       it, which is indistinguishable from a clean codebase. */
    const files = frontendSources();

    expect(files.length).toBeGreaterThan(20);
    expect(files.some((f) => f.includes("/components/"))).toBe(true);
    expect(files.some((f) => f.includes("/app/"))).toBe(true);
    expect(files.some((f) => f.includes("/lib/"))).toBe(true);
  });

  it("includes the intelligence contexts, which are the newest surface", () => {
    const files = frontendSources();

    expect(files.some((f) => f.endsWith("intelligence/contexts.tsx"))).toBe(true);
    expect(files.some((f) => f.endsWith("lib/intelligence.ts"))).toBe(true);
  });
});
