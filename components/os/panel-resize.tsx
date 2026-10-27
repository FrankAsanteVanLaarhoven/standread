"use client"

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react"
import { PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen, X } from "lucide-react"
import { parseRealityLayout, REALITY_LAYOUT_KEY, type RealityLayout } from "@/lib/reality/layout"
import { useSound } from "./sound-engine"

const controlClass =
  "grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-border text-muted-foreground hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-40"

export function useRealityLayoutState() {
  const [layout, setLayout] = useState<RealityLayout>(() => parseRealityLayout(null))

  useEffect(() => {
    setLayout(parseRealityLayout(window.localStorage.getItem(REALITY_LAYOUT_KEY)))
  }, [])

  const onLayout = useCallback((patch: Partial<RealityLayout>) => {
    setLayout((prev) => {
      const next = parseRealityLayout(JSON.stringify({ ...prev, ...patch }))
      window.localStorage.setItem(REALITY_LAYOUT_KEY, JSON.stringify(next))
      return next
    })
  }, [])

  return { layout, onLayout }
}

export function PanelGrip({
  orientation,
  label,
  valueNow,
  valueMin,
  valueMax,
  className,
  onDelta,
  onStep,
  onLimit,
}: {
  orientation: "vertical" | "horizontal"
  label: string
  valueNow: number
  valueMin: number
  valueMax: number
  className?: string
  onDelta: (delta: number) => void
  onStep: (direction: -1 | 1) => void
  onLimit: (edge: "min" | "max") => void
}) {
  const [dragging, setDragging] = useState(false)
  const last = useRef(0)
  const vertical = orientation === "vertical"

  function down(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return
    last.current = vertical ? event.clientX : event.clientY
    event.currentTarget.setPointerCapture(event.pointerId)
    setDragging(true)
  }

  function move(event: ReactPointerEvent<HTMLDivElement>) {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
    const now = vertical ? event.clientX : event.clientY
    const delta = now - last.current
    last.current = now
    if (delta !== 0) onDelta(delta)
  }

  function up(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    setDragging(false)
  }

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation={orientation}
      aria-valuemin={valueMin}
      aria-valuemax={valueMax}
      aria-valuenow={Math.round(valueNow)}
      aria-label={label}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onKeyDown={(event) => {
        const grow = vertical ? event.key === "ArrowRight" : event.key === "ArrowDown"
        const shrink = vertical ? event.key === "ArrowLeft" : event.key === "ArrowUp"
        if (grow) {
          event.preventDefault()
          onStep(1)
        } else if (shrink) {
          event.preventDefault()
          onStep(-1)
        } else if (event.key === "Home") {
          event.preventDefault()
          onLimit("min")
        } else if (event.key === "End") {
          event.preventDefault()
          onLimit("max")
        }
      }}
      title={label}
      className={`flex touch-none items-center justify-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${vertical ? "w-3 cursor-col-resize" : "h-3 w-full cursor-row-resize"} ${dragging ? "bg-primary/20" : "hover:bg-primary/10"} ${className ?? ""}`}
    >
      <span className={`rounded-full ${dragging ? "bg-primary" : "bg-muted-foreground/80"} ${vertical ? "h-10 w-0.5" : "h-0.5 w-10"}`} />
    </div>
  )
}

export function PanelControls({
  name,
  side,
  collapseDisabled = false,
  hideDisabled = false,
  onCollapse,
  onHide,
}: {
  name: string
  side: "start" | "end"
  collapseDisabled?: boolean
  hideDisabled?: boolean
  onCollapse: () => void
  onHide: () => void
}) {
  const { play } = useSound()
  const CollapseIcon = side === "start" ? PanelLeftClose : PanelRightClose
  return (
    <div className="flex shrink-0 gap-1">
      <button
        type="button"
        className={controlClass}
        style={{ backgroundColor: "var(--background)" }}
        aria-label={`Collapse ${name}`}
        disabled={collapseDisabled}
        onClick={() => {
          play("toggle")
          onCollapse()
        }}
      >
        <CollapseIcon className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        className={controlClass}
        style={{ backgroundColor: "var(--background)" }}
        aria-label={`Hide ${name}`}
        disabled={hideDisabled}
        onClick={() => {
          play("toggle")
          onHide()
        }}
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  )
}

export function PanelRestore({
  name,
  along,
  edge = "start",
  onExpand,
}: {
  name: string
  along: "row" | "column"
  edge?: "start" | "end"
  onExpand: () => void
}) {
  const { play } = useSound()
  const Icon = edge === "start" ? PanelLeftOpen : PanelRightOpen
  return (
    <button
      type="button"
      aria-label={`Expand ${name}`}
      onClick={() => {
        play("toggle")
        onExpand()
      }}
      className={`flex items-center justify-center gap-2 rounded-xl border border-border text-xs font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${along === "row" ? "h-full w-11 flex-col px-1" : "h-11 w-full flex-row px-3"}`}
      style={{ backgroundColor: "var(--background)" }}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" />
      <span className={along === "row" ? "[writing-mode:vertical-rl]" : ""}>{name}</span>
    </button>
  )
}

export function ShowPanel({ name, onShow, children }: { name: string; onShow: () => void; children?: ReactNode }) {
  const { play } = useSound()
  return (
    <button
      type="button"
      aria-label={`Show ${name}`}
      onClick={() => {
        play("toggle")
        onShow()
      }}
      className="rounded-lg border border-border px-2 py-1 text-xs font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      style={{ backgroundColor: "var(--background)" }}
    >
      {children ?? `Show ${name}`}
    </button>
  )
}
