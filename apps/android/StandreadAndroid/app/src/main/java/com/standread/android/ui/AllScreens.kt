package com.standread.android.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import com.standread.android.design.StandreadTokens
import com.standread.android.media.StandreadMedia3Player

@Composable
private fun ScreenCard(title: String, badge: String, detail: String) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(StandreadTokens.Colors.BgSurface, RoundedCornerShape(StandreadTokens.Radius.Md))
            .padding(StandreadTokens.Spacing.Md),
    ) {
        Text(badge.uppercase(), color = StandreadTokens.Colors.AccentPitch)
        Text(title, color = StandreadTokens.Colors.TextPrimary)
        Text(detail, color = StandreadTokens.Colors.TextSecondary)
    }
}

@Composable fun HomeScreen() = ScreenCard("Home", "Dashboard", "Bound to /api/v1/home (13 screens)")
@Composable fun MatchesScreen() = ScreenCard("Matches", "Live Fixtures", "Bound to /api/fixtures")
@Composable fun MatchCentreScreen() = ScreenCard("Match Centre", "Lineups & Events", "Bound to /api/match/{id} & /api/tactical/{fixtureId}")
@Composable fun IntelligenceScreen() = ScreenCard("Intelligence", "MODELLED", "Bound to /api/v1/forecasts (Elo/Poisson/Dixon-Coles)")
@Composable fun PlayersScreen() = ScreenCard("Players", "Scouting & DNA", "Bound to /api/entity/player/{id}")
@Composable fun WatchScreen() = Column { StandreadMedia3Player(null); ScreenCard("Watch", "Fail-Closed Live", "Bound to /api/v1/media/streams") }
@Composable fun CommunityScreen() = ScreenCard("Community", "Watch Parties", "Bound to /api/v1/rooms (sync <= 500ms)")
@Composable fun PlayScreen() = ScreenCard("Play", "UE 5.8.3 / SimProto v1", "Bound to /api/v1/sim/session")
@Composable fun CompetitionsScreen() = ScreenCard("Competitions", "Standread Arena", "Bound to /api/v1/competitions")
@Composable fun NotificationsScreen() = ScreenCard("Notifications", "FCM Alerts", "Bound to /api/v1/notifications")
@Composable fun ProfileScreen() = ScreenCard("Profile", "Identity", "Bound to /api/auth/*")
@Composable fun MembershipScreen() = ScreenCard("Membership", "Play Billing Gated", "Bound to /api/v1/entitlements (billing disabled)")
@Composable fun SettingsScreen() = ScreenCard("Settings", "Privacy & TalkBack", "Accessibility, GDPR, and security controls")

