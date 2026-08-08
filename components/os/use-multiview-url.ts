"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import type { MultiviewPreset } from "@/lib/contracts"

/**
 * The multiview layout is owned by the URL so the workspace is shareable and
 * reload-safe:  ?mode=multiview&layout=9&master=cel-ran&screens=cel-ran,mci-liv,...
 *
 * We use history.replaceState (never router navigation) so re-arranging the
 * grid is instant and never triggers a re-mount or scroll jump.
 */

export interface MultiviewUrlState {
  active: boolean
  preset: MultiviewPreset
  master: string | null
  screens: string[]
}

const PRESETS: MultiviewPreset[] = [1, 2, 4, 6, 9, 12, 16, 20]

function parse(search: string): MultiviewUrlState {
  const p = new URLSearchParams(search)
  const active = p.get("mode") === "multiview"
  const rawLayout = Number(p.get("layout") ?? "9")
  const preset = (PRESETS.includes(rawLayout as MultiviewPreset) ? rawLayout : 9) as MultiviewPreset
  const master = p.get("master")
  const screens = (p.get("screens") ?? "").split(",").map((s) => s.trim()).filter(Boolean)
  return { active, preset, master, screens }
}

function serialize(s: MultiviewUrlState) {
  const p = new URLSearchParams(window.location.search)
  p.set("context", "reality")
  if (s.active) {
    p.set("mode", "multiview")
    p.set("layout", String(s.preset))
  } else {
    p.delete("mode")
    p.delete("layout")
    p.delete("master")
    p.delete("screens")
  }
  if (s.active && s.master) p.set("master", s.master)
  else p.delete("master")
  if (s.active && s.screens.length) p.set("screens", s.screens.join(","))
  else p.delete("screens")
  const qs = p.toString()
  return qs ? `?${qs}` : window.location.pathname
}

export function useMultiviewUrl() {
  // Initialise synchronously from the URL so there is no default→hydrated gap
  // that could wipe deep-link params (?mode=multiview…) before we read them.
  const [state, setState] = useState<MultiviewUrlState>(() =>
    typeof window === "undefined"
      ? { active: false, preset: 9, master: null, screens: [] }
      : parse(window.location.search),
  )
  const firstPersist = useRef(true)

  // Respond to back/forward navigation.
  useEffect(() => {
    const sync = () => setState(parse(window.location.search))
    window.addEventListener("popstate", sync)
    return () => window.removeEventListener("popstate", sync)
  }, [])

  // Persist to the URL AFTER commit — never during a render — so a child's
  // state change can request a URL update without React's "setState while
  // rendering another component" warning (history.replaceState pokes the router).
  // Skip the first pass: state already mirrors the URL on mount.
  useEffect(() => {
    if (firstPersist.current) {
      firstPersist.current = false
      return
    }
    const target = serialize(state)
    if (target !== `${window.location.pathname}${window.location.search}` && target !== window.location.search) {
      window.history.replaceState(null, "", target)
    }
  }, [state])

  const write = useCallback((next: Partial<MultiviewUrlState>) => {
    setState((prev) => {
      // Skip a no-op update so we don't churn the URL effect or re-render tiles.
      const merged = { ...prev, ...next }
      const same =
        merged.active === prev.active &&
        merged.preset === prev.preset &&
        merged.master === prev.master &&
        merged.screens.join(",") === prev.screens.join(",")
      return same ? prev : merged
    })
  }, [])

  const open = useCallback((preset: MultiviewPreset) => write({ active: true, preset }), [write])
  const close = useCallback(() => write({ active: false }), [write])
  const setPreset = useCallback((preset: MultiviewPreset) => write({ preset }), [write])
  const setMaster = useCallback((master: string | null) => write({ master }), [write])
  const setScreens = useCallback((screens: string[]) => write({ screens }), [write])

  return { ...state, open, close, setPreset, setMaster, setScreens, presets: PRESETS }
}
