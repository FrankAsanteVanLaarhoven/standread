import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { MOTION_NAMES, MOTION_REGISTRY } from "@/lib/motion";

/**
 * Architectural checks against the fragmented model returning.
 *
 * These are static and deliberately blunt. A design correction that lives only
 * in a document is a correction that gets undone by the third person to add a
 * feature under time pressure — the shape has to be prevented, not discouraged.
 *
 * Each test names the failure it prevents, because a guard whose purpose has
 * been forgotten is a guard that eventually gets deleted for being in the way.
 */

const SRC = path.resolve(__dirname, "..", "src");
const CSS = readFileSync(path.join(SRC, "app", "globals.css"), "utf8");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = path.join(dir, entry);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const SOURCES = walk(SRC).filter((file) => /\.tsx?$/.test(file));
const APP_SOURCES = SOURCES.filter(
  (file) => file.includes(`${path.sep}portal${path.sep}`) || file.includes(`${path.sep}workspace${path.sep}`),
);

function read(file: string): string {
  return readFileSync(file, "utf8");
}

/** Strip block comments so a rule's own explanation cannot satisfy the rule. */
function code(file: string): string {
  return read(file)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
}

describe("no horizontal content rails", () => {
  it("the stylesheet defines no horizontally-scrolling content region", () => {
    /* A horizontal rail is the load-bearing element of a discovery feed: it
       exists to show you a queue of things you did not ask for. Nothing in an
       intelligence workspace needs one, and its absence is what stops the
       card-grid model growing back. */
    const offenders = CSS.split("\n").filter(
      (line) =>
        /overflow-x\s*:\s*(auto|scroll)/.test(line) ||
        /scroll-snap-type/.test(line) ||
        /grid-auto-flow\s*:\s*column/.test(line),
    );
    expect(offenders).toEqual([]);
  });
});

describe("no duplicate card anatomy", () => {
  it("the workspace has exactly one object-surface class", () => {
    /* Five card components each inventing their own arrangement of identity,
       state and metadata is what made the old portal unreadable: nothing
       transferred between them, and every new object type needed a sixth. */
    const anatomyClasses = [...CSS.matchAll(/^\.([a-z-]*card[a-z-]*)\s*[,{]/gm)].map((m) => m[1]);
    // `.card` remains for the marketing surface, where a genuinely
    // self-contained item is a card. It must not appear in the workspace.
    expect(anatomyClasses.sort()).toEqual(["card"]);
  });

  it("no workspace source renders a marketing card class", () => {
    const offenders = APP_SOURCES.filter((file) => /className="[^"]*\bcard\b/.test(code(file)));
    expect(offenders.map((f) => path.basename(f))).toEqual([]);
  });
});

describe("no feed, thumbnail or infinite scroll", () => {
  it("no component is named for a media-discovery pattern", () => {
    const banned = /\b(Thumbnail|VideoCard|Carousel|InfiniteScroll|FeedItem|Recommendation)\b/;
    const offenders = SOURCES.filter((file) => banned.test(code(file)));
    expect(offenders.map((f) => path.basename(f))).toEqual([]);
  });

  it("nothing renders a playable-looking thumbnail before playback exists", () => {
    /* A tile that looks playable and is not is a promise the product cannot
       keep, and there is no playback anywhere in NQ-FIN yet. */
    const offenders = SOURCES.filter((file) => /<video|poster=|play-button|aspect-ratio:\s*16/.test(code(file)));
    expect(offenders.map((f) => path.basename(f))).toEqual([]);
  });
});

describe("one navigation system", () => {
  it("only the dock defines workspace navigation", () => {
    /* Route-specific navigation is how an application acquires six vocabularies
       for one idea: a member learns where "providers" lives on one screen and
       finds it somewhere else on the next. */
    const navs = APP_SOURCES.filter((file) => /<nav\b/.test(code(file)));
    expect(navs.map((f) => path.basename(f))).toEqual(["Dock.tsx"]);
  });
});

describe("no local rights calculation", () => {
  it("no client source decides a permission for itself", () => {
    /* The failure mode this prevents is the worst one available to this
       product: showing somebody video NQ-FIN was not licensed to show them.
       A second rights implementation in TypeScript, revised on a different
       schedule from the first, is how that happens. */
    const rightsWords = /\b(canWatch|isEntitled|hasRight|allowPlayback|computePermission)\b/;
    const offenders = SOURCES.filter((file) => rightsWords.test(code(file)));
    expect(offenders.map((f) => path.basename(f))).toEqual([]);
  });

  it("the permission matrix reads permissions and never derives them", () => {
    const source = code(path.join(SRC, "components", "workspace", "PermissionMatrix.tsx"));
    // It may read the server's map and the server's reason codes.
    expect(source).toContain("decision.permissions[action]");
    // It must never combine them into a permission of its own.
    expect(source).not.toMatch(/permissions\[[^\]]+\]\s*(&&|\|\|)/);
  });
});

describe("every animation has a documented purpose", () => {
  it("no keyframes rule exists that the motion registry does not explain", () => {
    const declared = [...CSS.matchAll(/@keyframes\s+([a-zA-Z0-9_-]+)/g)].map((m) => m[1]!);
    const undocumented = declared.filter((name) => !MOTION_NAMES.has(name));
    expect(undocumented).toEqual([]);
  });

  it("the registry does not describe animations that no longer exist", () => {
    const declared = new Set([...CSS.matchAll(/@keyframes\s+([a-zA-Z0-9_-]+)/g)].map((m) => m[1]!));
    const stale = MOTION_REGISTRY.filter((entry) => !declared.has(entry.name));
    expect(stale.map((entry) => entry.name)).toEqual([]);
  });

  it("every registry entry states a real justification", () => {
    for (const entry of MOTION_REGISTRY) {
      expect(entry.justification.length).toBeGreaterThan(40);
    }
  });
});

describe("motion stays inside its budget", () => {
  it("the three transition tiers match the stated performance targets", () => {
    const tokens = readFileSync(path.join(SRC, "app", "tokens.css"), "utf8");
    const value = (name: string): number => {
      const match = tokens.match(new RegExp(`--${name}:\\s*(\\d+)ms`));
      return match ? Number(match[1]) : Number.NaN;
    };
    // Interaction feedback under 100ms; standard 150–240ms; context 240–420ms.
    expect(value("motion-feedback")).toBeLessThan(100);
    expect(value("motion-standard")).toBeGreaterThanOrEqual(150);
    expect(value("motion-standard")).toBeLessThanOrEqual(240);
    expect(value("motion-context")).toBeGreaterThanOrEqual(240);
    expect(value("motion-context")).toBeLessThanOrEqual(420);
  });

  it("reduced motion is honoured globally and cancels every duration", () => {
    /* Preserves all information: the override shortens durations to nothing
       rather than suppressing any element, so a reader who asked for less
       motion loses no content. */
    const tokens = readFileSync(path.join(SRC, "app", "tokens.css"), "utf8");
    expect(tokens).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)/);
    expect(tokens).toMatch(/animation-duration:\s*\.001ms\s*!important/);
    expect(tokens).toMatch(/transition-duration:\s*\.001ms\s*!important/);
  });

  it("the scroll reveal starts visible so no-JS readers lose nothing", () => {
    /* A reveal that starts hidden and waits for an observer renders an empty
       page for a crawler, a reader with JavaScript disabled, and anyone whose
       observer never fires. */
    const reveal = code(path.join(SRC, "components", "Reveal.tsx"));
    expect(reveal).toMatch(/useState\(true\)/);
    expect(reveal).toMatch(/prefers-reduced-motion/);
  });
});

describe("touch targets support tablet analysis", () => {
  it("coarse pointers get enlarged targets for every interactive workspace element", () => {
    const coarse = CSS.slice(CSS.indexOf("@media (pointer: coarse)"));
    for (const selector of [".ws-dock", ".pm-row", ".tl-mark", ".eph button"]) {
      expect(coarse).toContain(selector);
    }
  });
});
