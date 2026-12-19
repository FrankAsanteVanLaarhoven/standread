import SwiftUI

/// All 13 operational Standread Next SwiftUI screens wired to StandreadAPIClient via live .task calls.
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
    let client: StandreadAPIClient
    @State private var status = "Loading /api/fixtures..."
    public init(client: StandreadAPIClient) { self.client = client }
    public var body: some View {
        StandreadScreenCard(title: "Matches", subtitle: status, badge: "Live Fixtures")
            .padding()
            .task { status = await client.fetchFixturesRaw() }
    }
}

public struct MatchCentreView: View {
    let client: StandreadAPIClient
    @State private var status = "Loading /api/match/latest..."
    public init(client: StandreadAPIClient) { self.client = client }
    public var body: some View {
        StandreadScreenCard(title: "Match Centre", subtitle: status, badge: "Lineups & Events")
            .padding()
            .task { status = await client.fetchMatchRaw() }
    }
}

public struct IntelligenceView: View {
    let client: StandreadAPIClient
    @State private var summary = "Loading /api/v1/forecasts + /api/v1/coach/briefing..."
    public init(client: StandreadAPIClient) { self.client = client }
    public var body: some View {
        StandreadScreenCard(title: "Intelligence", subtitle: summary, badge: "MODELLED / Coach Prep")
            .padding()
            .task {
                let fc = (try? await client.fetchForecasts()).map { "Models: \($0.modelsAvailable.joined(separator: ", "))" } ?? "Forecasts unavailable"
                let coach = (try? await client.fetchCoachBriefing(opponentName: "Harbour City Lab")).map { "Coach HTTP \($0.0)" } ?? "Coach unavailable"
                summary = "\(fc) | \(coach)"
            }
    }
}

public struct PlayersView: View {
    let client: StandreadAPIClient
    @State private var status = "Loading /api/v1/players/dossier + /api/v1/academy/development..."
    public init(client: StandreadAPIClient) { self.client = client }
    public var body: some View {
        StandreadScreenCard(title: "Players", subtitle: status, badge: "Passport & Academy")
            .padding()
            .task {
                let dossier = await client.fetchPlayerDossier()
                let academy = (try? await client.fetchAcademyDevelopment()).map { "Academy HTTP \($0.0)" } ?? "Academy unavailable"
                status = "\(dossier) | \(academy)"
            }
    }
}

public struct WatchView: View {
    let client: StandreadAPIClient
    @State private var notice = "Loading /api/v1/media/streams + /api/v1/studio/compose..."
    public init(client: StandreadAPIClient) { self.client = client }
    public var body: some View {
        VStack(spacing: StandreadTokens.Spacing.md) {
            StandreadAVPlayerView(decision: nil)
            StandreadScreenCard(title: "Watch", subtitle: notice, badge: "Fail-Closed Live & Studio")
        }
        .padding()
        .task {
            let live = (try? await client.fetchStreams()).map { "\($0.policy): \($0.streams.count) lawful streams" } ?? "Streams unavailable"
            let studio = (try? await client.composeStudioTrailer()).map { "Studio EDL HTTP \($0.0)" } ?? "Studio unavailable"
            notice = "\(live) | \(studio)"
        }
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
    @State private var info = "Loading /api/v1/sim/session + /api/v1/studio/replay..."
    public init(client: StandreadAPIClient) { self.client = client }
    public var body: some View {
        StandreadScreenCard(title: "Play", subtitle: info, badge: "UE 5.8.3 / Replay Parity")
            .padding()
            .task {
                let sim = (try? await client.fetchSimSession()).map { "\($0.proto) @ \($0.tickHz)Hz (M2.2: \($0.m22NativeParityGate))" } ?? "Sim unavailable"
                let rep = (try? await client.fetchStudioReplay(mode: "v1")).map { "Replay v1 HTTP \($0.0)" } ?? "Replay unavailable"
                info = "\(sim) | \(rep)"
            }
    }
}

public struct CompetitionsView: View {
    let client: StandreadAPIClient
    @State private var info = "Loading /api/v1/competitions..."
    public init(client: StandreadAPIClient) { self.client = client }
    public var body: some View {
        StandreadScreenCard(title: "Competitions", subtitle: info, badge: "Standread Arena")
            .padding()
            .task { info = (try? await client.fetchCompetitions()).map { "\($0.pillar): \($0.status)" } ?? "Unavailable" }
    }
}

public struct NotificationsView: View {
    let client: StandreadAPIClient
    @State private var info = "Loading /api/v1/notifications..."
    public init(client: StandreadAPIClient) { self.client = client }
    public var body: some View {
        StandreadScreenCard(title: "Notifications", subtitle: info, badge: "APNs Alerts")
            .padding()
            .task { info = (try? await client.fetchNotifications()).map { "Channels: \($0.channels.joined(separator: ", "))" } ?? "Unavailable" }
    }
}

public struct ProfileView: View {
    let client: StandreadAPIClient
    @State private var info = "Loading /api/auth/get-session..."
    public init(client: StandreadAPIClient) { self.client = client }
    public var body: some View {
        StandreadScreenCard(title: "Profile", subtitle: info, badge: "Better Auth Identity")
            .padding()
            .task { info = await client.fetchAuthSessionRaw() }
    }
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
    let client: StandreadAPIClient
    @State private var info = "Checking /api/status..."
    public init(client: StandreadAPIClient) { self.client = client }
    public var body: some View {
        StandreadScreenCard(title: "Settings", subtitle: info, badge: "Privacy & Security")
            .padding()
            .task { info = await client.fetchStatusRaw() }
    }
}
