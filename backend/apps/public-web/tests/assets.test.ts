import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { ASSET_REGISTRY, REGISTERED_SCENE_IDS, assetById } from "@/lib/assets";
import { registered } from "@/components/scenes";

/**
 * The asset licensing register.
 *
 * This is a rights guard, not bookkeeping. NQ-FIN's entire proposition is that
 * it respects who owns what; an unlicensed club crest or broadcaster screenshot
 * dropped into a marketing page during a rush would undermine that more
 * effectively than any product failure could, and "nobody remembers where this
 * image came from" is the normal way that happens.
 *
 * So every renderable asset must carry a licence record, and the component that
 * renders one must refuse an id the register does not know.
 */

const SCENES = readFileSync(
  path.resolve(__dirname, "..", "src", "components", "scenes.tsx"),
  "utf8",
);

describe("every registered asset carries a complete licence record", () => {
  it.each(ASSET_REGISTRY)("$asset_id states licence, use, territory and subject", (asset) => {
    expect(asset.licence.length).toBeGreaterThan(10);
    expect(asset.permitted_use.length).toBeGreaterThan(5);
    expect(asset.territory.length).toBeGreaterThan(0);
    expect(asset.depicts.length).toBeGreaterThan(20);
  });

  it("everything shipped today is original work of this repository", () => {
    /* The moment this stops being true, the expiry and attribution fields below
       start mattering and this assertion should be replaced rather than
       deleted. */
    expect(ASSET_REGISTRY.every((asset) => asset.source === "internal_original")).toBe(true);
  });

  it("a licensed or commissioned asset would have to declare expiry and attribution", () => {
    /* Guards the shape rather than today's data: an entry that is not internal
       original must answer both questions, because "we think it's fine" is how
       an expired stock licence stays on a landing page for two years. */
    for (const asset of ASSET_REGISTRY) {
      if (asset.source === "internal_original") continue;
      expect(asset.expiry === null || /^\d{4}-\d{2}-\d{2}/.test(asset.expiry)).toBe(true);
      expect(asset.attribution_requirement).not.toBeUndefined();
    }
  });

  it("no asset depicts anything NQ-FIN has no right to depict", () => {
    /* The description is what a reviewer checks the artwork against, so it is
       worth asserting the descriptions themselves stay clean. */
    const forbidden = /\b(crest|badge|logo|photograph|player|stadium name|broadcast)\b/i;
    const offenders = ASSET_REGISTRY.filter((asset) => forbidden.test(asset.depicts))
      // "No club, competition, broadcaster or person" is a denial, not a claim.
      .filter((asset) => !/\bno\b/i.test(asset.depicts));

    expect(offenders.map((a) => a.asset_id)).toEqual([]);
  });

  it("asset ids are unique", () => {
    expect(new Set(REGISTERED_SCENE_IDS).size).toBe(ASSET_REGISTRY.length);
  });
});

describe("lookup", () => {
  it("finds a registered asset by id", () => {
    expect(assetById("hero-tactical-grid")?.source).toBe("internal_original");
  });

  it("returns nothing for an id that was never registered", () => {
    expect(assetById("hero-invented")).toBeUndefined();
  });
});

describe("a scene cannot render without a licence record", () => {
  it.each(REGISTERED_SCENE_IDS)("%s is renderable", (id) => {
    expect(registered(id)).toBe(id);
  });

  it("refuses an unregistered id rather than rendering it", () => {
    /* Throwing is deliberate. Returning a placeholder would let an unlicensed
       asset ship silently, which is the exact failure this register exists to
       prevent. */
    expect(() => registered("hero-someone-dropped-this-in")).toThrow(/not in the asset registry/i);
  });

  it("every id the scenes file claims is one the register knows", () => {
    const claimed = [...SCENES.matchAll(/registered\(\s*["']([^"']+)["']\s*\)/g)].map((m) => m[1]!);

    expect(claimed.length).toBeGreaterThan(0);
    expect(claimed.filter((id) => !REGISTERED_SCENE_IDS.includes(id))).toEqual([]);
  });

  it("no scene sets an asset id without going through the gate", () => {
    /* Catches the bypass: `data-asset-id="something"` written as a literal
       rather than taken from `registered()`, which would skip the licence
       check entirely. */
    const literals = [...SCENES.matchAll(/data-asset-id=["']([^"']+)["']/g)].map((m) => m[1]!);

    expect(literals).toEqual([]);
  });

  it("no scene embeds a remote image", () => {
    /* An external URL is an asset with no licence record and no guarantee it
       still shows what it showed when it was added. */
    expect(SCENES).not.toMatch(/https?:\/\//);
    expect(SCENES).not.toMatch(/<img\b/);
  });
});
