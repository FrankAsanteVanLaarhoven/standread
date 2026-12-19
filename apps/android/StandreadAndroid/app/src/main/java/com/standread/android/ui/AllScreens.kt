package com.standread.android.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.navigation.NavController
import com.standread.android.data.StandreadApiClient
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

@Composable
private fun LiveScreen(title: String, badge: String, initial: String, loader: suspend () -> String) {
    var detail by remember { mutableStateOf(initial) }
    LaunchedEffect(title) { detail = loader() }
    Column(modifier = Modifier.padding(StandreadTokens.Spacing.Md)) {
        ScreenCard(title, badge, detail)
    }
}

@Composable fun HomeScreen(client: StandreadApiClient) = LiveScreen("Home", "Dashboard", "Loading /api/v1/home...") { client.fetchHome() }
@Composable fun MatchesScreen(client: StandreadApiClient) = LiveScreen("Matches", "Live Fixtures", "Loading /api/fixtures...") { client.fetchFixtures() }
@Composable fun MatchCentreScreen(client: StandreadApiClient) = LiveScreen("Match Centre", "Lineups & Events", "Loading /api/match/latest...") { client.fetchMatch() }
@Composable fun IntelligenceScreen(client: StandreadApiClient) = LiveScreen("Intelligence", "MODELLED / Coach Prep", "Loading /api/v1/forecasts + /api/v1/coach/briefing...") {
    val fc = client.fetchForecasts()
    val (code, _) = client.fetchCoachBriefing("Harbour City Lab")
    "$fc | Coach HTTP $code"
}
@Composable fun PlayersScreen(client: StandreadApiClient) = LiveScreen("Players", "Passport & Academy", "Loading /api/v1/players/dossier + /api/v1/academy/development...") {
    val dossier = client.fetchPlayerDossier()
    val (code, _) = client.fetchAcademyDevelopment()
    "$dossier | Academy HTTP $code"
}
@Composable fun WatchScreen(client: StandreadApiClient) {
    var status by remember { mutableStateOf("Loading /api/v1/media/streams + /api/v1/studio/compose...") }
    LaunchedEffect("watch") {
        val live = client.fetchStreams()
        val (code, _) = client.composeStudioTrailer()
        status = "$live | Studio EDL HTTP $code"
    }
    Column(modifier = Modifier.padding(StandreadTokens.Spacing.Md), verticalArrangement = Arrangement.spacedBy(StandreadTokens.Spacing.Md)) {
        StandreadMedia3Player(null)
        ScreenCard("Watch", "Fail-Closed Live & Studio", status)
    }
}
@Composable fun CommunityScreen(client: StandreadApiClient) = LiveScreen("Community", "Watch Parties", "Loading /api/v1/rooms...") { client.fetchRooms() }
@Composable fun PlayScreen(client: StandreadApiClient) = LiveScreen("Play", "UE 5.8.3 / Replay Parity", "Loading /api/v1/sim/session + /api/v1/studio/replay...") {
    val sim = client.fetchSimSession()
    val (code, _) = client.fetchStudioReplay("v1")
    "$sim | Replay v1 HTTP $code"
}
@Composable fun CompetitionsScreen(client: StandreadApiClient) = LiveScreen("Competitions", "Standread Arena", "Loading /api/v1/competitions...") { client.fetchCompetitions() }
@Composable fun NotificationsScreen(client: StandreadApiClient) = LiveScreen("Notifications", "FCM Alerts", "Loading /api/v1/notifications...") { client.fetchNotifications() }
@Composable fun ProfileScreen(client: StandreadApiClient) = LiveScreen("Profile", "Better Auth Identity", "Loading /api/auth/get-session...") { client.fetchAuthSession() }
@Composable fun MembershipScreen(client: StandreadApiClient) = LiveScreen("Membership", "Play Billing Gated", "Checking /api/v1/entitlements...") {
    runCatching { client.fetchEntitlements() }.map { "Tier: ${it.tier} | Billing: ${if (it.billingEnabled) "enabled" else "frozen"}" }.getOrElse { "Offline" }
}
@Composable fun SettingsScreen(client: StandreadApiClient) = LiveScreen("Settings", "Privacy & TalkBack", "Checking /api/status...") { client.fetchStatus() }

@Composable
fun MoreMenuScreen(navController: NavController) {
    val entries = listOf(
        "match_centre" to "Match Centre",
        "players" to "Players",
        "community" to "Community",
        "play" to "Play (UE 5.8.3)",
        "competitions" to "Competitions",
        "notifications" to "Notifications",
        "profile" to "Profile",
        "membership" to "Membership",
        "settings" to "Settings",
    )
    Column(
        modifier = Modifier
            .verticalScroll(rememberScrollState())
            .padding(StandreadTokens.Spacing.Md),
        verticalArrangement = Arrangement.spacedBy(StandreadTokens.Spacing.Sm),
    ) {
        entries.forEach { (route, label) ->
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(StandreadTokens.Colors.BgSurface, RoundedCornerShape(StandreadTokens.Radius.Sm))
                    .clickable { navController.navigate(route) }
                    .padding(StandreadTokens.Spacing.Md),
            ) {
                Text(label, color = StandreadTokens.Colors.TextPrimary)
            }
        }
    }
}
