package com.standread.android

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import com.standread.android.data.StandreadApiClient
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
    val navController = rememberNavController()
    val client = remember { StandreadApiClient() }
    val backStack by navController.currentBackStackEntryAsState()
    val currentRoute = backStack?.destination?.route

    val tabs = listOf(
        "home" to "Home",
        "matches" to "Matches",
        "intelligence" to "Intel",
        "watch" to "Watch",
        "more" to "More",
    )

    val colors = darkColorScheme(
        background = StandreadTokens.Colors.BgCanvas,
        surface = StandreadTokens.Colors.BgSurface,
        primary = StandreadTokens.Colors.AccentPitch,
    )

    MaterialTheme(colorScheme = colors) {
        Scaffold(
            containerColor = StandreadTokens.Colors.BgCanvas,
            bottomBar = {
                NavigationBar(containerColor = StandreadTokens.Colors.BgSurface) {
                    tabs.forEach { (route, label) ->
                        NavigationBarItem(
                            selected = currentRoute == route,
                            onClick = { navController.navigate(route) { launchSingleTop = true } },
                            icon = {},
                            label = { Text(label) },
                        )
                    }
                }
            },
        ) { innerPadding ->
            NavHost(
                navController = navController,
                startDestination = "home",
                modifier = Modifier.padding(innerPadding),
            ) {
                composable("home") { HomeScreen(client) }
                composable("matches") { MatchesScreen(client) }
                composable("match_centre") { MatchCentreScreen(client) }
                composable("intelligence") { IntelligenceScreen(client) }
                composable("players") { PlayersScreen(client) }
                composable("watch") { WatchScreen(client) }
                composable("community") { CommunityScreen(client) }
                composable("play") { PlayScreen(client) }
                composable("competitions") { CompetitionsScreen(client) }
                composable("notifications") { NotificationsScreen(client) }
                composable("profile") { ProfileScreen(client) }
                composable("membership") { MembershipScreen(client) }
                composable("settings") { SettingsScreen(client) }
                composable("more") { MoreMenuScreen(navController) }
            }
        }
    }
}
