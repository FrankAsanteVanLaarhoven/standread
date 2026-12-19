import { WorkspaceHeader } from '@/components/standread-next/workspace-header'
import { StudioReplayDesk } from '@/components/studio/studio-replay-desk'

export const metadata = {
  title: 'STANDREAD Studio — Trailer Composer & Match Replay',
}

export default function StudioPage() {
  return (
    <main className="min-h-screen bg-slate-950 text-slate-100">
      <WorkspaceHeader active="studio" title="Studio & Replay" badge="SYNTHETIC LAB" />
      <StudioReplayDesk />
    </main>
  )
}

