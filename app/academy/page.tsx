import { WorkspaceHeader } from '@/components/standread-next/workspace-header'
import { AcademyDesk } from '@/components/academy/academy-desk'

export const dynamic = 'force-dynamic'

export default function AcademyPage() {
  return (
    <main className="min-h-screen bg-slate-950 text-slate-100">
      <WorkspaceHeader
        active="academy"
        title="Academy & Development"
        badge="SYNTHETIC LAB"
      />
      <AcademyDesk />
    </main>
  )
}

