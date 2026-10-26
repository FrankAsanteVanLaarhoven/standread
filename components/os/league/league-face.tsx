"use client"

import { useState } from "react"

export function LeagueFace({
  name,
  photo,
  primary,
  fill = false,
}: {
  name: string
  photo?: string | null
  primary: string
  fill?: boolean
}) {
  const [failed, setFailed] = useState(false)
  const letters = name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase()
  if (!photo || failed) {
    return (
      <span
        className={
          fill
            ? "grid h-full w-full place-items-center rounded-full text-[10px] font-semibold text-background"
            : "grid h-8 w-8 shrink-0 place-items-center rounded-full text-[10px] font-semibold text-background"
        }
        style={{ background: primary }}
      >
        {letters || "?"}
      </span>
    )
  }
  return (
    <img
      src={photo}
      alt=""
      width={32}
      height={32}
      className={fill ? "h-full w-full rounded-full object-cover object-top" : "h-8 w-8 shrink-0 rounded-full object-cover object-top"}
      onError={() => setFailed(true)}
    />
  )
}
