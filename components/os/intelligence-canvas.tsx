"use client"

import { cn } from "@/lib/utils"
import { motion, useDragControls } from "framer-motion"
import { GripVertical, Move } from "lucide-react"
import { useRef, useState, type ReactNode } from "react"
import { useWorkspace } from "@/lib/client/api"
import type { Widget, WidgetType } from "@/lib/contracts"
import { useSound } from "./sound-engine"
import { DataStateBadge, Glass, Label, Mono } from "./ui"

/**
 * Content renderers keyed by widget type. In production each of these becomes a
 * data-bound panel fed by the widget's `objectContext` + `filters`; today they
 * render clearly-labelled synthetic previews so the layout engine is real even
 * before the panels are wired.
 */
const RENDERERS: Partial<Record<WidgetType, ReactNode>> = {
  LIVE_EVENT_FEED: (
    <div className="flex flex-col gap-1.5 text-[11px]">
      {[
        ["67:14", "Goal — under review"],
        ["64:02", "Shot on target"],
        ["61:37", "Yellow card"],
        ["58:20", "Substitution"],
      ].map(([t, e]) => (
        <div key={t} className="flex gap-2">
          <Mono className="text-primary">{t}</Mono>
          <span className="text-muted-foreground">{e}</span>
        </div>
      ))}
    </div>
  ),
  TRANSFER_GRAPH: (
    <div className="text-[11px] text-muted-foreground">
      <div className="mb-1 font-medium text-foreground">3 corroborated lineages</div>
      <div className="flex flex-col gap-1">
        <div>· Agent activity spike</div>
        <div>· Medical booked (2 sources)</div>
        <div>· Fee gap unresolved</div>
      </div>
    </div>
  ),
  SOURCE_LINEAGES: (
    <div className="flex flex-col gap-1 text-[11px] text-muted-foreground">
      <div>· Licensed registry · 2 lineages</div>
      <div>· Source submissions · 2 lineages</div>
      <div>· Public social · 1 lineage</div>
    </div>
  ),
  CONTRADICTIONS: (
    <div className="flex flex-col gap-1 text-[11px] text-muted-foreground">
      <div>· Fee: €70m vs €58m (2 sources conflict)</div>
      <div>· Timeline: 72h vs "no agreement"</div>
    </div>
  ),
  TACTICAL_HYPOTHESES: (
    <div className="flex flex-col gap-1 text-[11px] text-muted-foreground">
      <div>· Overload left half-space</div>
      <div>· Press trigger on CB carry</div>
      <div>· Counter risk on turnovers</div>
    </div>
  ),
  RIGHTS: (
    <div className="flex flex-col gap-1 text-[11px] text-muted-foreground">
      <div>· Territory: EU + UK</div>
      <div>· Clip window: 90s post-event</div>
      <div>· Embargo: none</div>
    </div>
  ),
}

export function IntelligenceCanvas({ fixtureId }: { fixtureId: string | null }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const { data, isLoading } = useWorkspace(fixtureId)
  const [z, setZ] = useState<Record<string, number>>({})
  const [top, setTop] = useState(10)

  const widgets = data?.data?.widgets ?? []

  return (
    <div className="relative">
      <div className="mb-2 flex items-center gap-2">
        <Move className="h-4 w-4 text-primary" />
        <span className="text-sm font-semibold tracking-tight">Intelligence Canvas</span>
        {data && <DataStateBadge state={data.meta.dataState} />}
        <Label className="ml-auto">Figma meets Bloomberg · drag anything</Label>
      </div>
      <div
        ref={containerRef}
        className="relative h-[480px] w-full overflow-hidden rounded-xl border border-dashed border-border"
        style={{
          backgroundImage: "radial-gradient(oklch(0.98 0.01 250 / 0.06) 1px, transparent 1px)",
          backgroundSize: "22px 22px",
        }}
      >
        {isLoading && (
          <div className="absolute inset-0 grid place-items-center text-xs text-muted-foreground">
            Loading workspace layout…
          </div>
        )}
        {!isLoading && !fixtureId && (
          <div className="absolute inset-0 grid place-items-center px-6 text-center text-xs text-muted-foreground">
            Open a fixture from God View to bind this canvas to a live master context.
          </div>
        )}
        {widgets.map((w) => (
          <CanvasWidget
            key={w.widgetId}
            widget={w}
            constraintsRef={containerRef}
            z={z[w.widgetId] ?? 1}
            onFocus={() => {
              const next = top + 1
              setTop(next)
              setZ((s) => ({ ...s, [w.widgetId]: next }))
            }}
          />
        ))}
      </div>
    </div>
  )
}

function CanvasWidget({
  widget,
  constraintsRef,
  z,
  onFocus,
}: {
  widget: Widget
  constraintsRef: React.RefObject<HTMLDivElement | null>
  z: number
  onFocus: () => void
}) {
  const { play } = useSound()
  const controls = useDragControls()
  const [dragging, setDragging] = useState(false)

  return (
    <motion.div
      drag
      dragControls={controls}
      dragListener={false}
      dragConstraints={constraintsRef}
      dragMomentum={false}
      dragElastic={0.06}
      initial={{ x: widget.position.x, y: widget.position.y, opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      onDragStart={() => {
        setDragging(true)
        onFocus()
        play("soft")
      }}
      onDragEnd={() => {
        setDragging(false)
        play("click")
      }}
      onPointerDown={onFocus}
      style={{ zIndex: z, width: widget.size.w, position: "absolute" }}
      className={cn("glass-strong rounded-xl", dragging && "neon-halo")}
    >
      <div
        onPointerDown={(e) => {
          controls.start(e)
          play("hover")
        }}
        className="flex cursor-grab items-center gap-1.5 rounded-t-xl border-b border-border px-3 py-2 active:cursor-grabbing"
      >
        <GripVertical className="h-3.5 w-3.5 text-muted-foreground" />
        <span className="text-xs font-semibold tracking-tight">{widget.title}</span>
        <DataStateBadge state={widget.dataState} className="ml-auto" />
      </div>
      <div className="p-3">
        {RENDERERS[widget.widgetType] ?? (
          <div className="text-[11px] text-muted-foreground">Panel for {widget.widgetType} — not yet wired.</div>
        )}
      </div>
    </motion.div>
  )
}
