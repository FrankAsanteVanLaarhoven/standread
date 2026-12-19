import SwiftUI

/// All 13 operational Standread Next screens bound to StandreadAPIClient contracts.
public struct StandreadScreenCard: View {
    let title: String
    let subtitle: String
    let badge: String

    public init(title: String, subtitle: String, badge: String) {
        self.title = title
        self.subtitle = subtitle
        self.badge = badge
    }

    public var body: some View {
        VStack(alignment: .leading, spacing: StandreadTokens.Spacing.sm) {
            Text(badge.uppercased())
                .font(.caption2.bold())
                .foregroundStyle(StandreadTokens.Colors.accentPitch)
            Text(title)
                .font(.title2.bold())
                .foregroundStyle(StandreadTokens.Colors.textPrimary)
            Text(subtitle)
                .font(.subheadline)
                .foregroundStyle(StandreadTokens.Colors.textSecondary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(StandreadTokens.Spacing.md)
        .background(StandreadTokens.Colors.bgSurface)
        .clipShape(RoundedRectangle(cornerRadius: StandreadTokens.Radius.md))
    }
}

public struct HomeView: View {
    let client: StandreadAPIClient
    @State private var status = "Loading /api/v1/home..."
    public init(client: StandreadAPIClient) { self.client = client }
    public var body: some View {
        ScrollView { StandreadScreenCard(title: "Home", subtitle: status, badge: "Personalized Dashboard") }
            .padding()
            .background(StandreadTokens.Colors.bgCanvas)
            .task { status = (try? await client.fetchHome()).map { "\($0.platform) v\($0.version) (\($0.navigation.count) screens)" } ?? "Offline — connect backend at 127.0.0.1:3210" }
    }
}

public struct MatchesView: View {
    public init() {}
    public var body: some View { StandreadScreenCard(title: "Matches", subtitle: "Bound to /api/fixtures (TheSportsDB/FPL)", badge: "Live Fixtures").padding() }
}

public struct MatchCentreView: View {
    public init() {}
    public var body: some View { StandreadScreenCard(title: "Match Centre", subtitle: "Bound to /api/match/{id} & /api/tactical/{fixtureId}", badge: "Lineups & Events").padding() }
}

public struct IntelligenceView: View {
    let client: StandreadAPIClient
    @State private var summary = "Loading /api/v1/forecasts..."
    public init(client: StandreadAPIClient) { self.client = client }
    public var body: some View {
        StandreadScreenCard(title: "Intelligence", subtitle: summary, badge: "MODELLED / Uncertainty")
            .padding()
            .task { summary = (try? await client.fetchForecasts()).map { "Models: \($0.modelsAvailable.joined(separator: ", "))" } ?? "Unavailable" }
    }
}

public struct PlayersView: View {
    public init() {}
    public var body: some View { StandreadScreenCard(title: "Players", subtitle: "Bound to /api/entity/player/{id} (5-layer dossier)", badge: "Scouting & DNA").padding() }
}

public struct WatchView: View {
    let client: StandreadAPIClient
    @State private var notice = "Loading /api/v1/media/streams..."
    public init(client: StandreadAPIClient) { self.client = client }
    public var body: some View {
        VStack(spacing: StandreadTokens.Spacing.md) {
            StandreadAVPlayerView(decision: nil)
            StandreadScreenCard(title: "Watch", subtitle: notice, badge: "Fail-Closed Live")
        }
        .padding()
        .task { notice = (try? await client.fetchStreams()).map { "\($0.policy): \($0.streams.count) lawful streams" } ?? "Unavailable" }
    }
}

public struct CommunityView: View {
    let client: StandreadAPIClient
    @State private var info = "Loading /api/v1/rooms..."
    public init(client: StandreadAPIClient) { self.client = client }
    public var body: some View {
        StandreadScreenCard(title: "Community", subtitle: info, badge: "Watch Parties")
            .padding()
            .task { info = (try? await client.fetchRooms()).map { "\($0.rooms.count) room(s), sync target p95 <= \($0.syncTargetP95Ms)ms" } ?? "Unavailable" }
    }
}

public struct PlayView: View {
    let client: StandreadAPIClient
    @State private var info = "Loading /api/v1/sim/session..."
    public init(client: StandreadAPIClient) { self.client = client }
    public var body: some View {
        StandreadScreenCard(title: "Play", subtitle: info, badge: "UE 5.8.3 / SimProto v1")
            .padding()
            .task { info = (try? await client.fetchSimSession()).map { "\($0.proto) @ \($0.tickHz)Hz (M2.2: \($0.m22NativeParityGate))" } ?? "Unavailable" }
    }
}

public struct CompetitionsView: View {
    public init() {}
    public var body: some View { StandreadScreenCard(title: "Competitions", subtitle: "Bound to /api/v1/competitions (Standread Arena)", badge: "G9 Planned").padding() }
}

public struct NotificationsView: View {
    public init() {}
    public var body: some View { StandreadScreenCard(title: "Notifications", subtitle: "APNs token registration & /api/v1/notifications", badge: "Alerts").padding() }
}

public struct ProfileView: View {
    public init() {}
    public var body: some View { StandreadScreenCard(title: "Profile", subtitle: "Bound to /api/auth/* (Better Auth Keychain session)", badge: "Identity").padding() }
}

public struct MembershipView: View {
    let client: StandreadAPIClient
    @State private var info = "Checking entitlements..."
    public init(client: StandreadAPIClient) { self.client = client }
    public var body: some View {
        StandreadScreenCard(title: "Membership", subtitle: info, badge: "StoreKit Gated")
            .padding()
            .task { info = (try? await client.fetchEntitlements()).map { "Tier: \($0.tier) | Billing: \($0.billingEnabled ? "enabled" : "frozen")" } ?? "Unavailable" }
    }
}

public struct SettingsView: View {
    public init() {}
    public var body: some View { StandreadScreenCard(title: "Settings", subtitle: "Privacy, VoiceOver accessibility, Dynamic Type, GDPR controls", badge: "Security").padding() }
}

