import { WorkspaceHeader } from '@/components/standread-next/workspace-header'
import { IntelligenceDesk } from '@/components/intelligence/intelligence-desk'

export const dynamic = 'force-dynamic'

export default function IntelligencePage() {
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <WorkspaceHeader
        active="intelligence"
        title="Intelligence & Hypothesis Desk"
        badge="SYNTHETIC LAB FIXTURE · MODELLED"
      />
      <IntelligenceDesk />
    </div>
  )
}

