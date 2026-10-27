"use client"

import { useMemo } from "react"

// Deterministic pseudo-random so SSR and client match.
function rng(seed: number) {
  let s = seed
  return () => {
    s = (s * 9301 + 49297) % 233280
    return s / 233280
  }
}

export function Backdrop() {
  const stars = useMemo(() => {
    const r = rng(7)
    return Array.from({ length: 90 }).map(() => ({
      x: r() * 100,
      y: r() * 100,
      s: 0.5 + r() * 1.6,
      o: 0.15 + r() * 0.5,
      d: 2 + r() * 6,
    }))
  }, [])

  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden grain">
      {/* Deep galaxy gradient */}
      <div
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(1200px 800px at 80% -10%, oklch(0.28 0.06 160 / 0.35), transparent 60%)," +
            "radial-gradient(1000px 900px at 0% 110%, oklch(0.24 0.05 260 / 0.4), transparent 55%)," +
            "radial-gradient(700px 600px at 50% 50%, oklch(0.2 0.03 200 / 0.25), transparent 70%)",
        }}
      />
      {/* Star field */}
      {stars.map((st, i) => (
        <span
          key={i}
          className="absolute rounded-full bg-foreground"
          style={{
            left: `${st.x}%`,
            top: `${st.y}%`,
            width: st.s,
            height: st.s,
            opacity: st.o,
            animation: `drift ${st.d}s ease-in-out ${i * 0.11}s infinite`,
          }}
        />
      ))}

      {/* Neon light tubes — the signature decor, gliding across the scene */}
      <div
        className="absolute left-[-10%] top-[18%] h-[2px] w-[45%] rotate-[-14deg] rounded-full neon-tube"
        style={{ background: "var(--neon)", animation: "drift 9s ease-in-out infinite, tube-flicker 7s infinite" }}
      />
      <div
        className="absolute right-[-6%] top-[62%] h-[2px] w-[38%] rotate-[10deg] rounded-full neon-tube"
        style={{ background: "var(--neon)", animation: "drift 11s ease-in-out 1.5s infinite, tube-flicker 9s infinite" }}
      />
      <div
        className="absolute left-[30%] bottom-[-4%] h-[2px] w-[30%] rotate-[3deg] rounded-full"
        style={{
          background: "oklch(0.98 0.02 250)",
          boxShadow: "0 0 6px oklch(1 0 0 / 0.8), 0 0 18px oklch(0.9 0.05 250 / 0.5)",
          animation: "drift 13s ease-in-out 0.6s infinite",
        }}
      />
      {/* Vignette */}
      <div
        className="absolute inset-0"
        style={{ background: "radial-gradient(120% 100% at 50% 0%, transparent 55%, oklch(0.08 0.01 265 / 0.75) 100%)" }}
      />
    </div>
  )
}
