import { WorkspaceHeader } from '@/components/standread-next/workspace-header'
import { WatchPartyStudio } from '@/components/live/watch-party-studio'

export const dynamic = 'force-dynamic'

export default function LivePage() {
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <WorkspaceHeader
        active="live"
        title="Live Watch-Party Studio"
        badge="SYNTHETIC LAB FIXTURE · FAIL-CLOSED RIGHTS"
      />
      <WatchPartyStudio />
    </div>
  )
}

