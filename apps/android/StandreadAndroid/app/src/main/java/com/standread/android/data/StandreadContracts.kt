package com.standread.android.data

import org.json.JSONObject

data class PlaybackDecision(
    val allowed: Boolean,
    val status: Int,
    val streamId: String,
    val reason: String? = null,
    val playbackUrl: String? = null,
) {
    companion object {
        fun fromJson(raw: String): PlaybackDecision {
            val o = JSONObject(raw)
            return PlaybackDecision(
                allowed = o.getBoolean("allowed"),
                status = o.getInt("status"),
                streamId = o.getString("streamId"),
                reason = if (o.has("reason") && !o.isNull("reason")) o.getString("reason") else null,
                playbackUrl = if (o.has("playbackUrl") && !o.isNull("playbackUrl")) o.getString("playbackUrl") else null,
            )
        }
    }
}

data class EntitlementsState(
    val tier: String,
    val selfServiceUpgradeAllowed: Boolean,
    val billingEnabled: Boolean,
    val gateStatus: String,
) {
    companion object {
        fun fromJson(raw: String): EntitlementsState {
            val o = JSONObject(raw)
            return EntitlementsState(
                tier = o.getString("tier"),
                selfServiceUpgradeAllowed = o.getBoolean("selfServiceUpgradeAllowed"),
                billingEnabled = o.getBoolean("billingEnabled"),
                gateStatus = o.getString("gateStatus"),
            )
        }
    }
}

