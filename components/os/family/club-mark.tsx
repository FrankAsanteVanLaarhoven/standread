"use client"

import { useEffect, useState } from "react"

/** A club emblem from the public list. A missing emblem keeps the short code. */
export function ClubMark({
  name,
  badge,
  letters,
  size = 28,
  plate = false,
}: {
  name: string
  badge: string | null
  letters: string
  size?: number
  /** White disc so a dark crest stays visible on a dark node. */
  plate?: boolean
}) {
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    setFailed(false)
  }, [badge])
  const src = badge && badge.startsWith("https://") && !failed ? badge : null
  const compact = size <= 18
  if (!src) {
    return (
      <span
        className="grid shrink-0 place-items-center rounded-full border border-border bg-background font-mono text-[10px] font-semibold"
        style={{ width: size, height: size }}
      >
        <span className="sr-only">{name}. The list did not publish an emblem.</span>
        <span aria-hidden="true" style={compact ? { fontSize: 8, lineHeight: 1 } : undefined}>
          {letters.slice(0, compact ? 2 : 3)}
        </span>
      </span>
    )
  }
  return (
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      className={plate ? "shrink-0 rounded-full bg-white object-contain p-0.5" : "shrink-0 object-contain"}
      style={{ width: size, height: size }}
      onError={() => setFailed(true)}
    />
  )
}
