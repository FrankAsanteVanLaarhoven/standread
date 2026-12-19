import { WorkspaceHeader } from '@/components/standread-next/workspace-header'
import { DirectorCommand } from '@/components/director/director-command'

export const dynamic = 'force-dynamic'

export default function DirectorPage() {
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <WorkspaceHeader
        active="director"
        title="Sporting Director Command Centre"
        badge="SYNTHETIC LAB FIXTURE · MODELLED VALUATION"
      />
      <DirectorCommand />
    </div>
  )
}

