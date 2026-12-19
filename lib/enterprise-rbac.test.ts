import assert from 'node:assert/strict'
import test from 'node:test'
import { evaluateAccessPolicy } from './enterprise-rbac.ts'

test('enterprise RBAC enforces strict cross-tenant isolation, medical quarantine, and role matrix', () => {
  // Cross-tenant breach denied even for sporting-director
  const crossTenant = evaluateAccessPolicy({
    actorId: 'dir-1',
    actorTenantId: 'club-northbridge',
    resourceTenantId: 'club-harbour',
    role: 'sporting-director',
    resource: 'director_finance',
  })
  assert.equal(crossTenant.allowed, false)
  assert.equal(crossTenant.status, 403)
  assert.equal(crossTenant.reason, 'TENANT_ISOLATION_VIOLATION')

  // Medical domain denied to scout and denied without lawful basis
  const scoutMed = evaluateAccessPolicy({
    actorId: 'scout-1',
    actorTenantId: 'club-northbridge',
    resourceTenantId: 'club-northbridge',
    role: 'scout',
    resource: 'clinical_medical',
    lawfulBasis: 'explicit-consent',
  })
  assert.equal(scoutMed.status, 403)
  assert.equal(scoutMed.reason, 'MEDICAL_ROLE_RESTRICTED')

  const docNoBasis = evaluateAccessPolicy({
    actorId: 'doc-1',
    actorTenantId: 'club-northbridge',
    resourceTenantId: 'club-northbridge',
    role: 'club-medical-officer',
    resource: 'clinical_medical',
    lawfulBasis: null,
  })
  assert.equal(docNoBasis.status, 403)
  assert.equal(docNoBasis.reason, 'MEDICAL_LAWFUL_BASIS_REQUIRED')

  // Authorized medical officer with valid lawful basis succeeds
  const docOk = evaluateAccessPolicy({
    actorId: 'doc-1',
    actorTenantId: 'club-northbridge',
    resourceTenantId: 'club-northbridge',
    role: 'club-medical-officer',
    resource: 'clinical_medical',
    lawfulBasis: 'club-medical-duty',
  })
  assert.equal(docOk.allowed, true)
  assert.equal(docOk.status, 200)

  // Fan denied director finance; sporting director allowed within tenant
  assert.equal(
    evaluateAccessPolicy({
      actorId: 'fan-1',
      actorTenantId: 'club-northbridge',
      resourceTenantId: 'club-northbridge',
      role: 'fan-free',
      resource: 'director_finance',
    }).status,
    403,
  )
  assert.equal(
    evaluateAccessPolicy({
      actorId: 'dir-1',
      actorTenantId: 'club-northbridge',
      resourceTenantId: 'club-northbridge',
      role: 'sporting-director',
      resource: 'director_finance',
    }).status,
    200,
  )

  // Blank or whitespace-only identity/tenant fails closed
  const blankTenant = evaluateAccessPolicy({
    actorId: '   ',
    actorTenantId: '   ',
    resourceTenantId: '   ',
    role: 'club-medical-officer',
    resource: 'clinical_medical',
    lawfulBasis: 'explicit-consent',
  })
  assert.equal(blankTenant.allowed, false)
  assert.equal(blankTenant.status, 403)
  assert.equal(blankTenant.reason, 'INVALID_TENANT_OR_ACTOR')
})

