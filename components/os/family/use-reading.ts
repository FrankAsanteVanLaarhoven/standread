"use client"

import { useCallback, useEffect, useRef, useState } from "react"

/** Hover opens a reading. A click pins it. Escape and a click outside close it. */
export function useReading<T extends string | number>() {
  const [pinned, setPinned] = useState<T | null>(null)
  const [hover, setHover] = useState<T | null>(null)
  const anchors = useRef(new Map<T, HTMLElement>())
  const panel = useRef<HTMLElement | null>(null)
  const timer = useRef<number | null>(null)
  const open = pinned ?? hover

  function clearTimer() {
    if (timer.current != null) window.clearTimeout(timer.current)
    timer.current = null
  }

  const enter = useCallback((id: T) => {
    clearTimer()
    setHover(id)
  }, [])

  const leave = useCallback(() => {
    clearTimer()
    timer.current = window.setTimeout(() => setHover(null), 280)
  }, [])

  const toggle = useCallback((id: T) => {
    clearTimer()
    setPinned((current) => (current === id ? null : id))
  }, [])

  const close = useCallback(() => {
    clearTimer()
    setPinned(null)
    setHover(null)
  }, [])

  const setAnchor = useCallback((id: T, node: HTMLElement | null) => {
    if (node) anchors.current.set(id, node)
    else anchors.current.delete(id)
  }, [])

  const setPanel = useCallback((node: HTMLElement | null) => {
    panel.current = node
  }, [])

  useEffect(() => () => clearTimer(), [])

  useEffect(() => {
    if (open == null) return
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        clearTimer()
        setPinned(null)
        setHover(null)
      }
    }
    function onPointer(event: PointerEvent) {
      const target = event.target
      if (!(target instanceof Node)) return
      const anchor = anchors.current.get(open as T)
      if (anchor?.contains(target) || panel.current?.contains(target)) return
      clearTimer()
      setPinned(null)
      setHover(null)
    }
    document.addEventListener("keydown", onKey)
    document.addEventListener("pointerdown", onPointer)
    return () => {
      document.removeEventListener("keydown", onKey)
      document.removeEventListener("pointerdown", onPointer)
    }
  }, [open])

  return {
    open,
    pinned: pinned != null && pinned === open,
    anchor: open == null ? null : (anchors.current.get(open) ?? null),
    enter,
    leave,
    toggle,
    close,
    setAnchor,
    setPanel,
  }
}
