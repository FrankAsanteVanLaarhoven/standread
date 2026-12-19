import { randomUUID } from 'node:crypto'

export type EnterpriseRole =
  | 'sporting-director'
  | 'head-analyst'
  | 'scout'
  | 'club-medical-officer'
  | 'creator-host'
  | 'fan-free'

export type ResourceDomain =
  | 'tacticalmind'
  | 'intelligence'
  | 'scouting'
  | 'director_finance'
  | 'player_passport'
  | 'clinical_medical'
  | 'live_broadcast'
  | 'enterprise_audit'

export const ROLE_MATRIX: Record<EnterpriseRole, ResourceDomain[]> = {
  'sporting-director': ['tacticalmind', 'intelligence', 'scouting', 'director_finance', 'player_passport', 'live_broadcast', 'enterprise_audit'],
  'head-analyst': ['tacticalmind', 'intelligence', 'scouting', 'player_passport', 'live_broadcast'],
  'scout': ['intelligence', 'scouting', 'player_passport', 'live_broadcast'],
  'club-medical-officer': ['player_passport', 'clinical_medical'],
  'creator-host': ['live_broadcast', 'intelligence'],
  'fan-free': ['intelligence', 'live_broadcast'],
}

export interface AccessPolicyRequest {
  actorId: string
  actorTenantId: string
  resourceTenantId: string
  role: EnterpriseRole
  resource: ResourceDomain
  lawfulBasis?: string | null
}

export interface AccessDecisionRecord {
  decisionId: string
  timestamp: string
  allowed: boolean
  status: 200 | 403
  reason: string
  actorId: string
  actorTenantId: string
  resourceTenantId: string
  role: EnterpriseRole
  resource: ResourceDomain
}

export function evaluateAccessPolicy(req: AccessPolicyRequest): AccessDecisionRecord {
  const base = {
    decisionId: `aud-${randomUUID().slice(0, 8)}`,
    timestamp: new Date().toISOString(),
    actorId: req.actorId,
    actorTenantId: req.actorTenantId,
    resourceTenantId: req.resourceTenantId,
    role: req.role,
    resource: req.resource,
  }

  // 0. Reject blank or whitespace-only identity/tenant identifiers.
  if (!req.actorId?.trim() || !req.actorTenantId?.trim() || !req.resourceTenantId?.trim()) {
    return { ...base, allowed: false, status: 403, reason: 'INVALID_TENANT_OR_ACTOR' }
  }

  // 1. Strict multi-tenant isolation fails closed across ALL roles (including sporting-director).
  if (req.actorTenantId !== req.resourceTenantId) {
    return { ...base, allowed: false, status: 403, reason: 'TENANT_ISOLATION_VIOLATION' }
  }

  // 2. Clinical medical domain requires BOTH restricted role AND explicit lawful basis.
  if (req.resource === 'clinical_medical') {
    if (req.role !== 'club-medical-officer') {
      return { ...base, allowed: false, status: 403, reason: 'MEDICAL_ROLE_RESTRICTED' }
    }
    if (req.lawfulBasis !== 'explicit-consent' && req.lawfulBasis !== 'club-medical-duty') {
      return { ...base, allowed: false, status: 403, reason: 'MEDICAL_LAWFUL_BASIS_REQUIRED' }
    }
    return { ...base, allowed: true, status: 200, reason: 'MEDICAL_ACCESS_AUTHORIZED' }
  }

  // 3. Role-to-resource matrix.
  const permitted = ROLE_MATRIX[req.role] ?? []
  if (!permitted.includes(req.resource)) {
    return { ...base, allowed: false, status: 403, reason: 'ROLE_FORBIDDEN_FOR_RESOURCE' }
  }

  return { ...base, allowed: true, status: 200, reason: 'POLICY_ALLOW' }
}

