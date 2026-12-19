package com.standread.android.media

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import com.standread.android.data.PlaybackDecision
import com.standread.android.design.StandreadTokens

/** Rights-gated Media3 player wrapper. Never initializes playback without allowed=true decision. */
@Composable
fun StandreadMedia3Player(decision: PlaybackDecision?) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(StandreadTokens.Colors.BgSurface, RoundedCornerShape(StandreadTokens.Radius.Md))
            .padding(StandreadTokens.Spacing.Md),
    ) {
        if (decision != null && decision.allowed && !decision.playbackUrl.isNullOrBlank()) {
            Text("Media3 Ready: ${decision.streamId}", color = StandreadTokens.Colors.AccentPitch)
        } else {
            Text("Playback Locked (Fail-Closed Rights)", color = StandreadTokens.Colors.AccentDanger)
            Text(decision?.reason ?: "No authorized ingest feed configured.", color = StandreadTokens.Colors.TextSecondary)
        }
    }
}

