"use client"

import { useCallback, useEffect, useState } from "react"
import { currentFeed, loadPremierLeague, refreshProgramme } from "@/lib/league/live"
import { useFeed } from "../league/use-feed"

export function usePublicList() {
  const feed = useFeed()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (currentFeed()) return
    let alive = true
    setBusy(true)
    loadPremierLeague()
      .then(() => {
        if (alive) setError(null)
      })
      .catch(() => {
        if (alive) setError("The Premier League feed did not answer. Try again.")
      })
      .finally(() => {
        if (alive) setBusy(false)
      })
    return () => {
      alive = false
    }
  }, [])

  const update = useCallback(async () => {
    setBusy(true)
    try {
      if (!currentFeed()) await loadPremierLeague()
      else await refreshProgramme()
      setError(null)
    } catch {
      setError("The Premier League feed did not answer. Try again.")
    } finally {
      setBusy(false)
    }
  }, [])

  return { feed, error, busy, update }
}
