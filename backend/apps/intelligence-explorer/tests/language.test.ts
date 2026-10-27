import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

/**
 * Open-world language, enforced.
 *
 * The API returns no confirmed negative propositions, so any phrasing that
 * turned an empty result into a fact would assert something about a real person
 * that no source ever claimed.
 */

const APP = path.resolve(__dirname, "../src");

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...sources(full));
    else if (full.endsWith(".tsx") || full.endsWith(".ts")) out.push(full);
  }
  return out;
}

/**
 * Comments are stripped before matching.
 *
 * The first version of this check failed on `panels.tsx`, whose docstring
 * explains the rule by quoting the phrasing it forbids. A guard that cannot
 * tell prose about a rule from a violation of it gets an exception added, and
 * the exception is where the real violation later hides — the same lesson the
 * backend recorded for its own boundary checks.
 */
function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

/**
 * Whitespace is collapsed before matching.
 *
 * JSX wraps rendered prose at whatever column the formatter picks, so
 * "has no\n  agent" is one sentence to a reader and two lines to a regex. A
 * scan that matched raw source would miss every forbidden phrase that happened
 * to straddle a line break — which is most of them, since these appear inside
 * indented JSX.
 */
function oneLine(source: string): string {
  return source.replace(/\s+/g, " ");
}

const FORBIDDEN = [
  /has no agent/i,
  /is not represented/i,
  /has never played/i,
  /does not have a contract/i,
  /no relationship exists\b(?!\.)/i,
];

describe("empty states never assert a negative", () => {
  it("has sources to scan", () => {
    expect(sources(APP).length).toBeGreaterThan(8);
  });

  it("contains no closed-world phrasing", () => {
    for (const file of sources(APP)) {
      const text = oneLine(withoutComments(readFileSync(file, "utf8")));
      for (const pattern of FORBIDDEN) {
        expect(text, `${file} uses closed-world phrasing`).not.toMatch(pattern);
      }
    }
  });

  it("the shared empty state says absence is not evidence", () => {
    const panels = oneLine(readFileSync(path.join(APP, "components/panels.tsx"), "utf8"));
    expect(panels).toContain("Absence of a record is not evidence that none exists");
  });
});

describe("coverage and warnings are rendered, not hidden", () => {
  it("the coverage panel shows exclusions explicitly", () => {
    const panels = readFileSync(path.join(APP, "components/panels.tsx"), "utf8");
    expect(panels).toContain("legacy subjects");
    expect(panels).toContain("unstructured claims");
  });

  it("the entity page states both exclusions in prose", () => {
    const page = oneLine(readFileSync(path.join(APP, "app/entities/[entityId]/page.tsx"), "utf8"));
    expect(page).toContain("Claims without structured propositions are excluded");
    expect(page).toContain("Legacy subject values are excluded");
  });

  it("lineage counts are shown separately", () => {
    const panels = readFileSync(path.join(APP, "components/panels.tsx"), "utf8");
    expect(panels).toContain("reported origins");
    expect(panels).toContain("independently checkable");
  });

  it("every time-dependent page passes as_of to the API", () => {
    const entity = readFileSync(path.join(APP, "app/entities/[entityId]/page.tsx"), "utf8");
    expect(entity).toContain("currentRelationships(entityId, asOf)");
  });
});

describe("pending mentions stay read-only", () => {
  it("offers no adjudication control", () => {
    const page = readFileSync(path.join(APP, "app/editorial/pending-mentions/page.tsx"), "utf8");
    expect(page).not.toMatch(/<button/i);
    expect(page).toContain("Read-only");
  });
});
