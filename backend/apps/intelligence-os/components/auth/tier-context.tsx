"use client"

import { type Capability, type Tier, can as canForTier } from "@/lib/tiers"
import { createContext, type ReactNode, useContext } from "react"

export interface Viewer {
  authed: boolean
  configured: boolean
  name: string | null
  email: string | null
  tier: Tier
  role: string
}

interface TierContextValue extends Viewer {
  can: (capability: Capability) => boolean
}

const TierContext = createContext<TierContextValue | null>(null)

export function TierProvider({ viewer, children }: { viewer: Viewer; children: ReactNode }) {
  const value: TierContextValue = {
    ...viewer,
    can: (capability) => canForTier(viewer.tier, capability),
  }
  return <TierContext.Provider value={value}>{children}</TierContext.Provider>
}

/** Access the current viewer + capability check anywhere in the client tree. */
export function useViewer(): TierContextValue {
  const ctx = useContext(TierContext)
  if (!ctx) {
    // Safe default: anonymous free viewer. Keeps the app usable if a subtree
    // renders outside the provider.
    return {
      authed: false,
      configured: false,
      name: null,
      email: null,
      tier: "free",
      role: "fan",
      can: (capability) => canForTier("free", capability),
    }
  }
  return ctx
}
