"use client"

import { cn } from "@/lib/utils"
import { AnimatePresence, motion } from "framer-motion"
import { Boxes, Crosshair, GitBranch, Grid3x3, Layers, Radio, Zap } from "lucide-react"
import { useEffect, useState } from "react"
import { useFixture, useFixtures } from "@/lib/client/api"
import { DecisionEngine } from "./decision-engine"
import { EvidenceTimeMachine } from "./evidence-time-machine"
import { IntelligenceCanvas } from "./intelligence-canvas"
import { Multiview, ScreensChooser } from "./multiview"
import { PanelControls, PanelGrip, PanelRestore, ShowPanel, useRealityLayoutState } from "./panel-resize"
import { PitchView } from "./pitch-view"
import { resizeDecisionWidth } from "@/lib/reality/layout"
import { PredictionSim } from "./prediction-sim"
import { TacticalBrain } from "./tactical-brain"
import { TacticalSandbox } from "./tactical-sandbox"
import { TruthGraph } from "./truth-graph"
import { useMultiviewUrl } from "./use-multiview-url"
import { useSound } from "./sound-engine"
import { ConfidencePill, DataStateBadge, Glass, Label, LiveDot, Mono, NeonButton } from "./ui"

type Layer = "reality" | "evidence" | "tactical" | "intelligence" | "decision"

const LAYERS: { id: Layer; label: string; icon: typeof Radio }[] = [
  { id: "reality", label: "Reality", icon: Radio },
  { id: "evidence", label: "Evidence", icon: GitBranch },
  { id: "tactical", label: "Tactical", icon: Crosshair },
  { id: "intelligence", label: "Intelligence", icon: Boxes },
  { id: "decision", label: "Decision", icon: Zap },
]

export function RealityEngine({
  fixtureId,
  onInvestigate,
  onWatch,
}: {
  fixtureId: string | null
  onInvestigate: () => void
  onWatch: (fixtureId: string) => void
}) {
  const { play } = useSound()
  const [layer, setLayer] = useState<Layer>("reality")
  const [focusId, setFocusId] = useState<string | null>(null)
  const [showChooser, setShowChooser] = useState(false)
  const mv = useMultiviewUrl()
  const { layout, onLayout } = useRealityLayoutState()

  // Resolve a working fixture: multiview master → tile focus → explicit → first live.
  const { data: fixturesEnv } = useFixtures()
  const fallbackId = fixturesEnv?.data?.find((f) => f.state === "live")?.fixtureId ?? fixturesEnv?.data?.[0]?.fixtureId ?? null
  const activeId = focusId ?? fixtureId ?? mv.master ?? fallbackId
  const { data: fixtureEnv } = useFixture(activeId)
  const fixture = fixtureEnv?.data

  // Esc collapses the ephemeral multiview without losing selected matches.
  useEffect(() => {
    if (!mv.active) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        play("soft")
        mv.close()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [mv, play])

  const openTactical = (id: string) => {
    setFocusId(id)
    setLayer("tactical")
    mv.close()
  }
  const openEvidence = (id: string) => {
    setFocusId(id)
    setLayer("evidence")
    mv.close()
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Master match + Screens */}
      <Glass strong className="relative overflow-visible p-4">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-primary" />
            <Label>{mv.active ? "Multiview" : "Master Match"}</Label>
          </div>
          {mv.active ? (
            <span className="flex items-center gap-2 text-sm font-semibold tracking-tight">
              <Grid3x3 className="h-4 w-4 text-primary" /> Screens: {mv.preset}
              <span className="text-xs font-normal text-muted-foreground">operational grid</span>
            </span>
          ) : fixture ? (
            <>
              <div className="flex items-center gap-4">
                <span className="text-lg font-semibold tracking-tight">{fixture.home.name}</span>
                <span className="rounded-lg bg-input/50 px-3 py-1 text-2xl font-bold">
                  <Mono>
                    {fixture.state === "pre" ? "v" : `${fixture.scoreProjection.home}–${fixture.scoreProjection.away}`}
                  </Mono>
                </span>
                <span className="text-lg font-semibold tracking-tight text-muted-foreground">{fixture.away.name}</span>
              </div>
              <span className="flex items-center gap-1.5 text-xs text-primary">
                {fixture.state === "live" ? <LiveDot /> : null}
                {fixture.state === "live" ? `LIVE ${fixture.clock}:00` : fixture.state.toUpperCase()}
              </span>
              {fixtureEnv && <DataStateBadge state={fixtureEnv.meta.dataState} />}
            </>
          ) : (
            <span className="text-sm text-muted-foreground">Resolving master match…</span>
          )}

          <div className="ml-auto flex items-center gap-3">
            {!mv.active && fixture && (
              <div className="text-right">
                <Label>Truth confidence</Label>
                <div className="mt-0.5">
                  <ConfidencePill state={fixture.scoreProjection.confidence} />
                </div>
              </div>
            )}
            {/* Screens button (ephemeral multiview) */}
            <div className="relative">
              <button
                onMouseEnter={() => play("hover")}
                onClick={() => {
                  play("toggle")
                  setShowChooser((s) => !s)
                }}
                className={cn(
                  "flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors",
                  mv.active ? "border-primary/60 text-primary neon-halo" : "border-border text-muted-foreground hover:text-foreground",
                )}
              >
                <Grid3x3 className="h-3.5 w-3.5" /> Screens
              </button>
              <AnimatePresence>
                {showChooser && (
                  <ScreensChooser
                    presets={mv.presets}
                    active={mv.active}
                    current={mv.preset}
                    onPick={(p) => {
                      mv.open(p)
                      setShowChooser(false)
                    }}
                    onClose={() => {
                      mv.close()
                      setShowChooser(false)
                    }}
                  />
                )}
              </AnimatePresence>
            </div>
            {!mv.active && fixture && (
              <NeonButton sound="open" onClick={() => onWatch(fixture.fixtureId)}>
                <Radio className="h-4 w-4" /> Watch Live
              </NeonButton>
            )}
            {!mv.active && (
              <NeonButton variant="outline" sound="open" onClick={onInvestigate}>
                Open Investigation
              </NeonButton>
            )}
          </div>
        </div>

        {/* Layer strip — hidden while multiview is active */}
        {!mv.active && (
          <div className="mt-4 flex flex-wrap items-center gap-1 rounded-xl bg-input/40 p-1">
            {LAYERS.map((l) => {
              const active = layer === l.id
              const Icon = l.icon
              return (
                <button
                  key={l.id}
                  onMouseEnter={() => play("hover")}
                  onClick={() => {
                    play("toggle")
                    setLayer(l.id)
                  }}
                  className={cn(
                    "relative flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-medium transition-colors",
                    active ? "text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="layer-pill"
                      className="absolute inset-0 rounded-lg bg-primary neon-halo"
                      transition={{ type: "spring", stiffness: 380, damping: 32 }}
                    />
                  )}
                  <Icon className="relative z-10 h-3.5 w-3.5" />
                  <span className="relative z-10">{l.label}</span>
                </button>
              )
            })}
          </div>
        )}
      </Glass>

      {/* MULTIVIEW (ephemeral) or the normal layered workspace */}
      {mv.active ? (
        <motion.div initial={{ opacity: 0, scale: 0.99 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.3 }}>
          <Multiview
            preset={mv.preset}
            master={mv.master}
            screens={mv.screens}
            onMaster={mv.setMaster}
            onScreens={mv.setScreens}
            onTactical={openTactical}
            onEvidence={openEvidence}
            onWatch={onWatch}
          />
        </motion.div>
      ) : (
        <div className="flex flex-col gap-4 xl:flex-row xl:items-stretch xl:gap-0">
          <div className="min-w-0 xl:min-w-[280px] xl:flex-1">
            <AnimatePresence mode="wait">
              <motion.div
                key={layer}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.35 }}
              >
                {layer === "reality" && (
                  <Glass strong className="p-4">
                    <PitchView fixtureId={activeId} layout={layout} onLayout={onLayout} />
                  </Glass>
                )}
                {layer === "evidence" && (
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    <TruthGraph />
                    <EvidenceTimeMachine fixtureId={activeId} />
                  </div>
                )}
                {layer === "tactical" && (
                  <div className="flex flex-col gap-4">
                    <TacticalSandbox fixtureId={activeId} onFixture={setFocusId} />
                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                      <TacticalBrain fixtureId={activeId} />
                      <PredictionSim />
                    </div>
                  </div>
                )}
                {layer === "intelligence" && (
                  <Glass strong className="p-4">
                    <IntelligenceCanvas fixtureId={activeId} />
                  </Glass>
                )}
                {layer === "decision" && <DecisionEngine />}
              </motion.div>
            </AnimatePresence>
          </div>

          {layout.decisionMode === "hidden" ? (
            <div className="xl:self-start">
              <ShowPanel name="decisions" onShow={() => onLayout({ decisionMode: "open" })} />
            </div>
          ) : null}
          {layout.decisionMode !== "hidden" ? (
            <PanelGrip
              orientation="vertical"
              label="Resize the decision rail"
              valueNow={layout.decisionWidth}
              valueMin={240}
              valueMax={560}
              className="hidden xl:flex"
              onDelta={(delta) => onLayout({ decisionWidth: resizeDecisionWidth(layout.decisionWidth, -delta), decisionMode: "open" })}
              onStep={(direction) => onLayout({ decisionWidth: resizeDecisionWidth(layout.decisionWidth, -direction * 24), decisionMode: "open" })}
              onLimit={(edge) => onLayout({ decisionWidth: edge === "min" ? 560 : 240, decisionMode: "open" })}
            />
          ) : null}
          {layout.decisionMode === "collapsed" ? (
            <>
              <div className="xl:hidden">
                <PanelRestore name="Decisions" along="column" edge="end" onExpand={() => onLayout({ decisionMode: "open" })} />
              </div>
              <div className="hidden xl:block xl:w-11 xl:shrink-0">
                <PanelRestore name="Decisions" along="row" edge="end" onExpand={() => onLayout({ decisionMode: "open" })} />
              </div>
            </>
          ) : null}
          {layout.decisionMode === "open" ? (
            <div id="decision-rail" className="min-w-0 w-full">
              <style>{`@media (min-width: 1280px) { #decision-rail { width: ${Math.round(layout.decisionWidth)}px; flex-shrink: 0; } }`}</style>
              <DecisionEngine
                  compact
                  actions={
                    <PanelControls
                      name="decisions"
                      side="end"
                      onCollapse={() => onLayout({ decisionMode: "collapsed" })}
                      onHide={() => onLayout({ decisionMode: "hidden" })}
                    />
                  }
                />
            </div>
          ) : null}
        </div>
      )}
    </div>
  )
}
