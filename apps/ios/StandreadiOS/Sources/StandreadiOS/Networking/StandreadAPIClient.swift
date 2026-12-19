import Foundation

public enum StandreadAPIError: Error {
    case invalidURL
    case rightsDenied(reason: String)
    case billingDisabled
    case httpStatus(Int)
}

/// Shared native API client bound to OpenAPI 3.1 (/api/v1/* & /api/*).
public actor StandreadAPIClient {
    public let baseURL: URL
    private let session: URLSession
    private let decoder = JSONDecoder()

    public init(baseURL: URL = URL(string: "http://127.0.0.1:3210")!, session: URLSession = .shared) {
        self.baseURL = baseURL
        self.session = session
    }

    private func get<T: Decodable>(_ path: String, query: [URLQueryItem] = []) async throws -> T {
        guard var components = URLComponents(url: baseURL.appendingPathComponent(path), resolvingAgainstBaseURL: false) else {
            throw StandreadAPIError.invalidURL
        }
        if !query.isEmpty { components.queryItems = query }
        guard let url = components.url else { throw StandreadAPIError.invalidURL }
        let (data, response) = try await session.data(from: url)
        guard let http = response as? HTTPURLResponse else { throw StandreadAPIError.httpStatus(-1) }
        if http.statusCode == 403 {
            let denied = try? decoder.decode(PlaybackDecision.self, from: data)
            throw StandreadAPIError.rightsDenied(reason: denied?.reason ?? "FORBIDDEN")
        }
        if http.statusCode == 501 { throw StandreadAPIError.billingDisabled }
        guard (200...299).contains(http.statusCode) else { throw StandreadAPIError.httpStatus(http.statusCode) }
        return try decoder.decode(T.self, from: data)
    }

    private func getRawStatus(_ path: String) async -> String {
        guard let url = URLComponents(url: baseURL.appendingPathComponent(path), resolvingAgainstBaseURL: false)?.url else {
            return "Invalid URL"
        }
        do {
            let (data, response) = try await session.data(from: url)
            let code = (response as? HTTPURLResponse)?.statusCode ?? -1
            return "HTTP \(code) (\(data.count) bytes)"
        } catch {
            return "Offline — connect backend at 127.0.0.1:3210"
        }
    }

    public func fetchHome() async throws -> HomePayload { try await get("/api/v1/home") }
    public func fetchForecasts(fixtureId: String? = nil) async throws -> ForecastPayload {
        let q = fixtureId.map { [URLQueryItem(name: "fixtureId", value: $0)] } ?? []
        return try await get("/api/v1/forecasts", query: q)
    }
    public func fetchStreams() async throws -> StreamsResponse { try await get("/api/v1/media/streams") }
    public func requestPlayback(streamId: String, territory: String) async throws -> PlaybackDecision {
        try await get("/api/v1/media/streams", query: [
            URLQueryItem(name: "streamId", value: streamId),
            URLQueryItem(name: "territory", value: territory),
        ])
    }
    public func fetchRooms() async throws -> RoomsResponse { try await get("/api/v1/rooms") }
    public func fetchCompetitions() async throws -> CompetitionsPayload { try await get("/api/v1/competitions") }
    public func fetchNotifications() async throws -> NotificationsPayload { try await get("/api/v1/notifications") }
    public func fetchEntitlements() async throws -> EntitlementsPayload { try await get("/api/v1/entitlements") }
    public func fetchSimSession() async throws -> SimSessionPayload { try await get("/api/v1/sim/session") }
    public func fetchFixturesRaw() async -> String { await getRawStatus("/api/fixtures") }
    public func fetchMatchRaw(id: String = "latest") async -> String { await getRawStatus("/api/match/\(id)") }
    public func fetchPlayerRaw(id: String = "featured") async -> String { await getRawStatus("/api/entity/player/\(id)") }
    public func fetchStatusRaw() async -> String { await getRawStatus("/api/status") }
    public func fetchAuthSessionRaw() async -> String { await getRawStatus("/api/auth/get-session") }
}
