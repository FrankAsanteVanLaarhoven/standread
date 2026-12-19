# STANDREAD NEXT — G0 Native Mobile Architecture (iOS & Android)

**Status:** `[PROPOSED]` — Zero native mobile source files exist in the repository today `[VERIFIED]`.  
**Governance Reconciliation:** `public/images/standread/manifest.json` on `main` still specifies `"mobile": "Expo · React Native · iOS & Android"` `[VERIFIED]`. The revised Blueprint explicitly mandates **fully native SwiftUI (iOS) and Kotlin/Jetpack Compose (Android)** — `manifest.json` must be updated during G1.

---

## 1. Host Toolchain Readiness & Hardware Allocation (`[VERIFIED]`)

| Platform | Stack | Linux Workstation Status | Required Dev Machine / Action |
| --- | --- | --- | --- |
| **iOS** (`apps/ios/`) | Swift, SwiftUI, AVPlayer, Metal, APNs, StoreKit 2 | **Cannot build** (no Xcode, no Swift, no macOS SDK) | **MacBook** (macOS + Xcode + Apple Developer signing) |
| **Android** (`apps/android/`) | Kotlin, Jetpack Compose, Media3 (ExoPlayer), Vulkan, FCM, Play Billing (gated) | **Blocked** (Android SDK, Gradle, Kotlin absent; only OpenJDK `11.0.33.1`, AGP 8+ needs JDK 17+) | Install JDK 17+, Android SDK/NDK, Command-Line Tools on Linux workstation (after freeing disk!) or MacBook |

---

## 2. Shared Backend & Contract Layer

Both native apps are thin, idiomatic native clients sharing:
- **OpenAPI 3.1 generated models & clients** (`packages/contracts/openapi/` → `swift-openapi-generator` + `openapi-generator` Kotlin).
- **AsyncAPI / WebSocket schemas** for live scores, watch-party sync, moderated chat, and match clock.
- **Design tokens** (`packages/design-tokens/` → Style Dictionary → SwiftUI `Color`/`Font`/`Spacing` extensions + Compose `MaterialTheme` tokens).
- **Authentication & entitlements:** Better Auth session/token exchange (hardened OAuth/OIDC + PKCE + Keychain on iOS / EncryptedSharedPreferences+Keystore on Android). Zero self-service paid-tier escalation (preserves `lib/tier-authority.ts` invariant).
- **Payment gate:** StoreKit 2 and Google Play Billing remain **disabled / sandbox-only** until G10/G11 separate security, tax, and app-store compliance gates are approved.

---

## 3. Complete 13-Screen Navigation & Operational Backend Mapping

Every screen must bind to a live, versioned backend contract — zero dead tabs, placeholder dashboards, or fake production statistics.

| # | Screen | Primary Backend Contract | Current Backend Readiness (`main`) |
| --- | --- | --- | --- |
| 1 | **Home** | `/api/v1/home` (personalized feed) | Needs aggregation endpoint (fixtures + news exist) |
| 2 | **Matches** | `/api/fixtures` | Exists on `main` (TheSportsDB/FPL) |
| 3 | **Match Centre** | `/api/fixtures/:id`, `/api/match/:id`, `/api/tactical/:id` | Partial on `main` (no commercial live event feed) |
| 4 | **Intelligence** | `/api/v1/forecasts`, `/api/fixtures/:id/brief` | Brief exists; calibrated forecasting planned (G6) |
| 5 | **Players** | `/api/entity/player/:id`, `/api/entity-graph/...` | Partial on `main` (needs 5-layer player dossier) |
| 6 | **Watch (Live)** | `/api/v1/media/streams`, IVS/HLS token endpoint | Planned (G8 — fail-closed rights) |
| 7 | **Community** | `/api/v1/rooms`, WS chat/watch-party | Planned (G8) |
| 8 | **Play** | Gameplay launch/bridge (local packaged OR cloud stream) | Pending mobile delivery evaluation (§4) |
| 9 | **Competitions** | `/api/v1/competitions` | Planned (G9) |
| 10 | **Notifications** | APNs / FCM device token registration + preferences | Planned (G7) |
| 11 | **Profile** | `/api/auth/*`, `/account` equivalent | Exists on `main` |
| 12 | **Membership** | Entitlements read-only (purchase gated!) | Tier authority exists; billing gated |
| 13 | **Settings** | Privacy, GDPR export/delete, accessibility, security | Needs mobile contract & audit log |

---

## 4. Independent Mobile Gameplay Delivery Qualification (G7 Gate)

Do **NOT** assume the desktop UE 5.8.3 project can run inside SwiftUI/Compose. Run a measured benchmark spike before committing:

| Criterion | Option A: UE 5.8.3 Packaged Mobile Game | Option B: UE 5.8.3 Cloud Streaming (Pixel Streaming / WebRTC) |
| --- | --- | --- |
| **Input latency** | Lowest (local render; target `<= 80 ms`) | Network-bound (region RTT + encode/decode; hard on cellular) |
| **Visual fidelity** | Constrained (mobile Vulkan/Metal shader path, no full Lumen/Nanite) | Full desktop Lumen/Chaos Cloth fidelity |
| **Device thermals & battery** | High thermal throttling risk on older phones; 1.5–4 GB install size | Minimal device heat; tiny app footprint |
| **Unit economics** | Zero per-hour GPU cost | Recurring dedicated GPU cost per concurrent player (requires pricing model!) |
| **Offline practice** | Supported | Unsupported |
| **Recommended G7 spike** | Package minimal 5-player M1.3 slice on mid-tier Android + iPhone (measure FPS, °C, RAM, binary MB) | Measure RTT/bitrate/GPU $/user-hour in 1 region using RTX 4080 SUPER / cloud L4 test |

**Default working hypothesis (`[PROPOSED]`):** Ship native **Match Centre / Intelligence / Live / Community** first (fast, lightweight, low-cost); integrate Play via **either** a scoped mobile-optimized packaged vertical slice **or** gated cloud-stream rooms after the benchmark spike reports actual numbers.

---

## 5. Stability & Accessibility Requirements

- **Crash-free sessions target:** `>= 99.9%` during qualified beta (Crashlytics / Sentry / MetricKit).
- **Accessibility:** VoiceOver (iOS) / TalkBack (Android), Dynamic Type / font scaling, WCAG AA contrast on dark broadcast UI, reduced-motion respect, haptic feedback toggles.
- **Security:** TLS pinning where appropriate, zero embedded API keys, biometric re-auth option for account actions, privacy manifest (iOS `PrivacyInfo.xcprivacy`) and Google Play Data Safety declarations.

