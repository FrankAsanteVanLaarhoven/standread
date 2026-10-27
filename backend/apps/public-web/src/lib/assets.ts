/**
 * Every visual asset, and what NQ-FIN is permitted to do with it.
 *
 * A registry rather than a convention, because the failure it prevents is
 * specific: a club crest, a broadcaster screenshot or a recognisable player
 * dropped into a marketing page during a rush, and nobody able to say later
 * where it came from. Rights are the product's central constraint; its own
 * imagery cannot be the place that constraint is relaxed.
 *
 * Everything here today is `internal_original` — geometry this repository
 * draws, in SVG and CSS. Not a stand-in for photography: it is licence-clean,
 * weightless, responsive at any size, and reusable across the landing page, the
 * sign-in scene, the command-centre preview and future tactical products.
 *
 * When photographic assets are supplied they enter as new entries and replace
 * a named slot. They must never be scattered through stylesheets, because an
 * asset referenced from CSS is one no test can find.
 */

export type AssetSource = "internal_original" | "licensed_stock" | "commissioned";

export interface AssetRecord {
  readonly asset_id: string;
  readonly source: AssetSource;
  readonly licence: string;
  readonly permitted_use: string;
  readonly territory: string;
  readonly expiry: string | null;
  readonly attribution_requirement: string | null;
  /** What it depicts, so a reviewer can check the claim against the artwork. */
  readonly depicts: string;
}

export const ASSET_REGISTRY: readonly AssetRecord[] = [
  {
    asset_id: "hero-command-centre",
    source: "internal_original",
    licence: "NQ-FIN internal original — drawn in SVG by this repository",
    permitted_use: "any NQ-FIN surface, marketing or product",
    territory: "worldwide",
    expiry: null,
    attribution_requirement: null,
    depicts:
      "abstract multi-screen operations wall: framed tiles, pitch geometry, " +
      "provenance fragments. No club, competition, broadcaster or person.",
  },
  {
    asset_id: "hero-tactical-grid",
    source: "internal_original",
    licence: "NQ-FIN internal original — drawn in SVG by this repository",
    permitted_use: "any NQ-FIN surface, marketing or product",
    territory: "worldwide",
    expiry: null,
    attribution_requirement: null,
    depicts:
      "half-pitch with tracking points, movement vectors and a pressing zone. " +
      "Positions are arbitrary geometry, not derived from any real match.",
  },
  {
    asset_id: "hero-stadium-atmosphere",
    source: "internal_original",
    licence: "NQ-FIN internal original — drawn in SVG and CSS by this repository",
    permitted_use: "any NQ-FIN surface, marketing or product",
    territory: "worldwide",
    expiry: null,
    attribution_requirement: null,
    depicts:
      "floodlight gradients over abstract crowd noise and a horizon line. " +
      "No stand, ground or venue is identifiable.",
  },
] as const;

export function assetById(id: string): AssetRecord | undefined {
  return ASSET_REGISTRY.find((asset) => asset.asset_id === id);
}

/** Ids a component may render. A scene absent from here has no licence record. */
export const REGISTERED_SCENE_IDS = ASSET_REGISTRY.map((a) => a.asset_id);
