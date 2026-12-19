# STANDREAD NEXT — G0 Live Media & Watch-Party Architecture (Standread Live)

**Status:** `[PROPOSED]` — Zero live video ingest, streaming, WebRTC, or watch-party backend infrastructure exists in the repository today `[VERIFIED]`. Only unused `TWITCH_CLIENT_ID` / `TWITCH_CLIENT_SECRET` keys in `.env.example` and an intelligence-only `/api/multiview` route exist.

---

## 1. Non-Negotiable Legal & Rights Boundary

- **Broadcast rights ≠ Football-data rights.** Commercial data licenses (Opta, Sportmonks, TheSportsDB) **never** authorize retransmitting protected match video (Sky Sports, TNT Sports, Premier League, UEFA, etc.).
- **First lawful implementation (G8):** Support **only**:
  1. Original creator streams (commentary, tactical breakdowns, studio shows, community watch-alongs **without** unauthorized match video).
  2. Authorized/licensed demonstration footage or Standread's own UE5/gameplay streams.
  3. Synchronized virtual tactical pitch + live stats + voice/video fan commentary rooms.
- **Fail-closed enforcement:** If a stream lacks a valid signed rights record, fails territory check, or fails entitlement check, playback MUST return `403`/deny and deliver zero manifest URLs or decryption keys.

---

## 2. Media Architecture Diagram

```mermaid
flowchart LR
  subgraph Ingest["Ingest Sources"]
    Creator["Creator (OBS / Mobile)\nRTMPS / SRT / WHIP"]
    AuthFeed["Authorized / Licensed\nMatch Feed (Future)"]
    GameFeed["Standread Play\nUE5 Spectator Stream"]
  end

  subgraph Control["Rights & Entitlement Plane (Fail-Closed)"]
    AuthZ["Auth + Territory (GeoIP)\n+ Entitlement Check"]
    Sign["Short-Lived Signed\nPlayback Tokens (JWT)"]
  end

  subgraph Dist["Media Distribution"]
    IVS["AWS IVS Low-Latency\n(LL-HLS ~2-5s Fan-Out)"]
    RTC["WebRTC SFU (IVS Real-Time /\nLiveKit) <500ms Co-Host"]
    S3["S3 + CDN\nRights-Controlled VOD/Replay"]
  end

  subgraph Sync["Real-Time Sync Plane"]
    WS["WebSocket Gateway\n(Redis Pub/Sub)"]
    Clock["Authoritative Room Clock\n+ Football Event Overlays"]
    Mod["Moderated Chat + Polls\n+ Reports/Takedown"]
  end

  subgraph Clients["Clients"]
    Web["Next.js Web (HLS.js/IVS)"]
    iOS["iOS (AVPlayer / IVS SDK)"]
    And["Android (Media3 / IVS SDK)"]
  end

  Creator & AuthFeed & GameFeed --> AuthZ
  AuthZ --> Sign
  AuthZ --> IVS & RTC & S3
  IVS & RTC & S3 --> Web & iOS & And
  WS --> Clock & Mod
  Clock & Mod --> Web & iOS & And
```

---

## 3. Streaming Technology Evaluation

| Option | Latency | Strengths | Weaknesses / Cost Driver | Best Role in Standread |
| --- | --- | --- | --- | --- |
| **AWS IVS (Low-Latency)** | ~2–5 s | Managed ingest, transcoding, geo/token playback auth, scales to large audiences, official Web/iOS/Android SDKs. | Per-hour ingest + per-GB/viewer-hour egress cost (confirm current AWS pricing before launch). | **Primary broadcast fan-out** for creator channels & authorized feeds. |
| **WebRTC SFU (LiveKit or AWS IVS Real-Time Stages)** | <500 ms | Interactive co-hosting, guest call-ins, small private watch-party video tiles. | Higher cost per participant-minute at massive scale; TURN server ops if self-hosted LiveKit. | **Co-hosting & watch-party audio/video rooms** (<=25–50 active speakers). |
| **Self-hosted MediaSoup / FFmpeg LL-HLS** | ~2–4 s (LL-HLS) | Lower raw compute unit cost at steady scale; full control. | Heavy SRE/autoscaling/CDN/DRM operational burden; `ffmpeg` not yet installed on dev host. | **Deferred** until egress scale justifies migration from managed IVS. |

**Recommendation (`[PROPOSED]`):** Prototype G8 with **AWS IVS Low-Latency** (or local dev mock HLS via `ffmpeg` + Docker MediaMTX for $0 offline CI!) paired with **LiveKit** (self-hosted in Docker for dev, managed optional in prod) for co-host/watch-party rooms.

---

## 4. Synchronized Watch-Party & Event Overlay Design

- **Target KPI:** `p95` inter-viewer playback/event offset **`<= 500 ms`** across participants in the same room.
- **Mechanism:**
  - Server broadcasts monotonic `roomClockMs` + active `mediaTimeMs` + `eventSeq` over WebSocket (backed by Redis Pub/Sub).
  - Clients read player `getLatency()` / current presentation timestamp (`EXT-X-PROGRAM-DATE-TIME` / ID3 timed metadata injected at ingest) and apply gentle playback-rate nudging (`0.97x–1.03x`) or seek if drift exceeds threshold.
  - Football event overlays (goals, shots, tactical pitch sync, xG ticks) key off `eventTimestamp`, **never** raw arrival time, preventing spoiler leaks ahead of buffered video.

---

## 5. Required Operational Features & Moderation

- **Core features:** Multiview (2–4 authorized feeds), fan audio/video commentary switching, private/public room invitations (opaque signed invite codes with expiry/revocation), co-hosting request/approve flow, interactive polls, virtual tactical room (synchronized 2D/3D pitch).
- **Safety & moderation (mandatory before public creator streams):** Rate-limited WebSocket chat, profanity/spam filter hooks, mute/kick/ban/slow-mode controls, instant stream kill-switch for rights violations, user reporting & audit log retained for compliance.
- **Rights-controlled replay:** Clip/VOD generation automatically inherits parent stream's territory & expiry TTL; expired rights revoke signed URLs immediately.

