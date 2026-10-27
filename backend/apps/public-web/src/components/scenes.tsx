import { assetById } from "@/lib/assets";

/**
 * Original tactical and atmosphere artwork, drawn rather than photographed.
 *
 * Three compositions, each registered in `assets.ts`. They are SVG and CSS
 * because that is licence-clean by construction — there is no rights question
 * about geometry this repository draws — and because it stays sharp at any
 * size, weighs nothing, and can be reused in the command centre later.
 *
 * **Nothing here depicts anything real.** No club, competition, broadcaster,
 * venue or person. Player positions are arbitrary coordinates chosen to look
 * like football, and the scores in the command-centre frames are deliberately
 * absent rather than invented — a fabricated scoreline inside the product's own
 * marketing would be the exact failure the platform exists to prevent.
 *
 * Every animation sits behind `prefers-reduced-motion`, handled globally in
 * `tokens.css`.
 */

/** Tile positions for the operations wall. Arbitrary layout geometry. */
const TILES: readonly (readonly [number, number])[] = [
  [14, 18], [58, 18], [102, 18], [146, 18],
  [14, 52], [58, 52], [102, 52], [146, 52],
  [14, 86], [58, 86], [102, 86], [146, 86],
];

/** Vectors on the tactical grid, as explicit coordinate pairs. */
const VECTORS: readonly (readonly [number, number, number, number])[] = [
  [64, 34, 96, 26],
  [88, 46, 126, 40],
  [112, 60, 150, 60],
  [64, 86, 98, 94],
];

/**
 * The licensing gate every scene passes through.
 *
 * Exported for one reason: it is a safety mechanism, and a safety mechanism no
 * test can invoke is one nobody can trust. Rendering the components proves the
 * accepting path; only a direct call can prove the refusing one, and the
 * refusing path is the one that matters.
 */
export function registered(id: string): string {
  const asset = assetById(id);
  if (!asset) {
    // Loud rather than silent. An unregistered asset is one nobody can account
    // for later, which is the whole failure the registry prevents.
    throw new Error(`scene "${id}" is not in the asset registry, so it has no licence record`);
  }
  return asset.asset_id;
}

/** Pitch markings. Shared by every scene so the geometry stays consistent. */
function PitchLines({ opacity = 0.32 }: { opacity?: number }) {
  return (
    <g stroke="var(--c-accent)" strokeWidth="0.6" fill="none" opacity={opacity}>
      <rect x="4" y="4" width="192" height="112" rx="1" />
      <line x1="100" y1="4" x2="100" y2="116" />
      <circle cx="100" cy="60" r="18" />
      <rect x="4" y="30" width="30" height="60" />
      <rect x="4" y="46" width="12" height="28" />
      <rect x="166" y="30" width="30" height="60" />
      <rect x="184" y="46" width="12" height="28" />
    </g>
  );
}

/**
 * A wall of framed tiles over pitch geometry — the eighteen-screen centre as an
 * idea, without pretending any of it is live.
 */
export function HeroCommandCentre({ className = "" }: { className?: string }) {
  const id = registered("hero-command-centre");
  return (
    <svg
      className={`scene ${className}`}
      data-asset-id={id}
      viewBox="0 0 200 120"
      role="img"
      aria-label="Abstract representation of a multi-screen football operations wall"
      preserveAspectRatio="xMidYMid slice"
    >
      <defs>
        <linearGradient id="cc-glow" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="var(--c-accent)" stopOpacity="0.22" />
          <stop offset="100%" stopColor="transparent" />
        </linearGradient>
      </defs>
      <rect width="200" height="120" fill="url(#cc-glow)" />
      <PitchLines opacity={0.14} />
      {TILES.map(([x, y], index) => (
        <g key={`${x}-${y}`} className="cc-tile" style={{ animationDelay: `${index * 260}ms` }}>
          <rect
            x={x} y={y} width="38" height="26" rx="1.5"
            fill="var(--c-surface)" stroke="var(--c-line-strong)" strokeWidth="0.5"
            opacity={index === 5 ? 1 : 0.55}
          />
          {index === 5 ? (
            <rect x={x} y={y} width="38" height="26" rx="1.5" fill="none"
              stroke="var(--c-accent)" strokeWidth="0.8" />
          ) : null}
          <rect x={x + 3} y={y + 19} width={14 + (index % 4) * 4} height="1.4" rx="0.7"
            fill="var(--c-text-faint)" opacity="0.7" />
          <rect x={x + 3} y={y + 22} width={8 + (index % 3) * 3} height="1.2" rx="0.6"
            fill="var(--c-accent)" opacity="0.55" />
        </g>
      ))}
    </svg>
  );
}

/** Half a pitch with tracking points, vectors and a pressing zone. */
export function HeroTacticalGrid({ className = "" }: { className?: string }) {
  const id = registered("hero-tactical-grid");
  const players: readonly (readonly [number, number])[] = [
    [40, 60], [64, 34], [64, 86], [88, 46], [88, 74], [112, 60],
    [136, 38], [136, 82], [158, 60], [70, 60], [104, 22],
  ];
  return (
    <svg
      className={`scene ${className}`}
      data-asset-id={id}
      viewBox="0 0 200 120"
      role="img"
      aria-label="Abstract tactical diagram: tracking points, movement vectors and a pressing zone"
      preserveAspectRatio="xMidYMid slice"
    >
      <defs>
        <marker id="tg-arrow" markerWidth="5" markerHeight="5" refX="4" refY="2.5" orient="auto">
          <path d="M0,0 L5,2.5 L0,5 z" fill="var(--c-accent)" />
        </marker>
      </defs>
      <PitchLines />
      {/* A pressing zone. Arbitrary geometry — not a real team's shape. */}
      <path
        d="M62,28 L114,20 L128,60 L110,96 L60,90 Z"
        fill="var(--c-accent)" opacity="0.08"
        stroke="var(--c-accent)" strokeDasharray="2 2" strokeWidth="0.5"
      />
      {VECTORS.map(([x1, y1, x2, y2]) => (
        <line
          key={`${x1}-${y1}-${x2}-${y2}`}
          x1={x1} y1={y1} x2={x2} y2={y2}
          stroke="var(--c-accent)" strokeWidth="0.7" markerEnd="url(#tg-arrow)" opacity="0.8"
        />
      ))}
      {players.map(([cx, cy], index) => (
        <g key={`${cx}-${cy}`} className="tg-node" style={{ animationDelay: `${index * 180}ms` }}>
          <circle cx={cx} cy={cy} r="3.4" fill="var(--c-ink)" stroke="var(--c-accent)" strokeWidth="0.8" />
          <circle cx={cx} cy={cy} r="1.2" fill="var(--c-accent)" />
        </g>
      ))}
    </svg>
  );
}

/** Floodlights, a horizon and abstract crowd noise. No identifiable ground. */
export function HeroStadiumAtmosphere({ className = "" }: { className?: string }) {
  const id = registered("hero-stadium-atmosphere");
  return (
    <svg
      className={`scene ${className}`}
      data-asset-id={id}
      viewBox="0 0 200 120"
      role="img"
      aria-label="Abstract stadium atmosphere: floodlight gradients over an indistinct crowd"
      preserveAspectRatio="xMidYMid slice"
    >
      <defs>
        <radialGradient id="sa-light-a" cx="0.2" cy="0.05" r="0.6">
          <stop offset="0%" stopColor="var(--c-accent)" stopOpacity="0.34" />
          <stop offset="100%" stopColor="transparent" />
        </radialGradient>
        <radialGradient id="sa-light-b" cx="0.84" cy="0.02" r="0.55">
          <stop offset="0%" stopColor="#7fb2ff" stopOpacity="0.22" />
          <stop offset="100%" stopColor="transparent" />
        </radialGradient>
      </defs>
      <rect width="200" height="120" fill="var(--c-void)" />
      <rect width="200" height="120" fill="url(#sa-light-a)" />
      <rect width="200" height="120" fill="url(#sa-light-b)" />
      {/* Crowd, as noise rather than as people. */}
      <g fill="var(--c-text-faint)" opacity="0.18">
        {Array.from({ length: 220 }, (_, i) => {
          const x = (i * 37) % 200;
          const y = 12 + ((i * 53) % 46);
          return <circle key={i} cx={x} cy={y} r={0.5 + ((i % 3) * 0.25)} />;
        })}
      </g>
      <rect y="62" width="200" height="1" fill="var(--c-line-strong)" opacity="0.7" />
      <g transform="translate(0,64)">
        <PitchLines opacity={0.22} />
      </g>
    </svg>
  );
}

export const SCENES = {
  "hero-command-centre": HeroCommandCentre,
  "hero-tactical-grid": HeroTacticalGrid,
  "hero-stadium-atmosphere": HeroStadiumAtmosphere,
} as const;
