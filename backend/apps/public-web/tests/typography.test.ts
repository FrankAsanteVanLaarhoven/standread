import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The type scale is declared once, and the fonts actually load.
 *
 * This guards a defect git cannot see. Two commits edited `tokens.css` at
 * different points, so the rebase applied without conflict — and the file ended
 * up declaring `--f-sans`, `--f-mono` and the whole scale twice, with the older
 * block second. CSS cascade takes the last declaration, so an entire typography
 * change was being silently reverted on every page while the diff looked clean.
 *
 * Nothing in a normal review catches that. A duplicate custom property is legal
 * CSS, produces no warning, and the page still renders — just with the wrong
 * values. So the guard has to be mechanical.
 */

const SRC = path.resolve(__dirname, "..", "src");
const TOKENS = readFileSync(path.join(SRC, "app", "tokens.css"), "utf8");
const LAYOUT = readFileSync(path.join(SRC, "app", "layout.tsx"), "utf8");

/** Every token the type system is expressed in. */
const TYPOGRAPHY_TOKENS = [
  "--f-sans",
  "--f-mono",
  "--t-display",
  "--t-h1",
  "--t-h2",
  "--t-h3",
  "--t-op-lead",
  "--t-op",
  "--t-body",
  "--t-small",
  "--t-tech",
  "--t-micro",
] as const;

/** Declarations of `name:` at the top level of a rule, ignoring `var(--name)`
 *  references and anything inside a comment. */
function declarationsOf(token: string, css: string): string[] {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const pattern = new RegExp(`(^|[;{]|\\n)\\s*${token}\\s*:\\s*([^;]+);`, "g");
  return [...withoutComments.matchAll(pattern)].map((m) => m[2]!.trim());
}

describe("every typography token is declared exactly once", () => {
  it.each(TYPOGRAPHY_TOKENS)("%s has one declaration", (token) => {
    /* Two declarations means the later one silently wins and the earlier one is
       dead code that looks live. */
    const found = declarationsOf(token, TOKENS);

    expect(found).toHaveLength(1);
  });

  it("no token is redeclared anywhere else in the stylesheet layer", () => {
    const globals = readFileSync(path.join(SRC, "app", "globals.css"), "utf8");
    const offenders = TYPOGRAPHY_TOKENS.filter(
      (token) => declarationsOf(token, globals).length > 0,
    );

    // globals.css consumes tokens; it must never define them, or the same
    // override-by-cascade problem returns one file over.
    expect(offenders).toEqual([]);
  });
});

describe("the loaded fonts actually reach the page", () => {
  it("the sans token resolves through the variable next/font generates", () => {
    /* A literal family name would fall through to the fallback on every machine
       without the face installed — which is most of them — and would read as a
       font-loading flake rather than a token pointing at nothing. */
    const [declaration] = declarationsOf("--f-sans", TOKENS);

    expect(declaration).toContain("var(--font-geist-sans)");
  });

  it("the mono token resolves through its variable too", () => {
    const [declaration] = declarationsOf("--f-mono", TOKENS);

    expect(declaration).toContain("var(--font-geist-mono)");
  });

  it("both variables are the ones the layout actually defines", () => {
    /* The token can only resolve if the layout declares the same variable name
       and puts the class on an element the page is inside. */
    expect(LAYOUT).toMatch(/variable:\s*["']--font-geist-sans["']/);
    expect(LAYOUT).toMatch(/variable:\s*["']--font-geist-mono["']/);
  });

  it("the font variables are applied to the document body", () => {
    const bodyTag = LAYOUT.match(/<body[^>]*>/)?.[0] ?? "";

    expect(bodyTag).toContain("geistSans.variable");
    expect(bodyTag).toContain("geistMono.variable");
  });

  it("each font token names a fallback, so nothing renders as nothing", () => {
    for (const token of ["--f-sans", "--f-mono"] as const) {
      const [declaration] = declarationsOf(token, TOKENS);
      // A var() with no following family means an unloaded font renders in the
      // browser default rather than the intended fallback.
      expect(declaration!.split(",").length).toBeGreaterThan(1);
    }
  });
});

describe("the scale keeps its shape", () => {
  it("display is larger than h1, which is larger than h2", () => {
    /* Catches a merge that keeps one declaration of each but takes them from
       two different designs, which uniqueness alone would not notice. */
    const max = (token: string): number => {
      const [declaration] = declarationsOf(token, TOKENS);
      const numbers = [...declaration!.matchAll(/([\d.]+)rem/g)].map((m) => Number(m[1]));
      return Math.max(...numbers);
    };

    expect(max("--t-display")).toBeGreaterThan(max("--t-h1"));
    expect(max("--t-h1")).toBeGreaterThan(max("--t-h2"));
    expect(max("--t-h2")).toBeGreaterThan(max("--t-h3"));
  });

  it("the application shell reads at operational size, not display size", () => {
    /* Inside a workspace the reader knows where they are; an oversized heading
       spends the fold restating it. */
    const globals = readFileSync(path.join(SRC, "app", "globals.css"), "utf8");
    const headline = globals.match(/\.ws-headline h1 \{[^}]*\}/)?.[0] ?? "";

    expect(headline).toContain("--t-op-lead");
    expect(headline).not.toContain("--t-h1");
    expect(headline).not.toContain("--t-display");
  });
});
