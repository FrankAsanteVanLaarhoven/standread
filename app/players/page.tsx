import { WorkspaceHeader } from '@/components/standread-next/workspace-header'
import { PlayerDossierHub } from '@/components/players/player-dossier-hub'

export const dynamic = 'force-dynamic'

export default function PlayersPage() {
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <WorkspaceHeader
        active="players"
        title="Global Player Passport"
        badge="SYNTHETIC LAB FIXTURE · 14-CAT PASSPORT"
      />
      <PlayerDossierHub />
    </div>
  )
}

