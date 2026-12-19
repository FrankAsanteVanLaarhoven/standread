import { WorkspaceHeader } from '@/components/standread-next/workspace-header'
import { ScoutingWorkbench } from '@/components/scouting/scouting-workbench'

export const dynamic = 'force-dynamic'

export default function ScoutingPage() {
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <WorkspaceHeader
        active="scouting"
        title="Scouting & Trailer Workbench"
        badge="SYNTHETIC LAB FIXTURE · RIGHTS GATED"
      />
      <ScoutingWorkbench />
    </div>
  )
}

