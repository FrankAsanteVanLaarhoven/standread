"use client"

import { AnimatePresence, motion } from "framer-motion"
import { useRouter } from "next/navigation"
import { useEffect, useRef, useState } from "react"
import { Backdrop } from "./backdrop"
import { CommandBar } from "./command-bar"
import { EntityDossierOverlay, type EntityTarget } from "./entity-dossier"
import { GodView } from "./god-view"
import { MatchTheatre } from "./match-theatre"
import { RealityEngine } from "./reality-engine"
import { RegistryLauncher } from "./registry-launcher"
import { Investigation } from "./investigation"
import { LeagueDesk } from "./league/league-desk"
import { AgentsDesk } from "./family/agents-desk"
import { LiveDesk } from "./family/live-desk"
import { ProDesk } from "./family/pro-desk"
import { ReelDesk } from "./family/reel-desk"
import { ScoutDesk } from "./family/scout-desk"
import { StudioDesk } from "./family/studio-desk"
import { useSound } from "./sound-engine"
import { useViewer } from "@/components/auth/tier-context"
import type { EntityKind } from "@/lib/contracts"
import { cn } from "@/lib/utils"
import { LiveDot } from "./ui"
import { MatrixSplash } from "./matrix-splash"

/** Workspaces that require an account before they can be opened. God View and
 *  Night League stay open to anonymous visitors. Reality Engine and
 *  Investigation stay behind sign-up, then the account's tier. */
const GATED_WORKSPACES: ReadonlySet<Workspace> = new Set(["match", "investigation"])

export type Workspace =
  | "god"
  | "live"
  | "match"
  | "scout"
  | "reel"
  | "league"
  | "agents"
  | "studio"
  | "pro"
  | "investigation"

export function OsShell() {
  const [booted, setBooted] = useState(false)
  const [workspace, setWorkspace] = useState<Workspace>("god")
  const [activeFixture, setActiveFixture] = useState<string | null>(null)
  // The in-app live "watch" window. A global overlay, owned by the ?watch= URL
  // param so it can open from anywhere (God View, Reality Engine, Multiview)
  // and survive reload / be shared as a link.
  const [watchFixture, setWatchFixture] = useState<string | null>(null)
  // Entity dossier overlay, owned by the ?entity=kind:id URL param so it opens
  // from anywhere (God View, Match Theatre, Registry) and is reload-safe.
  const [entity, setEntity] = useState<EntityTarget | null>(null)
  // The registry search launcher (command-palette style).
  const [registryOpen, setRegistryOpen] = useState(false)
  // Keep-alive: once a workspace has been opened we keep it mounted and just
  // toggle visibility, so switching services is instant and never tears down /
  // re-fetches / resets in-progress work (tactical edits, 3D scene, recorder).
  const [visited, setVisited] = useState<Record<Workspace, boolean>>({
    god: true,
    live: false,
    match: false,
    scout: false,
    reel: false,
    league: false,
    agents: false,
    studio: false,
    pro: false,
    investigation: false,
  })
  const { play } = useSound()

  const { authed } = useViewer()
  const router = useRouter()

  useEffect(() => {
    setVisited((v) => (v[workspace] ? v : { ...v, [workspace]: true }))
  }, [workspace])

  const bootAt = useRef<number | null>(null)
  useEffect(() => {
    if (bootAt.current == null) bootAt.current = performance.now()
    let raf = 0
    const tick = () => {
      const elapsed = performance.now() - (bootAt.current ?? performance.now())
      if (elapsed >= 10000) {
        setBooted(true)
        play("open")
        return
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [play])

  // God View and Night League are open without an account. Reality Engine
  // and Investigation require one — once signed up, what's actually usable
  // inside them is further scoped by the chosen tier's capabilities.
  const requestWorkspace = (target: Workspace) => {
    if (GATED_WORKSPACES.has(target) && !authed) {
      play("toggle")
      router.push("/sign-up")
      return
    }
    setWorkspace(target)
  }

  // Restore the workspace from the URL on cold load / deep-link so a shared
  // link (e.g. ?context=reality&mode=multiview&layout=9) lands where intended.
  useEffect(() => {
    const p = new URLSearchParams(window.location.search)
    const ctx = p.get("context")
    const fixture = p.get("master") || p.get("fixture")
    const watch = p.get("watch")
    if (fixture) setActiveFixture(fixture)
    // Reality Engine and Investigation ask for an account. The other desks open without one.
    if (ctx === "league") setWorkspace("league")
    else if (ctx === "live" || ctx === "scout" || ctx === "reel" || ctx === "agents" || ctx === "studio" || ctx === "pro" || ctx === "god") setWorkspace(ctx)
    else if (ctx === "reality" || ctx === "investigation") {
      if (authed) setWorkspace(ctx === "reality" ? "match" : "investigation")
      else router.push("/sign-up")
    }
    if (watch) setWatchFixture(watch)
    const ent = p.get("entity")
    if (ent && ent.includes(":")) {
      const [kind, ...rest] = ent.split(":")
      setEntity({ kind: kind as EntityKind, id: rest.join(":") })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authed])

  // Global registry shortcut: Cmd/Ctrl+K opens the search launcher.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        setRegistryOpen((v) => !v)
        play("open")
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [play])

  // Open/close the entity dossier and keep ?entity=kind:id in sync.
  const openEntity = (t: EntityTarget) => {
    setEntity(t)
    setRegistryOpen(false)
    play("open")
    const p = new URLSearchParams(window.location.search)
    p.set("entity", `${t.kind}:${t.id}`)
    const qs = p.toString()
    window.history.replaceState(null, "", qs ? `?${qs}` : window.location.pathname)
  }
  const closeEntity = () => {
    setEntity(null)
    const p = new URLSearchParams(window.location.search)
    p.delete("entity")
    p.delete("graph")
    const qs = p.toString()
    window.history.replaceState(null, "", qs ? `?${qs}` : window.location.pathname)
  }

  // Open/close the live window and keep the ?watch= param in sync.
  const openWatch = (fixtureId: string) => {
    setWatchFixture(fixtureId)
    play("open")
    const p = new URLSearchParams(window.location.search)
    p.set("watch", fixtureId)
    const qs = p.toString()
    window.history.replaceState(null, "", qs ? `?${qs}` : window.location.pathname)
  }
  const closeWatch = () => {
    setWatchFixture(null)
    const p = new URLSearchParams(window.location.search)
    p.delete("watch")
    const qs = p.toString()
    window.history.replaceState(null, "", qs ? `?${qs}` : window.location.pathname)
  }

  // Keep the top-level context param in sync when the user ACTUALLY switches
  // workspace. We act only on a genuine transition (prev → next) after boot, so
  // the initial god→(restored) match/investigation flip never strips the
  // deep-link params (mode/layout/master/screens) that useMultiviewUrl owns.
  const prevWorkspace = useRef<Workspace | null>(null)
  useEffect(() => {
    if (!booted) return
    const prev = prevWorkspace.current
    prevWorkspace.current = workspace
    // First post-boot pass just records the (restored) workspace — no rewrite.
    if (prev === null || prev === workspace) return

    const p = new URLSearchParams(window.location.search)
    const context = workspace === "match" ? "reality" : workspace === "god" ? null : workspace
    if (context) p.set("context", context)
    else p.delete("context")
    if (workspace !== "match") {
      p.delete("mode")
      p.delete("layout")
      p.delete("master")
      p.delete("screens")
    }
    const qs = p.toString()
    window.history.replaceState(null, "", qs ? `?${qs}` : window.location.pathname)
  }, [workspace, booted])

  useEffect(() => {
    const titles: Record<Workspace, string> = {
      god: "Standread — God View",
      live: "Standread Live",
      match: "Standread Reality",
      scout: "Standread Scout",
      reel: "Standread Reel",
      league: "Standread Play — Night League",
      agents: "Standread Agents",
      studio: "Standread Studio",
      pro: "Standread Pro",
      investigation: "Standread — Investigation",
    }
    const apply = () => {
      document.title = titles[workspace]
    }
    apply()
    const first = window.setTimeout(apply, 0)
    const second = window.setTimeout(apply, 50)
    const third = window.setTimeout(apply, 400)
    return () => {
      window.clearTimeout(first)
      window.clearTimeout(second)
      window.clearTimeout(third)
    }
  }, [workspace])

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden">
      <Backdrop />

      <AnimatePresence>{!booted && <BootSequence key="boot" />}</AnimatePresence>

      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: booted ? 1 : 0 }}
        transition={{ duration: 0.8 }}
        className="relative z-10 flex min-h-screen flex-col"
      >
        <CommandBar workspace={workspace} onWorkspace={requestWorkspace} onOpenRegistry={() => setRegistryOpen(true)} />

        <main className="relative flex-1 px-3 pb-6 pt-3 md:px-5">
          {/* Workspaces stay mounted once visited — we only toggle visibility so
              switching services is instant and preserves state (no refresh). */}
          {visited.god && (
            <motion.div
              initial={{ opacity: 0, scale: 0.985 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
              className={cn(workspace !== "god" && "hidden")}
            >
              <GodView
                onOpenMatch={(fixtureId) => {
                  setActiveFixture(fixtureId)
                  requestWorkspace("match")
                }}
                onWatch={openWatch}
                onOpenEntity={openEntity}
              />
            </motion.div>
          )}
          {visited.match && (
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
              className={cn(workspace !== "match" && "hidden")}
            >
              <RealityEngine
                fixtureId={activeFixture}
                onInvestigate={() => requestWorkspace("investigation")}
                onWatch={openWatch}
              />
            </motion.div>
          )}
          {visited.investigation && (
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
              className={cn(workspace !== "investigation" && "hidden")}
            >
              <Investigation />
            </motion.div>
          )}
          {visited.league && (
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
              className={cn(workspace !== "league" && "hidden")}
            >
              <LeagueDesk active={workspace === "league"} />
            </motion.div>
          )}
          {visited.live && (
            <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className={cn(workspace !== "live" && "hidden")}>
              <LiveDesk onOpenGraph={() => requestWorkspace("god")} />
            </motion.div>
          )}
          {visited.scout && (
            <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className={cn(workspace !== "scout" && "hidden")}>
              <ScoutDesk />
            </motion.div>
          )}
          {visited.reel && (
            <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className={cn(workspace !== "reel" && "hidden")}>
              <ReelDesk />
            </motion.div>
          )}
          {visited.agents && (
            <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className={cn(workspace !== "agents" && "hidden")}>
              <AgentsDesk />
            </motion.div>
          )}
          {visited.studio && (
            <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className={cn(workspace !== "studio" && "hidden")}>
              <StudioDesk />
            </motion.div>
          )}
          {visited.pro && (
            <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className={cn(workspace !== "pro" && "hidden")}>
              <ProDesk onOpenInvestigation={() => requestWorkspace("investigation")} />
            </motion.div>
          )}
        </main>
      </motion.div>

      <AnimatePresence>
        {watchFixture && <MatchTheatre key="theatre" fixtureId={watchFixture} onClose={closeWatch} onOpenEntity={openEntity} />}
      </AnimatePresence>

      <AnimatePresence>
        {entity && <EntityDossierOverlay key="dossier" target={entity} onClose={closeEntity} />}
      </AnimatePresence>

      <AnimatePresence>
        {registryOpen && <RegistryLauncher key="registry" onOpen={openEntity} onClose={() => setRegistryOpen(false)} />}
      </AnimatePresence>
    </div>
  )
}

function BootSequence() {
  return (
    <motion.div
      exit={{ opacity: 0, filter: "blur(8px)" }}
      transition={{ duration: 0.7 }}
      className="fixed inset-0 z-50 bg-[#0c100e]"
    >
      <MatrixSplash />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex items-end justify-between gap-4 p-5 md:p-8">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.4 }}
          className="flex items-center gap-2 text-[11px] tracking-widest text-[#9aa89a]"
        >
          <LiveDot />
          <span className="font-mono">CALIBRATING TRUTH LAYERS…</span>
        </motion.div>
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }} className="text-right">
          <h1 className="text-lg font-semibold tracking-[0.14em] text-[#e7f2e8] md:text-2xl">
            Stand<span className="text-primary">read</span>
          </h1>
          <p className="mt-1 text-[10px] uppercase leading-relaxed tracking-[0.16em] text-[#9aa89a]">
            Feel the game.
            <br />
            Read the game.
          </p>
        </motion.div>
      </div>
    </motion.div>
  )
}
