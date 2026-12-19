import AVKit
import SwiftUI

/// Rights-gated AVPlayer wrapper. Refuses to instantiate playback without an authorized decision.
public struct StandreadAVPlayerView: View {
    public let decision: PlaybackDecision?

    public init(decision: PlaybackDecision?) {
        self.decision = decision
    }

    public var body: some View {
        if let decision, decision.allowed, let raw = decision.playbackUrl, let url = URL(string: raw) {
            VideoPlayer(player: AVPlayer(url: url))
        } else {
            VStack(spacing: StandreadTokens.Spacing.sm) {
                Image(systemName: "lock.shield")
                    .font(.largeTitle)
                    .foregroundStyle(StandreadTokens.Colors.accentDanger)
                Text("Playback Locked (Fail-Closed Rights)")
                    .font(.headline)
                    .foregroundStyle(StandreadTokens.Colors.textPrimary)
                Text(decision?.reason ?? "No authorized ingest feed configured.")
                    .font(.caption)
                    .foregroundStyle(StandreadTokens.Colors.textSecondary)
            }
            .frame(maxWidth: .infinity, minHeight: 200)
            .background(StandreadTokens.Colors.bgSurface)
            .clipShape(RoundedRectangle(cornerRadius: StandreadTokens.Radius.md))
        }
    }
}

