"use client"

import { useSyncExternalStore } from "react"
import { currentFeed, subscribeFeed, type Feed } from "@/lib/league/live"

export function useFeed(): Feed | null {
  return useSyncExternalStore(subscribeFeed, currentFeed, () => null)
}
