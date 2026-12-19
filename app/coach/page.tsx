import { WorkspaceHeader } from '@/components/standread-next/workspace-header'
import { CoachBriefingDesk } from '@/components/coach/coach-briefing-desk'

export const dynamic = 'force-dynamic'

export default function CoachPage() {
  return (
    <main className="min-h-screen bg-slate-950 text-slate-100">
      <WorkspaceHeader
        active="coach"
        title="Coach & Opposition Prep"
        badge="SYNTHETIC LAB"
      />
      <CoachBriefingDesk />
    </main>
  )
}

