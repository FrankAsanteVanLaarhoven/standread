"use client"

import { Canvas } from "@react-three/fiber"
import type { WebGLRenderer } from "three"
import { cn } from "@/lib/utils"
import {
  Brain,
  Camera,
  Check,
  Copy,
  Gamepad2,
  Glasses,
  Maximize,
  Minimize,
  PanelRightClose,
  PanelRightOpen,
  Presentation,
  SlidersHorizontal,
  Sparkles,
  Users,
  X,
} from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  defaultFantasyConfig,
  type FantasyConfig,
  loadFantasyConfig,
  listSquads,
  type SavedSquad,
  saveFantasyConfig,
  saveSquad,
  deleteSquad,
  themeById,
} from "@/lib/tactical/fantasy"
import { useSound } from "../sound-engine"
import { Mono } from "../ui"
import { CAMERA_MODES, type CameraMode } from "./camera-rig"
import type { BoardContext } from "@/lib/tactical/intel"
import { FantasyPanel, type SelectedPlayer } from "./fantasy-panel"
import { IntelligenceDesk } from "./intelligence-desk"
import { StadiumScene, type ScenePlayer } from "./stadium-scene"
import { TacticalControls } from "./tactical-controls"
import { XrBridge } from "./xr-bridge"

export interface BasePlayer {
  playerId: string
  x: number
  y: number
  team: "home" | "away"
  number: number
  name: string
  photo?: string | null
}

export interface Tactical3DViewProps {
  fixtureId: string | null
  players: BasePlayer[]
  ball: { x: number; y: number }
  editable: boolean
  onMovePlayer: (id: string, x: number, y: number) => void
  onMoveBall: (x: number, y: number) => void
  /** Real fixture context for the scoreboard (falls back to HOME/AWAY). */
  homeShort?: string
  awayShort?: string
  score?: { home: number; away: number }
  clockLabel?: string
  /**
   * Whether this view is the one on screen. When false we keep the whole scene
   * (and its live WebGL context) mounted but pause the render loop, so toggling
   * back to 3D is instant instead of re-initializing the GPU context.
   */
  active?: boolean
}

/** Deterministic default rating (70..94) so every player has a stable number. */
function defaultRating(playerId: string): number {
  let h = 0
  for (let i = 0; i < playerId.length; i++) h = (h * 31 + playerId.charCodeAt(i)) >>> 0
  return 70 + (h % 25)
}

export function Tactical3DView({
  fixtureId,
  players,
  ball,
  editable,
  onMovePlayer,
  onMoveBall,
  homeShort = "HOME",
  awayShort = "AWAY",
  score = { home: 0, away: 0 },
  clockLabel = "PRE",
  active = true,
}: Tactical3DViewProps) {
  const { play } = useSound()
  const containerRef = useRef<HTMLDivElement>(null)
  const [cameraMode, setCameraMode] = useState<CameraMode>("broadcast")

  // Generic bench numbers per side (12..18). Honest: these are bench SLOTS, not
  // claimed real substitutes — no free source exposes named benches here.
  const homeSubs = useMemo(() => [12, 13, 14, 15, 16, 17, 18], [])
  const awaySubs = useMemo(() => [12, 13, 14, 15, 16, 17, 18], [])

  const [config, setConfig] = useState<FantasyConfig>(() => defaultFantasyConfig())
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [spotlightId, setSpotlightId] = useState<string | null>(null)
  const [presenting, setPresenting] = useState(false)
  const [panelOpen, setPanelOpen] = useState(true)
  const [panelTab, setPanelTab] = useState<"customize" | "intel">("customize")
  const [gamepad, setGamepad] = useState<{ connected: boolean; label: string | null }>({ connected: false, label: null })
  const [squads, setSquads] = useState<SavedSquad[]>([])
  const [isFs, setIsFs] = useState(false)
  // In-app maximize: fills the entire app viewport. This is the reliable path
  // (native Fullscreen API is blocked inside the v0 preview iframe); we still
  // *attempt* native fullscreen on top for a truly immersive deployed view.
  const [maximized, setMaximized] = useState(false)
  const [inviteOpen, setInviteOpen] = useState(false)
  const rendererRef = useRef<WebGLRenderer | null>(null)
  const [xrSupport, setXrSupport] = useState<{ vr: boolean; ar: boolean }>({ vr: false, ar: false })
  const [xrSession, setXrSession] = useState<"vr" | "ar" | null>(null)
  const [xrNote, setXrNote] = useState("Checking this browser for a headset or a room session.")
  const rememberRenderer = useCallback((gl: WebGLRenderer) => {
    rendererRef.current = gl
  }, [])

  useEffect(() => {
    const xr = navigator.xr
    if (!xr) {
      setXrNote("This browser has no headset session and no room session. The stadium on this screen is the immersive view.")
      return
    }
    let alive = true
    Promise.all([
      xr.isSessionSupported("immersive-vr").catch(() => false),
      xr.isSessionSupported("immersive-ar").catch(() => false),
    ]).then(([vr, ar]) => {
      if (!alive) return
      setXrSupport({ vr, ar })
      if (!vr && !ar) setXrNote("This browser has no headset session and no room session. The stadium on this screen is the immersive view.")
      else setXrNote(vr && ar ? "A headset session and a room session are available on this stadium." : vr ? "A headset session is available on this stadium." : "A room session is available on this stadium.")
    })
    return () => {
      alive = false
    }
  }, [])

  const enterXr = useCallback(
    async (mode: "immersive-vr" | "immersive-ar") => {
      const xr = navigator.xr
      const gl = rendererRef.current
      if (!active) {
        setXrNote("Switch the board to 3D before entering a headset or a room.")
        return
      }
      if (!xr || !gl) {
        setXrNote("The stadium renderer is not ready for a headset session.")
        return
      }
      try {
        const session = await xr.requestSession(mode, { optionalFeatures: ["local-floor"] })
        gl.xr.enabled = true
        await gl.xr.setSession(session)
        setXrSession(mode === "immersive-vr" ? "vr" : "ar")
        setXrNote(mode === "immersive-vr" ? "Headset session open on this stadium." : "Room session open on this stadium.")
        session.addEventListener("end", () => {
          gl.xr.enabled = false
          setXrSession(null)
          setXrNote("The headset session ended. The stadium is back on this screen.")
        })
      } catch {
        setXrNote("The headset session did not start. Stay with the stadium on this screen.")
      }
    },
    [active],
  )

  // Load persisted config + squads for this fixture.
  useEffect(() => {
    setConfig(loadFantasyConfig(fixtureId))
    setSquads(listSquads())
  }, [fixtureId])

  // Persist config whenever it changes.
  const updateConfig = useCallback(
    (next: FantasyConfig) => {
      setConfig(next)
      saveFantasyConfig(fixtureId, next)
    },
    [fixtureId],
  )

  const onOverride = useCallback(
    (playerId: string, patch: { name?: string; number?: number; rating?: number }) => {
      setConfig((prev) => {
        const next: FantasyConfig = {
          ...prev,
          overrides: { ...prev.overrides, [playerId]: { ...prev.overrides[playerId], ...patch } },
        }
        saveFantasyConfig(fixtureId, next)
        return next
      })
    },
    [fixtureId],
  )

  // Merge real token data with fantasy overrides into scene players.
  const scenePlayers = useMemo<ScenePlayer[]>(
    () =>
      players.map((p) => {
        const o = config.overrides[p.playerId] ?? {}
        return {
          playerId: p.playerId,
          x: p.x,
          y: p.y,
          team: p.team,
          number: o.number ?? p.number,
          name: o.name ?? p.name,
          photo: p.photo ?? null,
          rating: o.rating ?? defaultRating(p.playerId),
        }
      }),
    [players, config.overrides],
  )

  const theme = themeById(config.themeId)

  const selected: SelectedPlayer | null = useMemo(() => {
    if (!selectedId) return null
    const p = scenePlayers.find((pp) => pp.playerId === selectedId)
    return p ? { playerId: p.playerId, name: p.name, number: p.number, team: p.team, rating: p.rating } : null
  }, [selectedId, scenePlayers])

  // Honest snapshot of the board for the Intelligence Desk — real token counts
  // from this sandbox, never claimed match data.
  const boardContext: BoardContext = useMemo(
    () => ({
      home: homeShort,
      away: awayShort,
      homeCount: scenePlayers.filter((p) => p.team === "home").length,
      awayCount: scenePlayers.filter((p) => p.team === "away").length,
      formationLabel: null,
      view: "3d",
      annotations: 0,
    }),
    [homeShort, awayShort, scenePlayers],
  )

  /* ----- expand: in-app maximize (reliable) + native fullscreen (bonus) ----- */
  useEffect(() => {
    const h = () => setIsFs(!!document.fullscreenElement)
    document.addEventListener("fullscreenchange", h)
    return () => document.removeEventListener("fullscreenchange", h)
  }, [])
  const expand = useCallback(() => {
    const el = containerRef.current
    play("open")
    setMaximized(true)
    // Attempt true OS fullscreen too — harmless (and ignored) inside the iframe.
    el?.requestFullscreen?.().catch(() => {})
  }, [play])
  const collapse = useCallback(() => {
    play("soft")
    setMaximized(false)
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {})
  }, [play])
  const toggleExpand = useCallback(() => (maximized ? collapse() : expand()), [maximized, expand, collapse])

  // Escape leaves maximized view (mirrors native fullscreen behavior).
  useEffect(() => {
    if (!maximized) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") collapse()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [maximized, collapse])

  /* ----- presentation / spotlight ----- */
  const enterPresent = useCallback(() => {
    play("open")
    setPresenting(true)
    setPanelOpen(false)
    if (selectedId) setSpotlightId(selectedId)
  }, [play, selectedId])
  const exitPresent = useCallback(() => {
    play("soft")
    setPresenting(false)
    setSpotlightId(null)
  }, [play])
  const cycleSpotlight = useCallback(
    (dir: 1 | -1) => {
      if (!scenePlayers.length) return
      play("click")
      const idx = scenePlayers.findIndex((p) => p.playerId === spotlightId)
      const next = (idx + dir + scenePlayers.length) % scenePlayers.length
      setSpotlightId(scenePlayers[next].playerId)
      setSelectedId(scenePlayers[next].playerId)
    },
    [scenePlayers, spotlightId, play],
  )

  const onSaveSquad = useCallback(
    (name: string) => {
      play("success")
      saveSquad(name, config)
      setSquads(listSquads())
    },
    [config, play],
  )
  const onLoadSquad = useCallback(
    (squad: SavedSquad) => {
      play("open")
      updateConfig({ ...squad.config })
    },
    [updateConfig, play],
  )
  const onDeleteSquad = useCallback((id: string) => setSquads(deleteSquad(id)), [])
  const onReset = useCallback(() => {
    play("soft")
    updateConfig(defaultFantasyConfig())
  }, [updateConfig, play])

  // WebGL context-loss recovery: sandboxed/soft GPUs occasionally drop the
  // context, which would otherwise leave a blank canvas. We remount the Canvas
  // on a fresh key and offer a manual restore.
  const [glKey, setGlKey] = useState(0)
  const [ctxLost, setCtxLost] = useState(false)
  // Detect a CPU/software renderer (SwiftShader, llvmpipe) once. On those, real
  // shadow maps + large render targets crash the context, so we degrade.
  const lowPower = useMemo(() => {
    if (typeof document === "undefined") return false
    try {
      const c = document.createElement("canvas")
      const gl = (c.getContext("webgl2") || c.getContext("webgl")) as WebGLRenderingContext | null
      if (!gl) return true
      const dbg = gl.getExtension("WEBGL_debug_renderer_info")
      const r = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : ""
      const soft = /swiftshader|llvmpipe|software|angle \(google/i.test(r)
      gl.getExtension("WEBGL_lose_context")?.loseContext()
      return soft
    } catch {
      return true
    }
  }, [])
  const onCanvasCreated = useCallback(({ gl }: { gl: { domElement: HTMLCanvasElement } }) => {
    const canvas = gl.domElement
    const onLost = (e: Event) => {
      e.preventDefault()
      setCtxLost(true)
    }
    const onRestored = () => setCtxLost(false)
    canvas.addEventListener("webglcontextlost", onLost as EventListener)
    canvas.addEventListener("webglcontextrestored", onRestored)
  }, [])

  return (
    <div
      ref={containerRef}
      className={cn(
        "relative w-full overflow-hidden bg-black",
        maximized
          ? "fixed inset-0 z-[70] h-screen rounded-none"
          : "h-[clamp(420px,62vh,760px)] rounded-xl",
      )}
    >
      <Canvas
        key={glKey}
        shadows={!lowPower}
        dpr={[1, 1.75]}
        frameloop={active ? "always" : "never"}
        gl={{ powerPreference: "high-performance", antialias: !lowPower, preserveDrawingBuffer: true }}
        camera={{ position: [6, 74, 104], fov: 42 }}
        onCreated={onCanvasCreated}
      >
        <StadiumScene
          players={scenePlayers}
          ball={ball}
          homeKit={config.homeKit}
          awayKit={config.awayKit}
          theme={theme}
          showRatings={config.showRatings}
          selectedId={selectedId}
          spotlightId={presenting ? spotlightId : null}
          editable={editable}
          lowPower={lowPower}
          cameraMode={cameraMode}
          homeShort={homeShort}
          awayShort={awayShort}
          score={score}
          clockLabel={clockLabel}
          homeSubs={homeSubs}
          awaySubs={awaySubs}
          onSelect={setSelectedId}
          onMovePlayer={onMovePlayer}
          onMoveBall={onMoveBall}
        />
        <XrBridge onReady={rememberRenderer} />
        <TacticalControls
          enabled={editable}
          selectedId={selectedId}
          players={scenePlayers}
          onMovePlayer={onMovePlayer}
          onSelect={setSelectedId}
          onGamepad={(connected, label) => setGamepad({ connected, label })}
        />
      </Canvas>

      {ctxLost && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-background/90 text-center">
          <p className="text-sm text-muted-foreground">The 3D renderer lost its graphics context.</p>
          <button
            onClick={() => {
              setCtxLost(false)
              setGlKey((k) => k + 1)
            }}
            className="rounded-lg border border-primary/50 bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/20"
          >
            Restore 3D stadium
          </button>
        </div>
      )}

      {/* ---------- HUD (above the context-loss overlay so controls stay usable) ---------- */}
      <div className="pointer-events-none absolute inset-0 z-30 flex flex-col justify-between p-3">
        {/* Top bar */}
        <div className="flex items-start justify-between">
          <div className="pointer-events-auto rounded-lg border border-border bg-background/70 px-3 py-2 backdrop-blur">
            <div className="flex items-center gap-2">
              <Sparkles className="h-3.5 w-3.5 text-primary" />
              <span className="text-xs font-semibold uppercase tracking-wider">3D Stadium</span>
              <Mono className="text-[9px] text-muted-foreground">{theme.label}</Mono>
            </div>
            <Mono className="mt-0.5 block text-[9px] text-amber-400/80">
              Analyst sandbox — hypothetical positions, not observed
            </Mono>
            <p className="mt-1 max-w-xs text-[10px] leading-snug text-muted-foreground">{xrNote}</p>
          </div>

          {!presenting && (
            <div className="pointer-events-auto flex items-center gap-1.5">
              {xrSupport.vr ? (
                <HudButton icon={Glasses} label={xrSession === "vr" ? "In headset" : "Headset"} active={xrSession === "vr"} onClick={() => void enterXr("immersive-vr")} />
              ) : null}
              {xrSupport.ar ? (
                <HudButton icon={Glasses} label={xrSession === "ar" ? "In room" : "Room"} active={xrSession === "ar"} onClick={() => void enterXr("immersive-ar")} />
              ) : null}
              {gamepad.connected && (
                <span className="flex items-center gap-1 rounded-md border border-primary/50 bg-primary/10 px-2 py-1 text-[10px] text-primary">
                  <Gamepad2 className="h-3 w-3" /> Controller
                </span>
              )}
              <HudButton icon={Users} label="Invite" active={inviteOpen} onClick={() => setInviteOpen((o) => !o)} />
              <HudButton
                icon={Brain}
                label="Intel"
                active={panelOpen && panelTab === "intel"}
                onClick={() => {
                  play("open")
                  setPanelTab("intel")
                  setPanelOpen(true)
                }}
              />
              <HudButton
                icon={SlidersHorizontal}
                label="Customize"
                active={panelOpen && panelTab === "customize"}
                onClick={() => {
                  play(panelOpen && panelTab === "customize" ? "soft" : "open")
                  setPanelTab("customize")
                  setPanelOpen((o) => (panelTab === "customize" ? !o : true))
                }}
              />
              <HudButton icon={Presentation} label="Present" onClick={enterPresent} />
              <HudButton
                icon={maximized || isFs ? Minimize : Maximize}
                label={maximized ? "Exit" : "Expand"}
                active={maximized}
                onClick={toggleExpand}
              />
            </div>
          )}
        </div>

        {/* Bottom bar */}
        {presenting ? (
          <div className="pointer-events-auto mx-auto flex items-center gap-2 rounded-full border border-primary/40 bg-background/80 px-3 py-2 backdrop-blur">
            <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-primary">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-primary" /> Presenting
            </span>
            <div className="mx-1 h-4 w-px bg-border" />
            <button onClick={() => cycleSpotlight(-1)} className="rounded px-2 py-1 text-xs hover:text-primary">
              ‹ Prev
            </button>
            <span className="min-w-24 text-center text-xs text-foreground">
              {scenePlayers.find((p) => p.playerId === spotlightId)?.name ?? "Spotlight"}
            </span>
            <button onClick={() => cycleSpotlight(1)} className="rounded px-2 py-1 text-xs hover:text-primary">
              Next ›
            </button>
            <div className="mx-1 h-4 w-px bg-border" />
            <button onClick={exitPresent} className="flex items-center gap-1 rounded px-2 py-1 text-xs text-muted-foreground hover:text-foreground">
              <X className="h-3 w-3" /> Exit
            </button>
          </div>
        ) : (
          <div className="pointer-events-none flex items-end justify-between gap-2">
            <div className="rounded-lg border border-border bg-background/60 px-2.5 py-1.5 backdrop-blur">
              <Mono className="text-[9px] leading-relaxed text-muted-foreground">
                Drag player/ball · orbit to rotate · WASD / arrows move selection
                {gamepad.connected ? " · left stick + LB/RB" : ""}
              </Mono>
            </div>

            {/* Camera selector */}
            <div className="pointer-events-auto flex items-center gap-1 rounded-full border border-border bg-background/80 p-1 backdrop-blur">
              <Camera className="ml-1.5 mr-0.5 h-3.5 w-3.5 text-muted-foreground" />
              {CAMERA_MODES.map((m) => (
                <button
                  key={m.id}
                  onClick={() => {
                    play("toggle")
                    setCameraMode(m.id)
                  }}
                  className={cn(
                    "rounded-full px-2.5 py-1 text-[10px] font-medium transition-colors",
                    cameraMode === m.id
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* ---------- Sliding tabbed drawer (Customize | Intelligence) ---------- */}
      {!presenting && (
        <>
          {/* Collapse / expand handle — always reachable on the right edge */}
          <button
            onClick={() => {
              play(panelOpen ? "soft" : "open")
              setPanelOpen((o) => !o)
            }}
            aria-label={panelOpen ? "Collapse panel" : "Expand panel"}
            className={cn(
              "pointer-events-auto absolute top-1/2 z-40 flex h-14 w-6 -translate-y-1/2 items-center justify-center rounded-l-lg border border-r-0 border-border bg-background/85 text-muted-foreground backdrop-blur-xl transition-all hover:text-foreground",
              panelOpen ? "right-80" : "right-0",
            )}
          >
            {panelOpen ? <PanelRightClose className="h-4 w-4" /> : <PanelRightOpen className="h-4 w-4" />}
          </button>

          <div
            className={cn(
              "pointer-events-auto absolute right-0 top-0 flex h-full w-80 flex-col border-l border-border bg-background/90 backdrop-blur-xl transition-transform duration-300 ease-out",
              panelOpen ? "translate-x-0" : "translate-x-full",
            )}
          >
            {/* Tabs */}
            <div className="flex shrink-0 items-center gap-1 border-b border-border p-2">
              <DrawerTab active={panelTab === "customize"} onClick={() => setPanelTab("customize")} icon={SlidersHorizontal} label="Customize" />
              <DrawerTab active={panelTab === "intel"} onClick={() => setPanelTab("intel")} icon={Brain} label="Intelligence" />
            </div>

            <div className="min-h-0 flex-1 overflow-hidden">
              {panelTab === "customize" ? (
                <FantasyPanel
                  config={config}
                  onChange={updateConfig}
                  selected={selected}
                  onOverride={onOverride}
                  squads={squads}
                  onSaveSquad={onSaveSquad}
                  onLoadSquad={onLoadSquad}
                  onDeleteSquad={onDeleteSquad}
                  onReset={onReset}
                  portraitsOnPitch={scenePlayers.some((player) => Boolean(player.photo))}
                />
              ) : (
                <IntelligenceDesk context={boardContext} />
              )}
            </div>
          </div>
        </>
      )}

      {/* ---------- Invite collaborators ---------- */}
      {inviteOpen && !presenting && (
        <InvitePopover fixtureId={fixtureId} onClose={() => setInviteOpen(false)} />
      )}
    </div>
  )
}

/**
 * Invite panel. Generates a stable, shareable session link + room code for this
 * board. Honest scope: this shares the room *address*; live cursor/position
 * sync between participants requires a realtime backend (e.g. Supabase
 * Realtime), which is the next milestone. Until then, everyone who opens the
 * link lands on the same board to view and present.
 */
function InvitePopover({ fixtureId, onClose }: { fixtureId: string | null; onClose: () => void }) {
  const [copied, setCopied] = useState<"link" | "code" | null>(null)
  const room = useMemo(() => {
    const seed = `${fixtureId ?? "scene"}`
    let h = 0
    for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0
    return h.toString(36).toUpperCase().slice(0, 6).padStart(6, "0")
  }, [fixtureId])
  const link = useMemo(() => {
    if (typeof window === "undefined") return ""
    const u = new URL(window.location.href)
    u.searchParams.set("room", room)
    return u.toString()
  }, [room])

  const copy = useCallback(async (value: string, which: "link" | "code") => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(which)
      setTimeout(() => setCopied(null), 1600)
    } catch {
      /* clipboard blocked in sandbox — no-op */
    }
  }, [])

  return (
    <div className="pointer-events-auto absolute right-3 top-14 z-30 w-72 rounded-xl border border-border bg-background/95 p-3 shadow-xl backdrop-blur-xl">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-foreground">
          <Users className="h-3.5 w-3.5 text-primary" /> Invite collaborators
        </span>
        <button onClick={onClose} className="text-muted-foreground hover:text-foreground" aria-label="Close invite">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <Mono className="mt-1 block text-[9px] leading-relaxed text-muted-foreground">
        Share this room so others open the same board in their browser.
      </Mono>

      <div className="mt-3 space-y-1">
        <Mono className="text-[9px] uppercase text-muted-foreground">Room code</Mono>
        <button
          onClick={() => copy(room, "code")}
          className="flex w-full items-center justify-between rounded-lg border border-border bg-input/40 px-3 py-2 text-left transition-colors hover:border-primary/40"
        >
          <span className="font-mono text-lg font-semibold tracking-[0.2em] text-primary">{room}</span>
          {copied === "code" ? <Check className="h-4 w-4 text-primary" /> : <Copy className="h-4 w-4 text-muted-foreground" />}
        </button>
      </div>

      <div className="mt-2 space-y-1">
        <Mono className="text-[9px] uppercase text-muted-foreground">Share link</Mono>
        <button
          onClick={() => copy(link, "link")}
          className="flex w-full items-center justify-between gap-2 rounded-lg border border-border bg-input/40 px-3 py-2 text-left transition-colors hover:border-primary/40"
        >
          <span className="truncate text-[11px] text-foreground">{link}</span>
          {copied === "link" ? (
            <Check className="h-4 w-4 shrink-0 text-primary" />
          ) : (
            <Copy className="h-4 w-4 shrink-0 text-muted-foreground" />
          )}
        </button>
      </div>

      <div className="mt-3 rounded-lg border border-amber-400/30 bg-amber-400/5 px-2.5 py-2">
        <Mono className="text-[9px] leading-relaxed text-amber-400/90">
          Live position sync between participants needs a realtime backend (next milestone). Today the link opens the same
          board for viewing &amp; presenting.
        </Mono>
      </div>
    </div>
  )
}

function DrawerTab({
  icon: Icon,
  label,
  active,
  onClick,
}: {
  icon: typeof Maximize
  label: string
  active?: boolean
  onClick: () => void
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "flex flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-[11px] font-medium transition-colors",
        active ? "bg-primary/15 text-primary" : "text-muted-foreground hover:text-foreground",
      )}
    >
      <Icon className="h-3.5 w-3.5" /> {label}
    </button>
  )
}

function HudButton({
  icon: Icon,
  label,
  active,
  onClick,
}: {
  icon: typeof Maximize
  label: string
  active?: boolean
  onClick: () => void
}) {
  return (
    <button
      onClick={onClick}
      title={label}
      aria-label={label}
      className={cn(
        "flex items-center gap-1 rounded-md border px-2 py-1 text-[10px] font-medium backdrop-blur transition-colors",
        active
          ? "border-primary/60 bg-primary/15 text-primary"
          : "border-border bg-background/70 text-muted-foreground hover:border-primary/40 hover:text-foreground",
      )}
    >
      <Icon className="h-3.5 w-3.5" />
      <span className="hidden sm:inline">{label}</span>
    </button>
  )
}
