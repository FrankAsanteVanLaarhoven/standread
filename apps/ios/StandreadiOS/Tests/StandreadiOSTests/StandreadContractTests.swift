import XCTest
@testable import StandreadiOS

final class StandreadContractTests: XCTestCase {
    func testPlaybackDecisionDenialDecodesWithoutURL() throws {
        let json = """
        {"allowed":false,"status":403,"streamId":"unauth","reason":"UNAUTHORIZED_BROADCAST_PROHIBITED"}
        """.data(using: .utf8)!
        let decoded = try JSONDecoder().decode(PlaybackDecision.self, from: json)
        XCTAssertFalse(decoded.allowed)
        XCTAssertEqual(decoded.status, 403)
        XCTAssertNil(decoded.playbackUrl)
    }

    func testEntitlementsBillingRemainsFrozen() throws {
        let json = """
        {"tier":"free","selfServiceUpgradeAllowed":false,"billingEnabled":false,"gateStatus":"FROZEN_PENDING_G10_G11_APPROVAL"}
        """.data(using: .utf8)!
        let ent = try JSONDecoder().decode(EntitlementsPayload.self, from: json)
        XCTAssertFalse(ent.billingEnabled)
        XCTAssertFalse(ent.selfServiceUpgradeAllowed)
    }
}

