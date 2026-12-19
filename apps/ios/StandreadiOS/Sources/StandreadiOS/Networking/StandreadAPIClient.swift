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

    private func getRawStatus(_ path: String, queryItems: [URLQueryItem] = []) async -> String {
        guard var components = URLComponents(url: baseURL.appendingPathComponent(path), resolvingAgainstBaseURL: false) else {
            return "Invalid URL"
        }
        if !queryItems.isEmpty { components.queryItems = queryItems }
        guard let url = components.url else {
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

    private func postJsonRaw(_ path: String, payload: [String: Any]) async throws -> (Int, Data) {
        guard let url = URLComponents(url: baseURL.appendingPathComponent(path), resolvingAgainstBaseURL: false)?.url else {
            throw StandreadAPIError.invalidURL
        }
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONSerialization.data(withJSONObject: payload)
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse else { throw StandreadAPIError.httpStatus(-1) }
        return (http.statusCode, data)
    }

    public func solveStartingXI(formation: String, strategy: String, topK: Int = 3, opponentStrength: Double = 70) async throws -> (Int, Data) {
        try await postJsonRaw("/api/v1/tacticalmind/solve", payload: [
            "formation": formation, "strategy": strategy, "topK": topK, "opponentStrength": opponentStrength,
        ])
    }

    public func evaluateScouting(position: String, preferredFoot: String? = nil, requireSufficientEvidence: Bool = false) async throws -> (Int, Data) {
        var payload: [String: Any] = ["position": position, "requireSufficientEvidence": requireSufficientEvidence]
        if let foot = preferredFoot { payload["preferredFoot"] = foot }
        return try await postJsonRaw("/api/v1/scouting/evaluate", payload: payload)
    }

    public func evaluateMatchups(formation: String, venue: String, opponentStrength: Double, xiIds: [String]) async throws -> (Int, Data) {
        try await postJsonRaw("/api/v1/tacticalmind/matchups", payload: [
            "formation": formation, "venue": venue, "opponentStrength": opponentStrength, "xiIds": xiIds,
        ])
    }

    public func runForecast(homeTeam: String, awayTeam: String, venue: String = "home", rho: Double = -0.04) async throws -> (Int, Data) {
        try await postJsonRaw("/api/v1/intelligence/forecast", payload: [
            "homeTeam": homeTeam, "awayTeam": awayTeam, "venue": venue, "rho": rho,
        ])
    }

    public func runHypothesis(questionType: String, fromFormation: String, toFormation: String, venue: String = "away", opponentStrength: Double = 78) async throws -> (Int, Data) {
        try await postJsonRaw("/api/v1/intelligence/hypothesis", payload: [
            "questionType": questionType, "fromFormation": fromFormation, "toFormation": toFormation, "venue": venue, "opponentStrength": opponentStrength,
        ])
    }

    public func modelAcquisition(targetPlayerId: String, proposedFeeGbp: Double, weeklyWageGbp: Double, contractYears: Int = 4) async throws -> (Int, Data) {
        try await postJsonRaw("/api/v1/director/model", payload: [
            "targetPlayerId": targetPlayerId, "proposedFeeGbp": proposedFeeGbp, "weeklyWageGbp": weeklyWageGbp, "contractYears": contractYears,
        ])
    }

    public func listCommitteeDecisions() async -> String {
        await getRawStatus("/api/v1/director/decisions")
    }

    public func evaluateMotionField(provenance: String = "MEASURED_MOCAP", commercialAnimationLicense: Bool = true, athleteConsentRecorded: Bool = true, split: String = "train") async throws -> (Int, Data) {
        try await postJsonRaw("/api/v1/motionfield/evaluate", payload: [
            "provenance": provenance, "commercialAnimationLicense": commercialAnimationLicense, "athleteConsentRecorded": athleteConsentRecorded, "split": split,
        ])
    }

    public func fetchPlayerDossier(playerId: String = "sr-sc-cb-1", compareWith: String? = nil) async -> String {
        var items = [URLQueryItem(name: "playerId", value: playerId)]
        if let compareWith, !compareWith.isEmpty {
            items.append(URLQueryItem(name: "compareWith", value: compareWith))
        }
        return await getRawStatus("/api/v1/players/dossier", queryItems: items)
    }

    public func probeEnterpriseAudit(actorTenantId: String, resourceTenantId: String, role: String, resource: String, lawfulBasis: String? = nil) async throws -> (Int, Data) {
        var payload: [String: Any] = [
            "actorTenantId": actorTenantId, "resourceTenantId": resourceTenantId, "role": role, "resource": resource,
        ]
        if let basis = lawfulBasis { payload["lawfulBasis"] = basis }
        return try await postJsonRaw("/api/v1/enterprise/audit", payload: payload)
    }

    public func searchVisionActions(query: String, simulatedDriftMs: Double = 180.0) async throws -> (Int, Data) {
        try await postJsonRaw("/api/v1/vision/search", payload: [
            "query": query, "simulatedDriftMs": simulatedDriftMs,
        ])
    }

    public func fetchCoachBriefing(
        opponentName: String,
        opponentFormation: String = "4-3-3",
        pressingIntensity: Double = 0.72,
        highLineHeight: Double = 0.70,
        setPieceThreat: Double = 0.58,
        formation: String = "4-3-3",
        venue: String = "home"
    ) async throws -> (Int, Data) {
        try await postJsonRaw("/api/v1/coach/briefing", payload: [
            "opponentName": opponentName,
            "opponentFormation": opponentFormation,
            "pressingIntensity": pressingIntensity,
            "highLineHeight": highLineHeight,
            "setPieceThreat": setPieceThreat,
            "formation": formation,
            "venue": venue,
        ])
    }

    public func fetchAcademyDevelopment(maxAge: Int = 23, position: String? = nil, horizonSeasons: Int = 3) async throws -> (Int, Data) {
        var payload: [String: Any] = ["maxAge": maxAge, "horizonSeasons": horizonSeasons]
        if let position { payload["position"] = position }
        return try await postJsonRaw("/api/v1/academy/development", payload: payload)
    }

    public func composeStudioTrailer(
        playerId: String? = nil,
        product: String = "BALANCED_SCOUTING_REEL",
        visualizationMode: String = "ORIGINAL_FOOTAGE",
        includeUnrightedProbe: Bool = false
    ) async throws -> (Int, Data) {
        var payload: [String: Any] = [
            "product": product,
            "visualizationMode": visualizationMode,
            "includeUnrightedProbe": includeUnrightedProbe,
        ]
        if let playerId { payload["playerId"] = playerId }
        return try await postJsonRaw("/api/v1/studio/compose", payload: payload)
    }

    public func fetchStudioReplay(mode: String = "v1") async throws -> (Int, Data) {
        var components = URLComponents(url: baseURL.appendingPathComponent("api/v1/studio/replay"), resolvingAgainstBaseURL: false)
        components?.queryItems = [URLQueryItem(name: "mode", value: mode)]
        guard let url = components?.url else { throw URLError(.badURL) }
        var req = URLRequest(url: url)
        req.httpMethod = "GET"
        let (data, response) = try await session.data(for: req)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        return (status, data)
    }
}
