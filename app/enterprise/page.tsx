import { WorkspaceHeader } from '@/components/standread-next/workspace-header'
import { EnterpriseConsole } from '@/components/enterprise/enterprise-console'

export const dynamic = 'force-dynamic'

export default function EnterprisePage() {
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <WorkspaceHeader
        active="enterprise"
        title="Enterprise Governance & Providers"
        badge="FAIL-CLOSED RBAC · 9 PROVIDERS"
      />
      <EnterpriseConsole />
    </div>
  )
}

