package com.standread.android.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request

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
}
