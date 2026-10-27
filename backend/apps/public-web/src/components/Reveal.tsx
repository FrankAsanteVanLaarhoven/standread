"use client";

import { useEffect, useRef, useState } from "react";

/**
 * A section that arrives as you reach it.
 *
 * The motion communicates hierarchy — this is the next beat of the argument —
 * and nothing else, which is the bar every animation in this product has to
 * clear.
 *
 * Two properties keep it honest. It starts **visible** and is only hidden once
 * the observer has attached, so a reader with JavaScript disabled or a crawler
 * reading the markup gets the whole page rather than an empty one. And it checks
 * `prefers-reduced-motion` directly rather than relying on the global CSS
 * override, because that override shortens durations without cancelling an
 * opacity transition that begins at zero — the reduced-motion reader would get
 * the content, but only after a transition they asked not to have.
 */
export function Reveal({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(true);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced || typeof IntersectionObserver === "undefined") return;

    const node = ref.current;
    if (!node) return;

    setShown(false);
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setShown(true);
            observer.disconnect();
          }
        }
      },
      { rootMargin: "0px 0px -12% 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={ref} className={`reveal${shown ? " in" : ""} ${className}`.trim()}>
      {children}
    </div>
  );
}
