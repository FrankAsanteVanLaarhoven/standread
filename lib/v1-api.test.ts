import assert from 'node:assert/strict'
import test from 'node:test'
import { GET as getHome } from '../app/api/v1/home/route.ts'
import { GET as getStreams } from '../app/api/v1/media/streams/route.ts'
import { GET as getEntitlements, POST as postEntitlements } from '../app/api/v1/entitlements/route.ts'
import { GET as getSimSession } from '../app/api/v1/sim/session/route.ts'
import { GET as getShortlist } from '../app/api/v1/scouting/shortlist/route.ts'
import { POST as postScoutingEvaluate } from '../app/api/v1/scouting/evaluate/route.ts'
import { POST as postTrailer } from '../app/api/v1/scouting/trailers/route.ts'
import { GET as getTacticalMeta, POST as postTactical } from '../app/api/v1/tacticalmind/optimize/route.ts'
import { POST as postTacticalSolve } from '../app/api/v1/tacticalmind/solve/route.ts'
import { POST as postTacticalMatchups } from '../app/api/v1/tacticalmind/matchups/route.ts'
import { GET as getSavedScenarios, POST as postSaveScenario, DELETE as deleteSavedScenario } from '../app/api/v1/tacticalmind/scenarios/route.ts'
import { POST as postScenario } from '../app/api/v1/tacticalmind/scenario/route.ts'
import { POST as postForecast } from '../app/api/v1/intelligence/forecast/route.ts'
import { POST as postHypothesis } from '../app/api/v1/intelligence/hypothesis/route.ts'
import { POST as postCoachBriefing } from '../app/api/v1/coach/briefing/route.ts'
import { POST as postAcademy } from '../app/api/v1/academy/development/route.ts'
import { POST as postStudioCompose } from '../app/api/v1/studio/compose/route.ts'
import { GET as getStudioReplay } from '../app/api/v1/studio/replay/route.ts'
import { POST as postDirectorModel } from '../app/api/v1/director/model/route.ts'
import { GET as getDirectorDecisions, POST as postDirectorDecision, PATCH as patchDirectorDecision, DELETE as deleteDirectorDecision } from '../app/api/v1/director/decisions/route.ts'
import { POST as postMotionField } from '../app/api/v1/motionfield/evaluate/route.ts'
import { GET as getPlayerDossier } from '../app/api/v1/players/dossier/route.ts'
import { GET as getEnterpriseAudit, POST as postEnterpriseAudit } from '../app/api/v1/enterprise/audit/route.ts'
import { POST as postVisionSearch } from '../app/api/v1/vision/search/route.ts'
import { GET as getMedical } from '../app/api/v1/medical/restricted/route.ts'

test('v1 API routes enforce fail-closed rights, billing freeze 501, and SimProto v1 contract', async () => {
  const home = await getHome().then((r) => r.json())
  assert.equal(home.navigation.length, 13)
  assert.equal(home.providers.length, 9)

  // Media fail-closed negative control
  const denied = await getStreams(new Request('http://127.0.0.1:3210/api/v1/media/streams?streamId=unknown-pirated'))
  assert.equal(denied.status, 403)
  const deniedBody = await denied.json()
  assert.equal('playbackUrl' in deniedBody, false)

  // Billing freeze gate
  const ent = await getEntitlements().then((r) => r.json())
  assert.equal(ent.billingEnabled, false)
  assert.equal(ent.selfServiceUpgradeAllowed, false)
  const purchase = await postEntitlements()
  assert.equal(purchase.status, 501)

  // Sim session contract
  const sim = await getSimSession().then((r) => r.json())
  assert.equal(sim.proto, 'standread.simproto/1')
  assert.equal(sim.tickHz, 60)
  assert.equal(sim.unrealClient.version, '5.8.3')
  assert.equal(sim.m22NativeParityGate, 'UNRESOLVED')
  assert.equal(sim.supportedRulesVersions.length, 3)

  // Scouting shortlist & trailer fail-closed rights
  const shortlist = await getShortlist().then((r) => r.json())
  assert.equal(shortlist.medicalDomainIncluded, false)
  assert.equal(shortlist.passportCategories, 14)

  const noDeriv = await postTrailer(new Request('http://127.0.0.1:3210/api/v1/scouting/trailers', {
    method: 'POST',
    body: JSON.stringify({
      playerId: 'sr-plr-1', position: 'GK', product: 'SHOWCASE_REEL',
      clips: [{ clipId: 'c1', rightsGranted: true, derivativeTrailerAllowed: false, durationS: 140 }],
    }),
  }))
  assert.equal(noDeriv.status, 403)

  const balancedNoLim = await postTrailer(new Request('http://127.0.0.1:3210/api/v1/scouting/trailers', {
    method: 'POST',
    body: JSON.stringify({
      playerId: 'sr-plr-1', position: 'CB', product: 'BALANCED_SCOUTING_REEL',
      clips: [{ clipId: 'c1', rightsGranted: true, derivativeTrailerAllowed: true, durationS: 140, isUnsuccessful: false }],
    }),
  }))
  assert.equal(balancedNoLim.status, 422)

  // TacticalMind metadata & infeasible squad check
  const tMeta = await getTacticalMeta().then((r) => r.json())
  assert.equal(tMeta.strategies.length, 10)
  assert.equal(tMeta.m22NativeParityGate, 'UNRESOLVED')

  const badSquad = await postTactical(new Request('http://127.0.0.1:3210/api/v1/tacticalmind/optimize', {
    method: 'POST',
    body: JSON.stringify({
      formation: '4-3-3', strategy: 'opposition_specific', topK: 3,
      squad: Array.from({ length: 11 }, (_, i) => ({ playerId: `p${i}`, available: i !== 0, eligible: true, positions: ['CM'] })),
    }),
  }))
  assert.equal(badSquad.status, 422)

  // Restricted medical domain fails closed
  const medNoBasis = await getMedical(new Request('http://127.0.0.1:3210/api/v1/medical/restricted'))
  assert.equal(medNoBasis.status, 403)
  const medWrongRole = await getMedical(new Request('http://127.0.0.1:3210/api/v1/medical/restricted', {
    headers: { 'x-standread-lawful-basis': 'explicit-consent', 'x-standread-role': 'scout' },
  }))
  assert.equal(medWrongRole.status, 403)

  // Dynamic predictive scenario: baseline diff, 10-man disadvantage, stale 409 guard
  const scOk = await postScenario(new Request('http://127.0.0.1:3210/api/v1/tacticalmind/scenario', {
    method: 'POST',
    body: JSON.stringify({
      scenarioId: 'scn-1', revision: 2, latestAppliedRevision: 1, stage: 'provisional', venue: 'home',
      lineupIndices: { attack: 85, defense: 80, midfield: 77, pressing: 78, matchupEdge: 70 },
      baseline: { winProb: 0.42, drawProb: 0.30, lossProb: 0.28, projectedXg: 1.42, projectedXga: 1.21 },
    }),
  }))
  assert.equal(scOk.status, 200)
  const scBody = await scOk.json()
  assert.ok(Math.abs(scBody.winProb + scBody.drawProb + scBody.lossProb - 1.0) < 1e-5)
  assert.equal(scBody.visualizationMode, 'TACTICAL_SIMULATION')
  assert.ok(scBody.baselineDiff && typeof scBody.baselineDiff.deltaWinPp === 'number')

  const scTen = await postScenario(new Request('http://127.0.0.1:3210/api/v1/tacticalmind/scenario', {
    method: 'POST',
    body: JSON.stringify({
      scenarioId: 'scn-1', revision: 3, latestAppliedRevision: 2, stage: 'provisional', venue: 'home',
      activePlayersCount: 10,
      lineupIndices: { attack: 85, defense: 80, midfield: 77, pressing: 78, matchupEdge: 70 },
    }),
  }))
  const scTenBody = await scTen.json()
  assert.ok(scTenBody.projectedXga > scBody.projectedXga)
  assert.ok(scTenBody.winProb < scBody.winProb)

  const scStale = await postScenario(new Request('http://127.0.0.1:3210/api/v1/tacticalmind/scenario', {
    method: 'POST',
    body: JSON.stringify({
      scenarioId: 'scn-1', revision: 1, latestAppliedRevision: 3, stage: 'provisional', venue: 'away',
      lineupIndices: { attack: 75, defense: 75, midfield: 75, pressing: 75 },
    }),
  }))
  assert.equal(scStale.status, 409)

  // Live Python-backed TacticalMind HiGHS MILP solver + Monte Carlo
  const solveRes = await postTacticalSolve(new Request('http://127.0.0.1:3210/api/v1/tacticalmind/solve', {
    method: 'POST',
    body: JSON.stringify({ formation: '4-3-3', strategy: 'high_pressing', topK: 3, opponentStrength: 70 }),
  }))
  assert.equal(solveRes.status, 200)
  const solveBody = await solveRes.json()
  assert.equal(solveBody.solver, 'scipy-highs-milp')
  assert.equal(solveBody.dataProvenance, 'SYNTHETIC_LAB_FIXTURE')
  assert.equal(solveBody.solutions.length, 3)
  const xiPlayerSets = new Set(solveBody.solutions.map((sol: { assignments: Array<{ playerId: string }> }) =>
    sol.assignments.map((a) => a.playerId).sort().join(','),
  ))
  assert.equal(xiPlayerSets.size, 3, 'Top-3 MILP solutions must differ by >=1 distinct player (not slot permutations)')
  for (const sol of solveBody.solutions) {
    const sim = sol.simulation
    assert.ok(Math.abs(sim.winProb + sim.drawProb + sim.lossProb - 1.0) < 1e-4)
  }

  const solveBadSchema = await postTacticalSolve(new Request('http://127.0.0.1:3210/api/v1/tacticalmind/solve', {
    method: 'POST',
    body: JSON.stringify({ formation: '1-1-8', strategy: 'high_pressing' }),
  }))
  assert.equal(solveBadSchema.status, 400)

  const solveInfeasible = await postTacticalSolve(new Request('http://127.0.0.1:3210/api/v1/tacticalmind/solve', {
    method: 'POST',
    body: JSON.stringify({
      formation: '4-3-3', strategy: 'best_overall', topK: 3,
      squad: [{ player_id: 'only-one', age: 22, positions: ['CM'], available: true, eligible: true }],
    }),
  }))
  assert.equal(solveInfeasible.status, 422)

  // Live Python-backed Scouting formula-traced evaluator
  const evalRes = await postScoutingEvaluate(new Request('http://127.0.0.1:3210/api/v1/scouting/evaluate', {
    method: 'POST',
    body: JSON.stringify({ position: 'CB', preferredFoot: 'Left', requireSufficientEvidence: false }),
  }))
  assert.equal(evalRes.status, 200)
  const evalBody = await evalRes.json()
  assert.equal(evalBody.dataProvenance, 'SYNTHETIC_LAB_FIXTURE')
  assert.equal(evalBody.formulaVersion, 'standread-pos-eval-v1')
  assert.ok(evalBody.ranked.length >= 2)
  assert.ok(evalBody.ranked.some((r: { insufficientEvidence: boolean }) => r.insufficientEvidence))
  const first = evalBody.ranked[0]
  const contribSum = Object.values(first.contributions as Record<string, number>).reduce((a, b) => a + b, 0)
  assert.ok(Math.abs(contribSum - first.rating) < 0.05)

  const evalBad = await postScoutingEvaluate(new Request('http://127.0.0.1:3210/api/v1/scouting/evaluate', {
    method: 'POST',
    body: JSON.stringify({ position: 'SWEEPER' }),
  }))
  assert.equal(evalBad.status, 400)

  // Live Python-backed PvP Matchups
  const muRes = await postTacticalMatchups(new Request('http://127.0.0.1:3210/api/v1/tacticalmind/matchups', {
    method: 'POST',
    body: JSON.stringify({
      formation: '4-3-3', venue: 'home', opponentStrength: 70,
      xiIds: solveBody.solutions[0].assignments.map((a: { playerId: string }) => a.playerId),
    }),
  }))
  assert.equal(muRes.status, 200)
  const muBody = await muRes.json()
  assert.equal(muBody.matchups.length, 7)
  assert.equal(muBody.playerDuels.length, 11)
  for (const pd of muBody.playerDuels) {
    assert.ok(pd.attacking.oneVOneDribble >= 0 && pd.attacking.oneVOneDribble <= 1)
    assert.ok(pd.defensive.tackleSuccess >= 0 && pd.defensive.tackleSuccess <= 1)
  }

  // Scenario save / list / delete persistence
  const saveRes = await postSaveScenario(new Request('http://127.0.0.1:3210/api/v1/tacticalmind/scenarios', {
    method: 'POST',
    body: JSON.stringify({
      label: 'Unit Test XI', formation: '4-3-3', venue: 'home', mode: 'pre_match',
      activePlayersCount: 11, opponentStrength: 70,
      xiIds: solveBody.solutions[0].assignments.map((a: { playerId: string }) => a.playerId),
      winProb: 0.48, drawProb: 0.28, lossProb: 0.24, projectedXg: 1.5, projectedXga: 1.0,
    }),
  }))
  assert.equal(saveRes.status, 201)
  const saveBody = await saveRes.json()
  const listRes = await getSavedScenarios()
  assert.equal(listRes.status, 200)
  const listBody = await listRes.json()
  assert.ok(listBody.scenarios.some((s: { id: string }) => s.id === saveBody.scenario.id))
  const delRes = await deleteSavedScenario(new Request(`http://127.0.0.1:3210/api/v1/tacticalmind/scenarios?id=${saveBody.scenario.id}`, { method: 'DELETE' }))
  assert.equal(delRes.status, 200)

  // Live Python-backed Elo & Dixon-Coles Forecast + zero-leakage holdout
  const fcRes = await postForecast(new Request('http://127.0.0.1:3210/api/v1/intelligence/forecast', {
    method: 'POST',
    body: JSON.stringify({ homeTeam: 'Northbridge Lab', awayTeam: 'Harbour City Lab', venue: 'home', rho: -0.04 }),
  }))
  assert.equal(fcRes.status, 200)
  const fcBody = await fcRes.json()
  assert.equal(fcBody.calibrationHoldout.temporalLeakageVerified, true)
  assert.equal(fcBody.dixonColesPrediction.scorelineMatrix.length, 5)
  assert.ok(Math.abs(fcBody.eloPrediction.winProb + fcBody.eloPrediction.drawProb + fcBody.eloPrediction.lossProb - 1.0) < 1e-4)

  // Live Python-backed Tactical Hypothesis Desk
  const hypRes = await postHypothesis(new Request('http://127.0.0.1:3210/api/v1/intelligence/hypothesis', {
    method: 'POST',
    body: JSON.stringify({ questionType: 'formation_shift', fromFormation: '4-3-3', toFormation: '3-5-2', venue: 'away', opponentStrength: 78 }),
  }))
  assert.equal(hypRes.status, 200)
  const hypBody = await hypRes.json()
  assert.ok(hypBody.observations.length > 0)
  assert.ok(hypBody.assumptions.length > 0)
  assert.ok(hypBody.counterarguments.length > 0)
  assert.equal(hypBody.simulationResults.visualizationMode, 'TACTICAL_SIMULATION')

  // Sporting Director valuation uncertainty, amortization, shadow squad & committee audit log
  const dirRes = await postDirectorModel(new Request('http://127.0.0.1:3210/api/v1/director/model', {
    method: 'POST',
    body: JSON.stringify({ targetPlayerId: 'sr-sc-cb-1', proposedFeeGbp: 4_000_000, weeklyWageGbp: 25_000, contractYears: 4, transferBudgetGbp: 5_000_000, annualWageCapGbp: 1_500_000 }),
  }))
  assert.equal(dirRes.status, 200)
  const dirBody = await dirRes.json()
  assert.equal(dirBody.shadowSquad.length, 8)
  const band = dirBody.acquisitionModel.target.valuationBand
  assert.ok(band.lowGbp < band.midGbp && band.midGbp < band.highGbp)
  assert.equal(dirBody.acquisitionModel.valuationType, 'MODEL_DERIVED_ESTIMATE_NOT_OBSERVED_MARKET_FACT')
  assert.equal(dirBody.acquisitionModel.withinBudget, true)

  const decCreate = await postDirectorDecision(new Request('http://127.0.0.1:3210/api/v1/director/decisions', {
    method: 'POST',
    body: JSON.stringify({ playerId: 'sr-sc-cb-1', name: 'K. Mensah-Addo', position: 'CB', proposedFeeGbp: 4_000_000, annualBookCostGbp: 2_300_000 }),
  }))
  assert.equal(decCreate.status, 201)
  const decBody = await decCreate.json()
  const decPatch = await patchDirectorDecision(new Request('http://127.0.0.1:3210/api/v1/director/decisions', {
    method: 'PATCH',
    body: JSON.stringify({ id: decBody.decision.id, status: 'COMMITTEE_APPROVED' }),
  }))
  assert.equal(decPatch.status, 200)
  const decPatchBody = await decPatch.json()
  assert.equal(decPatchBody.decision.auditTrail.length, 2)
  assert.equal((await getDirectorDecisions()).status, 200)
  assert.equal((await deleteDirectorDecision(new Request(`http://127.0.0.1:3210/api/v1/director/decisions?id=${decBody.decision.id}`, { method: 'DELETE' }))).status, 200)

  // MotionField fail-closed governance + PyTorch contact/skate metrics
  const mfOk = await postMotionField(new Request('http://127.0.0.1:3210/api/v1/motionfield/evaluate', {
    method: 'POST',
    body: JSON.stringify({ provenance: 'MEASURED_MOCAP', commercialAnimationLicense: true, athleteConsentRecorded: true, split: 'train', contactNoiseCm: 2.1 }),
  }))
  assert.equal(mfOk.status, 200)
  const mfOkBody = await mfOk.json()
  assert.equal(mfOkBody.passes5cmGate, true)

  const mfNoConsent = await postMotionField(new Request('http://127.0.0.1:3210/api/v1/motionfield/evaluate', {
    method: 'POST',
    body: JSON.stringify({ provenance: 'MEASURED_MOCAP', commercialAnimationLicense: true, athleteConsentRecorded: false, split: 'train' }),
  }))
  assert.equal(mfNoConsent.status, 403)

  const mfContam = await postMotionField(new Request('http://127.0.0.1:3210/api/v1/motionfield/evaluate', {
    method: 'POST',
    body: JSON.stringify({ provenance: 'SYNTHETIC', commercialAnimationLicense: false, athleteConsentRecorded: false, split: 'test' }),
  }))
  assert.equal(mfContam.status, 422)

  // 14-category Player Passport & Comparison Radar
  const dosOk = await getPlayerDossier(new Request('http://127.0.0.1:3210/api/v1/players/dossier?playerId=sr-sc-cb-1&compareWith=sr-sc-cb-2'))
  assert.equal(dosOk.status, 200)
  const dosBody = await dosOk.json()
  assert.equal(dosBody.passportCategoriesCount, 14)
  assert.equal(dosBody.clinicalMedicalAccess, 'QUARANTINED_HTTP_403')
  assert.ok(dosBody.comparison && typeof dosBody.comparison.ratingDelta === 'number')
  const dosMissing = await getPlayerDossier(new Request('http://127.0.0.1:3210/api/v1/players/dossier?playerId=does-not-exist'))
  assert.equal(dosMissing.status, 404)

  // Enterprise 9-provider registry, tenant isolation & RBAC audit log
  const entGet = await getEnterpriseAudit()
  assert.equal(entGet.status, 200)
  const entGetBody = await entGet.json()
  assert.equal(entGetBody.providers.length, 9)
  assert.equal(entGetBody.platformGates.m22NativeParityGate, 'UNRESOLVED')

  const entCross = await postEnterpriseAudit(new Request('http://127.0.0.1:3210/api/v1/enterprise/audit', {
    method: 'POST',
    body: JSON.stringify({ actorTenantId: 'club-a', resourceTenantId: 'club-b', role: 'sporting-director', resource: 'director_finance' }),
  }))
  assert.equal(entCross.status, 403)
  const entMed = await postEnterpriseAudit(new Request('http://127.0.0.1:3210/api/v1/enterprise/audit', {
    method: 'POST',
    body: JSON.stringify({ actorTenantId: 'club-a', resourceTenantId: 'club-a', role: 'scout', resource: 'clinical_medical', lawfulBasis: 'explicit-consent' }),
  }))
  assert.equal(entMed.status, 403)
  const entAllow = await postEnterpriseAudit(new Request('http://127.0.0.1:3210/api/v1/enterprise/audit', {
    method: 'POST',
    body: JSON.stringify({ actorTenantId: 'club-a', resourceTenantId: 'club-a', role: 'sporting-director', resource: 'director_finance' }),
  }))
  assert.equal(entAllow.status, 200)

  // Video-event sync alignment & fail-closed semantic action search
  const visOk = await postVisionSearch(new Request('http://127.0.0.1:3210/api/v1/vision/search', {
    method: 'POST',
    body: JSON.stringify({ query: 'progressive pass', simulatedDriftMs: 180 }),
  }))
  assert.equal(visOk.status, 200)
  const visBody = await visOk.json()
  assert.equal(visBody.syncTelemetry.passes1sP95Gate, true)
  assert.ok(visBody.rightsBlockedCount >= 2)
  assert.ok(visBody.results.every((r: { rightsGranted: boolean }) => r.rightsGranted === true))

  const visHighJitter = await postVisionSearch(new Request('http://127.0.0.1:3210/api/v1/vision/search', {
    method: 'POST',
    body: JSON.stringify({ query: 'progressive pass', simulatedDriftMs: 1800 }),
  }))
  const visHighBody = await visHighJitter.json()
  assert.equal(visHighBody.syncTelemetry.passes1sP95Gate, false)

  // STANDREAD Coach opposition briefing + A15 regression gates
  const coachOk = await postCoachBriefing(new Request('http://127.0.0.1:3210/api/v1/coach/briefing', {
    method: 'POST',
    body: JSON.stringify({
      opponentName: 'Harbour City Lab', opponentFormation: '4-3-3',
      pressingIntensity: 0.80, highLineHeight: 0.78, setPieceThreat: 0.50,
      formation: '4-3-3', venue: 'home',
    }),
  }))
  assert.equal(coachOk.status, 200)
  const coachBody = await coachOk.json()
  assert.equal(coachBody.selectedStrategy, 'counterattacking')
  assert.equal(coachBody.setPiecePlan.length, 6)
  assert.equal(coachBody.briefingScript.length, 6)
  assert.equal(coachBody.totalScriptDurationSec, 180)
  const coachBad = await postCoachBriefing(new Request('http://127.0.0.1:3210/api/v1/coach/briefing', {
    method: 'POST',
    body: JSON.stringify({ highLineHeight: 2.5 }),
  }))
  assert.equal(coachBad.status, 400)

  // A15 regression assertions
  const dosBadCompare = await getPlayerDossier(new Request('http://127.0.0.1:3210/api/v1/players/dossier?playerId=sr-sc-cb-1&compareWith=does-not-exist'))
  assert.equal(dosBadCompare.status, 404)
  const dosEmptyId = await getPlayerDossier(new Request('http://127.0.0.1:3210/api/v1/players/dossier?playerId=%20%20'))
  assert.equal(dosEmptyId.status, 400)

  const muDup = await postTacticalMatchups(new Request('http://127.0.0.1:3210/api/v1/tacticalmind/matchups', {
    method: 'POST',
    body: JSON.stringify({ formation: '4-3-3', venue: 'home', opponentStrength: 70, xiIds: Array(11).fill('sr-lab-gk-1') }),
  }))
  assert.equal(muDup.status, 400)
  const muUnknown = await postTacticalMatchups(new Request('http://127.0.0.1:3210/api/v1/tacticalmind/matchups', {
    method: 'POST',
    body: JSON.stringify({
      formation: '4-3-3', venue: 'home', opponentStrength: 70,
      xiIds: [...solveBody.solutions[0].assignments.slice(0, 10).map((a: { playerId: string }) => a.playerId), 'unknown-id-xyz'],
    }),
  }))
  assert.equal(muUnknown.status, 400)

  const dirUnknown = await postDirectorModel(new Request('http://127.0.0.1:3210/api/v1/director/model', {
    method: 'POST',
    body: JSON.stringify({ targetPlayerId: 'unknown-target-xyz' }),
  }))
  assert.equal(dirUnknown.status, 404)

  const decRejCreate = await postDirectorDecision(new Request('http://127.0.0.1:3210/api/v1/director/decisions', {
    method: 'POST',
    body: JSON.stringify({ playerId: 'sr-sc-cb-1', name: 'Test Rej', position: 'CB', proposedFeeGbp: 2_000_000, annualBookCostGbp: 1_000_000 }),
  }))
  const decRejBody = await decRejCreate.json()
  assert.equal((await patchDirectorDecision(new Request('http://127.0.0.1:3210/api/v1/director/decisions', {
    method: 'PATCH', body: JSON.stringify({ id: decRejBody.decision.id, status: 'REJECTED' }),
  }))).status, 200)
  assert.equal((await patchDirectorDecision(new Request('http://127.0.0.1:3210/api/v1/director/decisions', {
    method: 'PATCH', body: JSON.stringify({ id: decRejBody.decision.id, status: 'COMMITTEE_APPROVED' }),
  }))).status, 409)
  assert.equal((await deleteDirectorDecision(new Request(`http://127.0.0.1:3210/api/v1/director/decisions?id=${decRejBody.decision.id}`, { method: 'DELETE' }))).status, 200)

  const entBlank = await postEnterpriseAudit(new Request('http://127.0.0.1:3210/api/v1/enterprise/audit', {
    method: 'POST',
    body: JSON.stringify({ actorId: '  ', actorTenantId: '  ', resourceTenantId: '  ', role: 'club-medical-officer', resource: 'clinical_medical', lawfulBasis: 'explicit-consent' }),
  }))
  assert.equal(entBlank.status, 400)

  const scBadSimplex = await postSaveScenario(new Request('http://127.0.0.1:3210/api/v1/tacticalmind/scenarios', {
    method: 'POST',
    body: JSON.stringify({
      label: 'Bad Simplex', formation: '4-3-3', venue: 'home', mode: 'pre_match',
      activePlayersCount: 11, opponentStrength: 70,
      xiIds: solveBody.solutions[0].assignments.map((a: { playerId: string }) => a.playerId),
      winProb: 1, drawProb: 1, lossProb: 1, projectedXg: 1.5, projectedXga: 1.0,
    }),
  }))
  assert.equal(scBadSimplex.status, 400)

  // STANDREAD Academy longitudinal development API
  const acadOk = await postAcademy(new Request('http://127.0.0.1:3210/api/v1/academy/development', {
    method: 'POST',
    body: JSON.stringify({ maxAge: 23, horizonSeasons: 3 }),
  }))
  assert.equal(acadOk.status, 200)
  const acadBody = await acadOk.json()
  assert.equal(acadBody.clinicalMedicalAccess, 'QUARANTINED_HTTP_403')
  assert.ok(acadBody.summary.totalProspects >= 5)
  assert.ok(acadBody.prospects.every((p: { age: number }) => p.age <= 23))
  const acadBad = await postAcademy(new Request('http://127.0.0.1:3210/api/v1/academy/development', {
    method: 'POST',
    body: JSON.stringify({ maxAge: 40 }),
  }))
  assert.equal(acadBad.status, 400)

  // STANDREAD Studio trailer composer (EDL + fail-closed 403) and Replay inspector (V1/V3 parity)
  const studioOk = await postStudioCompose(new Request('http://127.0.0.1:3210/api/v1/studio/compose', {
    method: 'POST',
    body: JSON.stringify({ playerId: 'sr-sc-cb-1', product: 'BALANCED_SCOUTING_REEL', visualizationMode: 'ORIGINAL_FOOTAGE' }),
  }))
  assert.equal(studioOk.status, 200)
  const studioBody = await studioOk.json()
  assert.equal(studioBody.allowed, true)
  assert.equal(studioBody.ffmpegEdl.renderStatus, 'EDL_READY_FFMPEG_NOT_INSTALLED')
  assert.equal(studioBody.ffmpegEdl.videoOutputUrl, null)
  assert.equal(studioBody.includesLimitations, true)

  const studioDenied = await postStudioCompose(new Request('http://127.0.0.1:3210/api/v1/studio/compose', {
    method: 'POST',
    body: JSON.stringify({ playerId: 'sr-sc-cb-1', product: 'BALANCED_SCOUTING_REEL', visualizationMode: 'ORIGINAL_FOOTAGE', includeUnrightedProbe: true }),
  }))
  assert.equal(studioDenied.status, 403)
  const studioDeniedBody = await studioDenied.json()
  assert.equal(studioDeniedBody.allowed, false)
  assert.equal(studioDeniedBody.videoOutputUrl, null)

  // Regression guard: unlicensed probe must also fail closed with 403 under TACTICAL_SIMULATION + SHOWCASE_REEL
  const studioSimDenied = await postStudioCompose(new Request('http://127.0.0.1:3210/api/v1/studio/compose', {
    method: 'POST',
    body: JSON.stringify({ playerId: 'sr-sc-cb-1', product: 'SHOWCASE_REEL', visualizationMode: 'TACTICAL_SIMULATION', includeUnrightedProbe: true }),
  }))
  assert.equal(studioSimDenied.status, 403)

  const studioBad = await postStudioCompose(new Request('http://127.0.0.1:3210/api/v1/studio/compose', {
    method: 'POST',
    body: JSON.stringify({ product: 'INVALID_REEL' }),
  }))
  assert.equal(studioBad.status, 400)

  const repV1 = await getStudioReplay(new Request('http://127.0.0.1:3210/api/v1/studio/replay?mode=v1'))
  assert.equal(repV1.status, 200)
  const repV1Body = await repV1.json()
  assert.equal(repV1Body.parityVerified, true)
  assert.equal(repV1Body.m22GateStatus, 'UNRESOLVED_PRESERVED')
  assert.match(repV1Body.finalStateHash, /^[0-9a-f]{8}$/)

  const repV3 = await getStudioReplay(new Request('http://127.0.0.1:3210/api/v1/studio/replay?mode=v3'))
  assert.equal(repV3.status, 200)
  const repV3Body = await repV3.json()
  assert.equal(repV3Body.playerCount, 22)
  assert.equal(repV3Body.parityVerified, true)

  const repBad = await getStudioReplay(new Request('http://127.0.0.1:3210/api/v1/studio/replay?mode=invalid'))
  assert.equal(repBad.status, 400)
})

