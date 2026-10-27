"use client"

import { motion } from "framer-motion"

interface TrailerCursorProps {
  /** Target position as a percentage of the containing frame, e.g. "62%". */
  x: string
  y: string
  /** Bumps to re-trigger the click ripple even if x/y are unchanged between scenes. */
  clickKey: string
}

/**
 * A fake pointer that glides to a hotspot and "clicks" it — the visual
 * narrator for the auto-playing trailer. Purely decorative chrome, driven by
 * TrailerDemo's scene script.
 */
export function TrailerCursor({ x, y, clickKey }: TrailerCursorProps) {
  return (
    <motion.div
      className="pointer-events-none absolute z-30"
      style={{ left: x, top: y }}
      animate={{ left: x, top: y }}
      transition={{ duration: 1.1, ease: [0.22, 1, 0.36, 1] }}
    >
      <div className="relative -translate-x-1/2 -translate-y-1/2">
        {/* click ripple, replayed whenever clickKey changes */}
        <motion.span
          key={clickKey}
          initial={{ scale: 0.4, opacity: 0.9 }}
          animate={{ scale: 2.6, opacity: 0 }}
          transition={{ duration: 0.9, delay: 1.05, ease: "easeOut" }}
          className="absolute left-1/2 top-1/2 h-6 w-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-primary"
        />
        <motion.span
          key={`${clickKey}-dot`}
          initial={{ scale: 1 }}
          animate={{ scale: [1, 0.6, 1] }}
          transition={{ duration: 0.3, delay: 1.05 }}
          className="relative block h-3.5 w-3.5 rounded-full bg-primary neon-tube"
        />
      </div>
    </motion.div>
  )
}
