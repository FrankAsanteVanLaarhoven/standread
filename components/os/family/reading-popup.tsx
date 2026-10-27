"use client"

import { useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"

type Box = { top: number; left: number; width: number }

/** An opaque reading card. It sits above the neon tubes so the type stays readable. */
export function ReadingPopup({
  open,
  anchor,
  label,
  pinned,
  panelRef,
  onClose,
  onEnter,
  onLeave,
  children,
}: {
  open: boolean
  anchor: HTMLElement | null
  label: string
  pinned: boolean
  panelRef: (node: HTMLElement | null) => void
  onClose: () => void
  onEnter: () => void
  onLeave: () => void
  children: ReactNode
}) {
  const card = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const [box, setBox] = useState<Box | null>(null)

  useLayoutEffect(() => {
    if (!open || !anchor) return
    const node = anchor
    function place() {
      const rect = node.getBoundingClientRect()
      const width = Math.min(window.innerWidth - 16, Math.max(rect.width, 300))
      const left = Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - width - 8))
      const height = card.current?.offsetHeight ?? 280
      const below = rect.bottom + 8
      const above = rect.top - height - 8
      const top = below + height > window.innerHeight - 8 && above > 8 ? above : Math.max(8, Math.min(below, window.innerHeight - height - 8))
      setBox({ top, left, width })
    }
    place()
    window.addEventListener("resize", place)
    window.addEventListener("scroll", place, true)
    return () => {
      window.removeEventListener("resize", place)
      window.removeEventListener("scroll", place, true)
    }
  }, [open, anchor, label])

  useLayoutEffect(() => {
    if (open && pinned) closeRef.current?.focus()
  }, [open, pinned, label])

  if (!open || !anchor || typeof document === "undefined") return null

  return createPortal(
    <div
      ref={(node) => {
        card.current = node
        panelRef(node)
      }}
      role={pinned ? "dialog" : "region"}
      aria-label={label}
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      className="fixed z-40 overflow-y-auto overscroll-contain rounded-2xl border border-border p-4 text-left shadow-xl"
      style={
        box
          ? { top: box.top, left: box.left, width: box.width, maxHeight: "min(70vh, 520px)", backgroundColor: "var(--background)" }
          : { top: 8, left: 8, width: Math.min(440, window.innerWidth - 16), maxHeight: "min(70vh, 520px)", visibility: "hidden", backgroundColor: "var(--background)" }
      }
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-semibold">{label}</p>
        <button
          ref={closeRef}
          type="button"
          className="shrink-0 rounded-lg px-2 py-1 text-xs text-muted-foreground hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          onClick={onClose}
        >
          Close
        </button>
      </div>
      <div className="mt-3">{children}</div>
    </div>,
    document.body,
  )
}
