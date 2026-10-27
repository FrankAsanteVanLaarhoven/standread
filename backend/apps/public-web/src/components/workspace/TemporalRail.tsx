"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { TemporalMark } from "@/lib/workspace";

/**
 * Time as a continuous line, not a stack of history cards.
 *
 * A list of "what changed" entries makes each change a separate object and
 * leaves the reader to reconstruct the sequence. A line puts the intervals back:
 * you can see that a correction followed an assertion by four minutes, or that
 * nothing was confirmed for a fortnight, and neither of those is visible in a
 * list.
 *
 * **Scrubbing moves the instant, never the selection.** The rail writes `t` into
 * the query string and touches nothing else, so the active object survives every
 * temporal move by construction rather than by remembering to preserve it. This
 * is the same reason the whole context lives in the URL: back, forward, reload
 * and a shared link are then one mechanism instead of four features.
 */

const MARK_WORD: Record<TemporalMark["kind"], string> = {
  asserted: "Asserted",
  confirmed: "Confirmed",
  corrected: "Corrected",
  superseded: "Superseded",
  expires: "Expires",
  observed: "Observed",
};

export function TemporalRail({
  marks,
  label = "Temporal rail",
}: {
  marks: readonly TemporalMark[];
  label?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const selected = params.get("t");

  if (marks.length === 0) return null;

  const ordered = [...marks].sort((a, b) => a.at.localeCompare(b.at));
  const times = ordered.map((mark) => new Date(mark.at).getTime());
  const earliest = Math.min(...times);
  const latest = Math.max(...times);
  const span = latest - earliest;

  function moveTo(at: string | null) {
    const next = new URLSearchParams(params.toString());
    if (at === null || at === selected) next.delete("t");
    else next.set("t", at);
    // `scroll: false` — scrubbing time should not move the canvas the reader is
    // looking at. The subject has not changed; only the instant has.
    router.push(`${pathname}${next.toString() ? `?${next}` : ""}`, { scroll: false });
  }

  const active = ordered.find((mark) => mark.at === selected);

  return (
    <section className="ws-temporal" aria-label={label}>
      <div className="head">
        <span>Time</span>
        {active ? (
          <span style={{ textTransform: "none", letterSpacing: 0, color: "var(--c-text-dim)" }}>
            reading state at {active.at}
          </span>
        ) : (
          <span style={{ textTransform: "none", letterSpacing: 0, color: "var(--c-text-dim)" }}>
            reading current state
          </span>
        )}
      </div>

      <div className="tl">
        <div className="tl-line" aria-hidden="true" />
        {ordered.map((mark, index) => {
          // Evenly spaced when every mark shares an instant, proportional
          // otherwise. A zero span would otherwise stack them all at 0%.
          const position =
            span === 0
              ? ordered.length === 1
                ? 50
                : (index / (ordered.length - 1)) * 100
              : ((times[index]! - earliest) / span) * 100;
          const isActive = mark.at === selected;
          return (
            <button
              key={`${mark.kind}-${mark.at}`}
              type="button"
              className={`tl-mark ${mark.kind}`}
              style={{ left: `${position}%` }}
              aria-pressed={isActive}
              aria-label={`${MARK_WORD[mark.kind]}: ${mark.label} at ${mark.at}`}
              onClick={() => moveTo(mark.at)}
            />
          );
        })}
      </div>

      <p className="tl-caption">
        <span>{ordered[0]!.at}</span>
        <span style={{ marginLeft: "auto" }}>{ordered[ordered.length - 1]!.at}</span>
      </p>

      {active ? (
        <p className="tl-caption">
          <span className="state neutral">{MARK_WORD[active.kind]}</span>
          <span>{active.label}</span>
          <button
            type="button"
            className="eph"
            style={{ marginLeft: "auto", padding: "2px 10px" }}
            onClick={() => moveTo(null)}
          >
            Return to now
          </button>
        </p>
      ) : (
        <p className="tl-legend">
          {ordered.map((mark) => (
            <span key={`${mark.kind}-${mark.at}-legend`}>
              {MARK_WORD[mark.kind]} · {mark.label}
            </span>
          ))}
        </p>
      )}
    </section>
  );
}
