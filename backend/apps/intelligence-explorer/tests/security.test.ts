import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

/**
 * The property this application must not lose.
 *
 * The credential is a bootstrap administrator key. Anything that reaches a
 * browser reaches anyone who opens dev tools, so these assertions run against
 * the built client output rather than against intent.
 */

const STATIC_DIR = path.resolve(__dirname, "../.next/static");

function everyFile(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...everyFile(full));
    else out.push(full);
  }
  return out;
}

describe("the API key never reaches the browser", () => {
  it("requires a completed build, and says so rather than dying on ENOENT", () => {
    /* The precondition, asserted before anything reads the directory.
     *
     * CI used to run this suite before `next build`, so `everyFile` threw
     * ENOENT deep inside a helper and the failure read as a broken test rather
     * than as a missing build. It failed closed, which is the only reason it
     * was caught — but the two must not be confused: a scan that *skipped*
     * when the bundle were absent would report green for a credential it never
     * looked for, and that is the version of this test that must never exist.
     *
     * Not a try/catch around the scan, and not a skip. An unmet precondition
     * for a security check is a failure of the check. */
    expect(
      existsSync(STATIC_DIR),
      `Security scan requires a completed Next.js build: ${STATIC_DIR} is absent. ` +
        "Run `npm run build` before `npm test`.",
    ).toBe(true);
  });

  it("has a built client bundle to inspect", () => {
    // Teeth. Every assertion below passes against an empty directory.
    const files = everyFile(STATIC_DIR).filter((f) => f.endsWith(".js"));
    expect(files.length).toBeGreaterThan(2);
  });

  it("contains no NQ-FIN key prefix anywhere in client output", () => {
    for (const file of everyFile(STATIC_DIR)) {
      expect(readFileSync(file, "utf8")).not.toContain("nqf_");
    }
  });

  it("does not inline the credential env var into client output", () => {
    for (const file of everyFile(STATIC_DIR)) {
      expect(readFileSync(file, "utf8")).not.toContain("NQFIN_API_KEY");
    }
  });
});

describe("server-only modules", () => {
  it("the config and client both declare server-only", () => {
    for (const name of ["config.ts", "client.ts"]) {
      const source = readFileSync(path.resolve(__dirname, "../src/lib", name), "utf8");
      expect(source.startsWith('import "server-only";')).toBe(true);
    }
  });

  it("next.config declares no env passthrough", () => {
    const config = readFileSync(path.resolve(__dirname, "../next.config.mjs"), "utf8");
    expect(config).not.toMatch(/^\s*env\s*:/m);
  });
});

describe("no write capability exists", () => {
  it("the client issues only GET requests", () => {
    const source = readFileSync(path.resolve(__dirname, "../src/lib/client.ts"), "utf8");
    expect(source).not.toMatch(/method:\s*["'](POST|PUT|PATCH|DELETE)["']/);
  });

  it("no page or component posts anywhere", () => {
    const roots = [path.resolve(__dirname, "../src/app"), path.resolve(__dirname, "../src/components")];
    for (const root of roots) {
      for (const file of everyFile(root).filter((f) => f.endsWith(".tsx"))) {
        const source = readFileSync(file, "utf8");
        expect(source).not.toMatch(/method=["']post["']/i);
        expect(source).not.toContain("fetch(");
      }
    }
  });

  it("the base URL cannot be supplied by a user", () => {
    const source = readFileSync(path.resolve(__dirname, "../src/lib/config.ts"), "utf8");
    expect(source).toContain("process.env.NQFIN_API_BASE_URL");
    expect(source).not.toContain("searchParams");
  });
});
