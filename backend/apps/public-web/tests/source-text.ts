import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

/**
 * Reading source the way a guard needs to read it.
 *
 * Three static guards — no-fabrication, fragmentation, contract — all strip
 * comments before scanning, and all three had the same defect independently.
 * One implementation, tested, so the bug cannot be fixed in one place and
 * survive in the other two.
 *
 * **The defect, because it is not obvious.** Stripping block comments before
 * line comments looks harmless until a line comment contains `/*`. This one did:
 *
 *     // The portal calls these and never `/v1/intelligence/*`.
 *
 * The `/*` inside that sentence opened a block-comment match that ran to the
 * next `*​/` far below, deleting every route literal in between. The guard
 * checking the route boundary was silently disabled by the comment explaining
 * the route boundary — and it still passed, because everything it was meant to
 * catch had been erased before it looked.
 *
 * So: line comments first, then JSX comment expressions, then block comments.
 */

export const SRC = path.resolve(__dirname, "..", "src");

/** Executable text: comments gone, everything a component actually runs kept. */
export function executable(source: string): string {
  const withoutLineComments = source.split("\n").map(dropLineComment).join("\n");
  return withoutLineComments
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "");
}

/**
 * Drop a `//` comment, keeping the code before it.
 *
 * Scanned rather than matched with a regex, because two things on a line look
 * like a comment and are not: the `//` in `https://…`, and a `//` inside a
 * string literal. Truncating either would delete rendered copy or a route the
 * guards above exist to find — the same class of silent erasure this module was
 * written to stop.
 */
function dropLineComment(line: string): string {
  let quote: string | null = null;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]!;
    if (quote) {
      if (ch === "\\") i += 1;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      continue;
    }
    if (ch === "/" && line[i + 1] === "/" && line[i - 1] !== ":") {
      return line.slice(0, i);
    }
  }
  return line;
}

/**
 * Rendered copy: executable text with JSX whitespace normalised.
 *
 * A phrase split across two lines by a formatter is still one phrase to a
 * reader, and a guard matching on the raw text would miss it. This is how a
 * line-wrapped club name got past an earlier version.
 */
export function renderedCopy(source: string): string {
  return executable(source).replace(/\s+/g, " ");
}

/** Every TypeScript module under `src`, so no guard scans a subset by accident. */
export function frontendSources(): string[] {
  const found: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir)) {
      const full = path.join(dir, entry);
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.tsx?$/.test(full)) found.push(full);
    }
  };
  walk(SRC);
  return found.sort();
}

export function read(file: string): string {
  return readFileSync(file, "utf8");
}
