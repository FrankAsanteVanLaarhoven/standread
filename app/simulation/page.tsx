import { WorkspaceHeader } from '@/components/standread-next/workspace-header'
import { SimTelemetryStudio } from '@/components/simulation/sim-telemetry-studio'

export const dynamic = 'force-dynamic'

export default function SimulationPage() {
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <WorkspaceHeader
        active="simulation"
        title="SimProto v1 & MotionField Studio"
        badge="SYNTHETIC LAB FIXTURE · M2.2 UNRESOLVED"
      />
      <SimTelemetryStudio />
    </div>
  )
}

