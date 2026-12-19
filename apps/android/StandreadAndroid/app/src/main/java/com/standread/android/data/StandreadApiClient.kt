package com.standread.android.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject

/** Shared native Android API client bound to OpenAPI 3.1 (/api/v1/* & /api/*). */
class StandreadApiClient(
    private val baseUrl: String = "http://10.0.2.2:3210",
    private val http: OkHttpClient = OkHttpClient(),
) {
    suspend fun getRaw(path: String): Pair<Int, String> = withContext(Dispatchers.IO) {
        try {
            val req = Request.Builder().url("$baseUrl$path").get().build()
            http.newCall(req).execute().use { resp ->
                resp.code to (resp.body?.string().orEmpty())
            }
        } catch (e: Exception) {
            -1 to "Offline — connect backend at $baseUrl"
        }
    }

    private suspend fun statusLine(path: String): String {
        val (code, body) = getRaw(path)
        return if (code in 200..299) "HTTP $code (${body.length} bytes)" else body
    }

    suspend fun fetchHome(): String = statusLine("/api/v1/home")
    suspend fun fetchFixtures(): String = statusLine("/api/fixtures")
    suspend fun fetchMatch(id: String = "latest"): String = statusLine("/api/match/$id")
    suspend fun fetchForecasts(): String = statusLine("/api/v1/forecasts")
    suspend fun fetchPlayer(id: String = "featured"): String = statusLine("/api/entity/player/$id")
    suspend fun fetchStreams(): String = statusLine("/api/v1/media/streams")
    suspend fun fetchRooms(): String = statusLine("/api/v1/rooms")
    suspend fun fetchSimSession(): String = statusLine("/api/v1/sim/session")
    suspend fun fetchCompetitions(): String = statusLine("/api/v1/competitions")
    suspend fun fetchNotifications(): String = statusLine("/api/v1/notifications")
    suspend fun fetchAuthSession(): String = statusLine("/api/auth/get-session")
    suspend fun fetchStatus(): String = statusLine("/api/status")

    suspend fun requestPlayback(streamId: String, territory: String): PlaybackDecision {
        val (_, body) = getRaw("/api/v1/media/streams?streamId=$streamId&territory=$territory")
        return PlaybackDecision.fromJson(body)
    }

    suspend fun fetchEntitlements(): EntitlementsState {
        val (_, body) = getRaw("/api/v1/entitlements")
        return EntitlementsState.fromJson(body)
    }

    suspend fun postJson(path: String, jsonBody: String): Pair<Int, String> = withContext(Dispatchers.IO) {
        try {
            val body = jsonBody.toRequestBody("application/json; charset=utf-8".toMediaType())
            val req = Request.Builder().url("$baseUrl$path").post(body).build()
            http.newCall(req).execute().use { resp ->
                resp.code to (resp.body?.string().orEmpty())
            }
        } catch (e: Exception) {
            -1 to "Offline — connect backend at $baseUrl"
        }
    }

    suspend fun solveStartingXI(formation: String, strategy: String, topK: Int = 3, opponentStrength: Double = 70.0): Pair<Int, String> {
        val json = JSONObject().put("formation", formation).put("strategy", strategy).put("topK", topK).put("opponentStrength", opponentStrength)
        return postJson("/api/v1/tacticalmind/solve", json.toString())
    }

    suspend fun evaluateScouting(position: String, preferredFoot: String? = null, requireSufficientEvidence: Boolean = false): Pair<Int, String> {
        val json = JSONObject().put("position", position).put("requireSufficientEvidence", requireSufficientEvidence)
        if (preferredFoot != null) json.put("preferredFoot", preferredFoot)
        return postJson("/api/v1/scouting/evaluate", json.toString())
    }

    suspend fun evaluateMatchups(formation: String, venue: String, opponentStrength: Double, xiIds: List<String>): Pair<Int, String> {
        val json = JSONObject().put("formation", formation).put("venue", venue).put("opponentStrength", opponentStrength).put("xiIds", JSONArray(xiIds))
        return postJson("/api/v1/tacticalmind/matchups", json.toString())
    }

    suspend fun runForecast(homeTeam: String, awayTeam: String, venue: String = "home", rho: Double = -0.04): Pair<Int, String> {
        val json = JSONObject().put("homeTeam", homeTeam).put("awayTeam", awayTeam).put("venue", venue).put("rho", rho)
        return postJson("/api/v1/intelligence/forecast", json.toString())
    }

    suspend fun runHypothesis(questionType: String, fromFormation: String, toFormation: String, venue: String = "away", opponentStrength: Double = 78.0): Pair<Int, String> {
        val json = JSONObject().put("questionType", questionType).put("fromFormation", fromFormation).put("toFormation", toFormation).put("venue", venue).put("opponentStrength", opponentStrength)
        return postJson("/api/v1/intelligence/hypothesis", json.toString())
    }

    suspend fun modelAcquisition(targetPlayerId: String, proposedFeeGbp: Double, weeklyWageGbp: Double, contractYears: Int = 4): Pair<Int, String> {
        val json = JSONObject().put("targetPlayerId", targetPlayerId).put("proposedFeeGbp", proposedFeeGbp).put("weeklyWageGbp", weeklyWageGbp).put("contractYears", contractYears)
        return postJson("/api/v1/director/model", json.toString())
    }

    suspend fun listCommitteeDecisions(): String = statusLine("/api/v1/director/decisions")

    suspend fun evaluateMotionField(provenance: String = "MEASURED_MOCAP", commercialAnimationLicense: Boolean = true, athleteConsentRecorded: Boolean = true, split: String = "train"): Pair<Int, String> {
        val json = JSONObject().put("provenance", provenance).put("commercialAnimationLicense", commercialAnimationLicense).put("athleteConsentRecorded", athleteConsentRecorded).put("split", split)
        return postJson("/api/v1/motionfield/evaluate", json.toString())
    }

    suspend fun fetchPlayerDossier(playerId: String = "sr-sc-cb-1", compareWith: String? = null): String {
        val q = if (compareWith != null) "&compareWith=$compareWith" else ""
        return statusLine("/api/v1/players/dossier?playerId=$playerId$q")
    }

    suspend fun probeEnterpriseAudit(actorTenantId: String, resourceTenantId: String, role: String, resource: String, lawfulBasis: String? = null): Pair<Int, String> {
        val json = JSONObject().put("actorTenantId", actorTenantId).put("resourceTenantId", resourceTenantId).put("role", role).put("resource", resource)
        if (lawfulBasis != null) json.put("lawfulBasis", lawfulBasis)
        return postJson("/api/v1/enterprise/audit", json.toString())
    }

    suspend fun searchVisionActions(query: String, simulatedDriftMs: Double = 180.0): Pair<Int, String> {
        val json = JSONObject().put("query", query).put("simulatedDriftMs", simulatedDriftMs)
        return postJson("/api/v1/vision/search", json.toString())
    }

    suspend fun fetchCoachBriefing(
        opponentName: String,
        opponentFormation: String = "4-3-3",
        pressingIntensity: Double = 0.72,
        highLineHeight: Double = 0.70,
        setPieceThreat: Double = 0.58,
        formation: String = "4-3-3",
        venue: String = "home",
    ): Pair<Int, String> {
        val json = JSONObject()
            .put("opponentName", opponentName)
            .put("opponentFormation", opponentFormation)
            .put("pressingIntensity", pressingIntensity)
            .put("highLineHeight", highLineHeight)
            .put("setPieceThreat", setPieceThreat)
            .put("formation", formation)
            .put("venue", venue)
        return postJson("/api/v1/coach/briefing", json.toString())
    }

    suspend fun fetchAcademyDevelopment(maxAge: Int = 23, position: String? = null, horizonSeasons: Int = 3): Pair<Int, String> {
        val json = JSONObject().put("maxAge", maxAge).put("horizonSeasons", horizonSeasons)
        if (position != null) json.put("position", position)
        return postJson("/api/v1/academy/development", json.toString())
    }

    suspend fun composeStudioTrailer(
        playerId: String? = null,
        product: String = "BALANCED_SCOUTING_REEL",
        visualizationMode: String = "ORIGINAL_FOOTAGE",
        includeUnrightedProbe: Boolean = false
    ): Pair<Int, String> {
        val json = JSONObject()
            .put("product", product)
            .put("visualizationMode", visualizationMode)
            .put("includeUnrightedProbe", includeUnrightedProbe)
        if (playerId != null) json.put("playerId", playerId)
        return postJson("/api/v1/studio/compose", json.toString())
    }

    suspend fun fetchStudioReplay(mode: String = "v1"): Pair<Int, String> {
        return getRaw("/api/v1/studio/replay?mode=${java.net.URLEncoder.encode(mode, "UTF-8")}")
    }
}
