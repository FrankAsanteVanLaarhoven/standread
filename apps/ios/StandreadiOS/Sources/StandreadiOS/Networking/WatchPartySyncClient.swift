import Foundation

/// Synchronized watch-party WebSocket client enforcing fail-closed rights_revoked teardown.
public final class WatchPartySyncClient: ObservableObject {
    @Published public var lastClockOffsetMs: Int = 0
    @Published public var rightsRevokedReason: String?
    @Published public var messages: [String] = []
    private var task: URLSessionWebSocketTask?

    public init() {}

    public func connect(to url: URL) {
        disconnect()
        let ws = URLSession.shared.webSocketTask(with: url)
        self.task = ws
        ws.resume()
        receiveNext()
    }

    public func sendChat(author: String, text: String) {
        let payload: [String: Any] = ["type": "chat", "author": author, "text": text]
        guard let data = try? JSONSerialization.data(withJSONObject: payload),
              let str = String(data: data, encoding: .utf8) else { return }
        task?.send(.string(str)) { _ in }
    }

    public func disconnect() {
        task?.cancel(with: .normalClosure, reason: nil)
        task = nil
    }

    private func receiveNext() {
        task?.receive { [weak self] result in
            guard let self else { return }
            if case let .success(.string(text)) = result,
               let data = text.data(using: .utf8),
               let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
                DispatchQueue.main.async {
                    if let type = obj["type"] as? String {
                        if type == "rights_revoked" {
                            self.rightsRevokedReason = obj["reason"] as? String ?? "RIGHTS_REVOKED"
                            self.disconnect()
                            return
                        } else if type == "chat_message", let msg = obj["text"] as? String {
                            self.messages.append(msg)
                        } else if type == "clock_sync", let serverMs = obj["roomClockMs"] as? Int {
                            let localMs = Int(Date().timeIntervalSince1970 * 1000)
                            self.lastClockOffsetMs = localMs - serverMs
                        }
                    }
                }
            }
            self.receiveNext()
        }
    }
}

