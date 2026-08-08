"use client"

import { AnimatePresence, motion } from "framer-motion"
import { Building2, Search, User, X } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import type { EntityRef } from "@/lib/contracts"
import { useRegistry } from "@/lib/client/api"
import { useSound } from "./sound-engine"
import { DataStateBadge, Label, Mono } from "./ui"
import type { EntityTarget } from "./entity-dossier"

/** Debounce a changing value by `ms`. */
function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

function ResultRow({ r, onOpen }: { r: EntityRef; onOpen: (t: EntityTarget) => void }) {
  const { play } = useSound()
  const Icon = r.kind === "club" ? Building2 : User
  return (
    <button
      onMouseEnter={() => play("hover")}
      onClick={() => {
        play("open")
        onOpen({ kind: r.kind, id: r.id })
      }}
      className="flex w-full items-center gap-3 rounded-lg border border-transparent px-3 py-2.5 text-left transition-colors hover:border-primary/40 hover:bg-input/40"
    >
      <div className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-full bg-secondary/50">
        {r.image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={r.image || "/placeholder.svg"} alt="" className="h-full w-full object-cover" crossOrigin="anonymous" />
        ) : (
          <Icon className="h-4 w-4 text-muted-foreground" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium">{r.name}</div>
        <Mono className="truncate text-[10px] text-muted-foreground">{r.subtitle}</Mono>
      </div>
      <Mono className="shrink-0 text-[9px] uppercase tracking-wide text-muted-foreground">{r.kind}</Mono>
    </button>
  )
}

export function RegistryLauncher({ onOpen, onClose }: { onOpen: (t: EntityTarget) => void; onClose: () => void }) {
  const { play } = useSound()
  const [query, setQuery] = useState("")
  const debounced = useDebounced(query, 300)
  const { data, isLoading } = useRegistry(debounced)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])

  const results = data?.data
  const hasResults = results && (results.clubs.length > 0 || results.people.length > 0)

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[60] flex items-start justify-center bg-background/70 px-4 pt-[12vh] backdrop-blur-sm"
      onClick={onClose}
    >
      <motion.div
        initial={{ y: -20, opacity: 0, scale: 0.98 }}
        animate={{ y: 0, opacity: 1, scale: 1 }}
        exit={{ y: -20, opacity: 0, scale: 0.98 }}
        transition={{ type: "spring", stiffness: 300, damping: 28 }}
        className="flex w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-border bg-card/95 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search field */}
        <div className="flex items-center gap-3 border-b border-border px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search clubs, players, managers, coaches…"
            className="flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
          {isLoading && <div className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-primary/30 border-t-primary" />}
          <button
            onClick={onClose}
            onMouseEnter={() => play("hover")}
            className="grid h-6 w-6 shrink-0 place-items-center rounded text-muted-foreground transition-colors hover:text-destructive"
            aria-label="Close search"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Results */}
        <div className="max-h-[52vh] overflow-y-auto p-2">
          {!debounced.trim() ? (
            <div className="px-3 py-10 text-center">
              <Mono className="text-xs text-muted-foreground">Type a name to search the registry.</Mono>
            </div>
          ) : !hasResults && !isLoading ? (
            <div className="px-3 py-10 text-center">
              <Mono className="text-xs text-muted-foreground">No matches for &ldquo;{debounced}&rdquo;.</Mono>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {results && results.clubs.length > 0 && (
                <div>
                  <div className="flex items-center justify-between px-3 pb-1">
                    <Label className="flex items-center gap-1.5">
                      <Building2 className="h-3 w-3" /> Clubs
                    </Label>
                    <DataStateBadge state={results.dataState} />
                  </div>
                  {results.clubs.map((r) => (
                    <ResultRow key={r.id} r={r} onOpen={onOpen} />
                  ))}
                </div>
              )}
              {results && results.people.length > 0 && (
                <div>
                  <Label className="flex items-center gap-1.5 px-3 pb-1">
                    <User className="h-3 w-3" /> People
                  </Label>
                  {results.people.map((r) => (
                    <ResultRow key={r.id} r={r} onOpen={onOpen} />
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <footer className="border-t border-border px-4 py-2">
          <Mono className="text-[10px] text-muted-foreground">Real club & person search · TheSportsDB · press Esc to close</Mono>
        </footer>
      </motion.div>
    </motion.div>
  )
}
