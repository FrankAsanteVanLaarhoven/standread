package com.standread.android

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import com.standread.android.design.StandreadTokens
import com.standread.android.ui.*

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent { StandreadAndroidApp() }
    }
}

@Composable
fun StandreadAndroidApp() {
    val colors = darkColorScheme(
        background = StandreadTokens.Colors.BgCanvas,
        surface = StandreadTokens.Colors.BgSurface,
        primary = StandreadTokens.Colors.AccentPitch,
    )
    MaterialTheme(colorScheme = colors) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .background(StandreadTokens.Colors.BgCanvas)
                .verticalScroll(rememberScrollState())
                .padding(StandreadTokens.Spacing.Md),
        ) {
            HomeScreen(); MatchesScreen(); MatchCentreScreen(); IntelligenceScreen()
            PlayersScreen(); WatchScreen(); CommunityScreen(); PlayScreen()
            CompetitionsScreen(); NotificationsScreen(); ProfileScreen()
            MembershipScreen(); SettingsScreen()
        }
    }
}

