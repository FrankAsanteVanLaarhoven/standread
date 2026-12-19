import SwiftUI

public struct StandreadRootView: View {
    private let client = StandreadAPIClient()

    public init() {}

    public var body: some View {
        TabView {
            HomeView(client: client).tabItem { Label("Home", systemImage: "house") }
            MatchesView(client: client).tabItem { Label("Matches", systemImage: "sportscourt") }
            IntelligenceView(client: client).tabItem { Label("Intel", systemImage: "chart.xyaxis.line") }
            WatchView(client: client).tabItem { Label("Watch", systemImage: "play.tv") }
            NavigationStack {
                List {
                    NavigationLink("Match Centre") { MatchCentreView(client: client) }
                    NavigationLink("Players") { PlayersView(client: client) }
                    NavigationLink("Community") { CommunityView(client: client) }
                    NavigationLink("Play") { PlayView(client: client) }
                    NavigationLink("Competitions") { CompetitionsView(client: client) }
                    NavigationLink("Notifications") { NotificationsView(client: client) }
                    NavigationLink("Profile") { ProfileView(client: client) }
                    NavigationLink("Membership") { MembershipView(client: client) }
                    NavigationLink("Settings") { SettingsView(client: client) }
                }
                .navigationTitle("Standread")
            }
            .tabItem { Label("More", systemImage: "square.grid.2x2") }
        }
        .preferredColorScheme(.dark)
        .tint(StandreadTokens.Colors.accentPitch)
    }
}

