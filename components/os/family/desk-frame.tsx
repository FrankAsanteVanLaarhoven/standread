"use client"

import type { ReactNode } from "react"
import { Glass, Label } from "../ui"

export function DeskFrame({
  id,
  kicker,
  title,
  note,
  children,
}: {
  id: string
  kicker: string
  title: string
  note: string
  children: ReactNode
}) {
  return (
    <section className="flex flex-col gap-3" aria-labelledby={id}>
      <Glass className="p-4">
        <Label>{kicker}</Label>
        <h1 id={id} className="text-2xl font-semibold tracking-tight">
          {title}
        </h1>
        <p className="mt-1 max-w-2xl text-xs text-muted-foreground">{note}</p>
      </Glass>
      {children}
    </section>
  )
}
