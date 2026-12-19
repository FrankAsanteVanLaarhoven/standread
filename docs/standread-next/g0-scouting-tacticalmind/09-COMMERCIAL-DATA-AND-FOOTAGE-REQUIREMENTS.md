# STANDREAD NEXT — Commercial Data & Video Footage Requirements

**Status:** `[COMMERCIAL_LICENSE_REQUIRED]` — Zero commercial data or broadcast video agreements are signed today. Standard developer/professional subscriptions do **NOT** automatically authorize automated video processing, derivative trailers, mobile playback, or commercial redistribution.

---

## 1. Prioritized Provider Matrix

| Provider | Proposed Role | Priority | Key Licensing Check Required Before Signing |
| --- | --- | --- | --- |
| **Hudl Wyscout** | **First commercial discussion:** historical video, tagged events, scouting & physical data across 1,000+ competitions | **Critical** | Standard Wyscout footage is delayed & restricted to internal professional use. Must negotiate explicit written rights for **automated CV processing, derivative 120–180 s trailers, storage/caching, commercial redistribution, and mobile playback**. |
| **Stats Perform / Opta (+ Opta Vision)** | Professional live events, advanced stats, optical tracking | **Critical** | Custom enterprise quote; separate display vs betting vs team vertical licensing & ML training rights. |
| **Direct Club Partnerships** | Exclusive training/match footage & emerging talent discovery (Africa, South America, Asia, North America) | **Critical** | Written athlete/club consent + territory & derivative trailer rights. |
| **League & Broadcaster Partnerships** | Authorized live & historical match video distribution | **Critical** | Territory-scoped DRM/token playback rights + kill-switch SLA. |
| **SkillCorner** | Broadcast computer-vision physical & positional tracking | **High** | Verify consumer display, derived evaluation & MotionField animation rights. |
| **StatsBomb** | Deep event data, xG/xT, 360 freeze-frames | **High** | Audit Open Data license per competition vs commercial GraphQL API. |
| **Sportmonks** | Fixtures, live scores, lineups, xG across 2,200+ leagues (initial low-cost commercial API) | **High** | Verify current EUR pricing (~€29–€249/mo public tiers), caching TTL & ML rights. |
| **SoccerNet** | CV benchmarking (action spotting, tracking, calibration, Re-ID) | **High (Research Only)** | Non-commercial research benchmark; **prohibit** commercial video redistribution. |
| **API-Football** | Affordable dev & supplementary global fixture coverage | **Medium** | Verify rate limits, caching & commercial app display terms. |

All 9 adapters are registered in `packages/provider-sdk/index.ts`; only TheSportsDB (`free-intel-only`, key `"123"`, zero broadcast rights) is active without commercial credentials, and all other 8 fail closed.

