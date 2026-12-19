import Foundation

public struct HomePayload: Codable, Sendable {
    public let platform: String
    public let version: String
    public let provenance: String
    public let navigation: [String]
    public let surfaces: [String]
}

public struct ForecastPayload: Codable, Sendable {
    public let provenance: String
    public let fixtureId: String?
    public let modelsAvailable: [String]
    public let metricsReported: [String]
    public let note: String
}

public struct StreamSummary: Codable, Identifiable, Sendable {
    public var id: String { streamId }
    public let streamId: String
    public let title: String
    public let sourceType: String
    public let requiredTier: String
    public let playbackReady: Bool
}

public struct StreamsResponse: Codable, Sendable {
    public let policy: String
    public let notice: String
    public let streams: [StreamSummary]
}

public struct PlaybackDecision: Codable, Sendable {
    public let allowed: Bool
    public let status: Int
    public let streamId: String
    public let reason: String?
    public let playbackUrl: String?
}

public struct RoomSummary: Codable, Identifiable, Sendable {
    public var id: String { roomId }
    public let roomId: String
    public let title: String
    public let mode: String
    public let visibility: String
}

public struct RoomsResponse: Codable, Sendable {
    public let syncTargetP95Ms: Int
    public let wsEndpoint: String
    public let moderationEnabled: Bool
    public let rooms: [RoomSummary]
}

public struct EntitlementsPayload: Codable, Sendable {
    public let tier: String
    public let selfServiceUpgradeAllowed: Bool
    public let billingEnabled: Bool
    public let gateStatus: String
}

public struct SimSessionPayload: Codable, Sendable {
    public let proto: String
    public let wsEndpoint: String
    public let tickHz: Int
    public let authority: String
    public let supportedRulesVersions: [String]
    public let m22NativeParityGate: String
}

public struct NotificationsPayload: Codable, Sendable {
    public let channels: [String]
    public let categories: [String]
}

public struct CompetitionsPayload: Codable, Sendable {
    public let pillar: String
    public let status: String
}

