"use client"

import { useEffect, useRef, useState } from "react"
import type { SocialChannel } from "@/lib/contracts"
import { cn } from "@/lib/utils"

/**
 * Embedded X (Twitter) timeline — rendered ENTIRELY IN-APP.
 * --------------------------------------------------------
 * Uses X's official widgets.js, which renders the timeline inside a sandboxed
 * iframe on our own page. We never navigate the user out to x.com. The script
 * is loaded once and reused; when the handle changes we re-run widget creation
 * into a fresh container so timelines swap cleanly.
 */

const WIDGETS_SRC = "https://platform.twitter.com/widgets.js"

declare global {
  interface Window {
    twttr?: {
      widgets?: {
        createTimeline?: (
          source: { sourceType: "profile"; screenName: string },
          target: HTMLElement,
          options?: Record<string, unknown>,
        ) => Promise<HTMLElement>
      }
    }
  }
}

function loadWidgets(): Promise<Window["twttr"]> {
  return new Promise((resolve) => {
    if (window.twttr?.widgets?.createTimeline) {
      resolve(window.twttr)
      return
    }
    const existing = document.getElementById("twitter-wjs") as HTMLScriptElement | null
    const onReady = () => {
      // widgets.js needs a tick to attach the API after load.
      const check = () => {
        if (window.twttr?.widgets?.createTimeline) resolve(window.twttr)
        else setTimeout(check, 60)
      }
      check()
    }
    if (existing) {
      existing.addEventListener("load", onReady)
      onReady()
      return
    }
    const s = document.createElement("script")
    s.id = "twitter-wjs"
    s.src = WIDGETS_SRC
    s.async = true
    s.onload = onReady
    document.body.appendChild(s)
  })
}

export function XEmbed({ handle, height = 520 }: { handle: string; height?: number }) {
  const holderRef = useRef<HTMLDivElement>(null)
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading")

  useEffect(() => {
    let cancelled = false
    setStatus("loading")
    const holder = holderRef.current
    if (holder) holder.innerHTML = ""

    const timeout = setTimeout(() => {
      if (!cancelled) setStatus((s) => (s === "ready" ? s : "error"))
    }, 9000)

    loadWidgets().then((twttr) => {
      if (cancelled || !holder || !twttr?.widgets?.createTimeline) {
        if (!cancelled) setStatus("error")
        return
      }
      twttr.widgets
        .createTimeline({ sourceType: "profile", screenName: handle }, holder, {
          theme: "dark",
          height,
          chrome: "noheader nofooter noborders transparent",
          dnt: true,
        })
        .then((el) => {
          if (cancelled) return
          clearTimeout(timeout)
          setStatus(el ? "ready" : "error")
        })
        .catch(() => {
          if (!cancelled) setStatus("error")
        })
    })

    return () => {
      cancelled = true
      clearTimeout(timeout)
    }
  }, [handle, height])

  return (
    <div className="relative w-full overflow-hidden rounded-xl border border-border bg-card/40" style={{ minHeight: height }}>
      {status !== "ready" && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 text-center">
          {status === "loading" ? (
            <>
              <div className="h-5 w-5 animate-spin rounded-full border-2 border-primary/40 border-t-primary" />
              <span className="text-[11px] uppercase tracking-widest text-muted-foreground">
                Loading @{handle} live on X
              </span>
            </>
          ) : (
            <div className="max-w-[240px] px-4">
              <p className="text-xs font-medium text-foreground">Timeline unavailable in this frame</p>
              <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                X sometimes blocks embeds inside sandboxed previews. It renders in the deployed app. Handle:{" "}
                <span className="text-primary">@{handle}</span>
              </p>
            </div>
          )}
        </div>
      )}
      <div ref={holderRef} className={cn("w-full transition-opacity", status === "ready" ? "opacity-100" : "opacity-0")} />
    </div>
  )
}

export function XChannelTabs({ channels }: { channels: SocialChannel[] }) {
  const [active, setActive] = useState(0)
  if (channels.length === 0) {
    return (
      <p className="p-4 text-center text-xs text-muted-foreground">No social channels resolved for this fixture.</p>
    )
  }
  const current = channels[Math.min(active, channels.length - 1)]
  return (
    <div className="flex h-full flex-col gap-2">
      <div className="flex flex-wrap gap-1.5">
        {channels.map((c, i) => (
          <button
            key={c.handle}
            onClick={() => setActive(i)}
            className={cn(
              "rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors",
              i === active
                ? "border-primary/60 bg-primary/15 text-primary neon-halo"
                : "border-border text-muted-foreground hover:text-foreground",
            )}
            title={`@${c.handle} · ${c.kind}`}
          >
            {c.label}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1">
        <XEmbed handle={current.handle} height={520} />
      </div>
    </div>
  )
}
