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
        val req = Request.Builder().url("$baseUrl$path").get().build()
        http.newCall(req).execute().use { resp ->
            resp.code to (resp.body?.string().orEmpty())
        }
    }

    suspend fun fetchHomeSummary(): String {
        val (code, body) = getRaw("/api/v1/home")
        return if (code in 200..299) body else "HTTP $code"
    }

    suspend fun requestPlayback(streamId: String, territory: String): PlaybackDecision {
        val (_, body) = getRaw("/api/v1/media/streams?streamId=$streamId&territory=$territory")
        return PlaybackDecision.fromJson(body)
    }

    suspend fun fetchEntitlements(): EntitlementsState {
        val (_, body) = getRaw("/api/v1/entitlements")
        return EntitlementsState.fromJson(body)
    }
}

