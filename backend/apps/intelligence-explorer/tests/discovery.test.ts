import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

import { readPageState } from "@/components/pagination";

/**
 * Discovery-specific rules, checked where each one actually lives.
 *
 * Cursor arithmetic is behaviour and gets exercised. The rest are properties of
 * the source — that categories are labelled separately, that the refusal rules
 * are not reimplemented here, that no page reintroduces offset paging — and
 * those are read structurally, with comments stripped first: a docstring that
 * explains a rule by quoting what it forbids is prose, and a scan that cannot
 * tell prose from a violation ends up with an exception carved into it.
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

function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

/**
 * Collapse whitespace before matching prose.
 *
 * JSX wraps rendered text at whatever column the formatter chooses, so a
 * sentence in the source is split at a point nobody decided and no reader sees.
 * A raw substring check against it does not test the sentence, it tests the line
 * width — and it fails, or worse passes, for reasons unrelated to the rule.
 */
function prose(source: string): string {
  return source.replace(/\s+/g, " ");
}

const read = (relative: string) => readFileSync(path.join(APP, relative), "utf8");

describe("the cursor stack", () => {
  it("starts empty on a first page", () => {
    expect(readPageState({}, 25)).toEqual({ cursor: undefined, stack: [], pageSize: 25 });
  });

  it("reads a stack back out of the url", () => {
    const state = readPageState({ cursor: "0.5|c", stack: "0.1|a~0.2|b", size: "50" }, 25);
    expect(state).toEqual({ cursor: "0.5|c", stack: ["0.1|a", "0.2|b"], pageSize: 50 });
  });

  it("refuses a page size the backend does not offer", () => {
    expect(readPageState({ size: "9999" }, 25).pageSize).toBe(25);
    expect(readPageState({ size: "not-a-number" }, 25).pageSize).toBe(25);
  });

  it("takes the first value when a param is repeated", () => {
    expect(readPageState({ cursor: ["0.1|a", "0.2|b"] }, 25).cursor).toBe("0.1|a");
  });
});

describe("pagination stays keyset", () => {
  it("no page sends an offset, page number or skip to the API", () => {
    for (const file of sources(APP)) {
      const text = withoutComments(readFileSync(file, "utf8"));
      expect(text, `${file} paginates by position`).not.toMatch(/\boffset\s*[:=]/);
      expect(text, `${file} paginates by position`).not.toMatch(/\bskip\s*[:=]/);
      expect(text, `${file} paginates by position`).not.toMatch(/\bpage\s*:\s*\d/);
    }
  });

  it("changing the page size drops the cursor and the stack", () => {
    // A cursor names a boundary at one page size and nothing at another.
    const source = withoutComments(read("components/pagination.tsx"));
    expect(source).toContain("href(basePath, keep, { size })");
  });

  it("renders no total unless the API returned one", () => {
    const source = read("components/pagination.tsx");
    expect(source).toContain("totalMatched !== null");
  });

  it("is reachable from the pages that page", () => {
    // Teeth: the assertions above hold trivially if nothing imports it.
    const importers = sources(path.join(APP, "app")).filter((file) =>
      readFileSync(file, "utf8").includes("@/components/pagination"),
    );
    expect(importers.length).toBeGreaterThanOrEqual(3);
  });
});

describe("search results keep their categories apart", () => {
  const page = read("app/search/page.tsx");

  it("labels each category explicitly", () => {
    for (const label of ["Entities", "Claims", "Sources", "Relationships"]) {
      expect(page).toContain(`title="${label}"`);
    }
  });

  it("says what a bounded category left out", () => {
    expect(page).toContain("showing ${result.rows.length} of ${result.matched}");
  });

  it("links every category to its own detail route", () => {
    for (const route of ["/entities/", "/claims/", "/relationships/", "/sources/"]) {
      expect(page).toContain(route);
    }
  });

  it("gives every category its own empty state", () => {
    // Per category rather than by counting: a count also catches the
    // nothing-searched-yet state and would have to be revised for any unrelated
    // empty message, which is how a check stops meaning what it says.
    const blocks = page.split(/^function /m);
    for (const name of ["Entities", "Claims", "Sources", "Relationships"]) {
      const block = blocks.find((b) => b.startsWith(`${name}(`));
      expect(block, `no ${name} category component`).toBeDefined();
      expect(block, `${name} renders no empty state`).toContain('className="empty"');
    }
  });

  it("phrases every empty category as a record gap rather than a finding", () => {
    const text = prose(page);
    expect(text).toContain("Absence of a record is not evidence that none exists");
    expect(text).toContain("Absence of an edge is not evidence that no relationship exists");
    expect(text).toContain("says nothing about whether one exists");
  });

  it("says an empty source result proves nothing about protected sources", () => {
    expect(prose(page)).toContain("Protected sources are never matchable by name");
  });
});

describe("the refusal rules are not reimplemented here", () => {
  it("branches on auto_selectable rather than recombining its inputs", () => {
    const page = withoutComments(read("app/search/page.tsx"));
    expect(page).toContain("row.auto_selectable");
    // The three inputs may be *displayed*; they must not be recombined into a
    // local verdict. An `&&` across them would be a second implementation of a
    // rule the API already owns.
    expect(page).not.toMatch(/requires_context\s*&&/);
    expect(page).not.toMatch(/match_type\s*===\s*"exact_\w+"\s*&&/);
  });
});

describe("the source page is not a ranking", () => {
  const page = read("app/sources/[sourceId]/page.tsx");

  it("renders the disclaimer from the API rather than a local caption", () => {
    expect(page).toContain("reputation_note: note");
    expect(page).toContain("{note}");
  });

  it("shows no reliability figure", () => {
    expect(withoutComments(page)).not.toContain("reliability_prior");
  });

  it("tells originating reporting from republication", () => {
    expect(prose(page)).toContain("originated here");
    expect(prose(page)).toContain("relayed from evidence we hold");
  });

  it("says a large derivative count is not a failure", () => {
    expect(prose(page)).toContain("not a failure");
  });
});
