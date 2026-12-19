import { WorkspaceHeader } from '@/components/standread-next/workspace-header'
import { CommandCentre } from '@/components/tacticalmind/command-centre'

export const dynamic = 'force-dynamic'

export default function TacticalMindPage() {
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <WorkspaceHeader
        active="tacticalmind"
        title="TacticalMind Command Centre"
        badge="SYNTHETIC LAB FIXTURE · TACTICAL_SIMULATION"
      />
      <CommandCentre />
    </div>
  )
}

