# STANDREAD NEXT — G0 Data Provider Procurement & Architecture

**Audit Date:** 2026-12-19  
**Current Codebase Reality (`[VERIFIED]`):** Only **TheSportsDB** (`lib/server/providers/thesportsdb.ts`, free public test key `"123"`, explicitly data-only / zero broadcast rights), **FPL** (`app/api/fpl/{bootstrap-static,fixtures}/route.ts`), and **RSS** (`lib/server/providers/rss.ts`) exist on `main`. The separately requested feed/crawler branch cited in PR #2 is **missing** from GitHub and this workstation.

> **Honesty Rule:** Publicly published pricing below comes from public web lookup on 2026-12-19. Every non-public enterprise quote, redistribution clause, caching limit, and ML training right is explicitly marked **`[REQUIRES DIRECT VENDOR CONFIRMATION]`** before procurement.

---

## 1. Verified Public Procurement Matrix

| Provider | Role | Public Pricing Signal (Verify Before Signing) | Event Granularity | Spatial Tracking | Commercial Display / Redistribution / ML Rights |
| --- | --- | --- | --- | --- | --- |
| **Stats Perform — Opta & Opta Vision** | Premium strategic target | Custom enterprise quote only; no public pricing, no self-serve free tier (`[REQUIRES DIRECT VENDOR CONFIRMATION]`). | Industry-leading human-annotated events, xG, line-breaking passes. | **Opta Vision:** multi-angle optical player/ball/skeletal tracking + posture. | Strictly scoped by vertical (media vs betting vs team) & league. Redistribution & ML training rights `[REQUIRES DIRECT VENDOR CONFIRMATION]`. |
| **Sportmonks Football API** | **Recommended initial commercial candidate** | Self-serve, month-to-month: Starter ~€29/mo (5 leagues, 2,000 calls/hr/entity), Growth ~€99/mo (30 leagues, 2,500 calls/hr), Pro ~€249/mo (120 leagues, 3,000 calls/hr); 14-day trial; Enterprise custom. *(Verify current EUR pricing on sportmonks.com.)* | Live scores, fixtures, standings, lineups, formations, player stats, xG, Pressure Index, predictions across 2,200+ leagues. | No full 25 Hz optical tracking. | Standard plans allow display in **your own app**; raw API reselling/sublicensing prohibited without B2B Enterprise agreement. Caching & ML training rights `[REQUIRES DIRECT VENDOR CONFIRMATION]`. |
| **StatsBomb (Open Data + Commercial)** | Research, event modelling & historical xG | Open Data on GitHub is free for research/public use with attribution (check exact repo license per competition). Commercial GraphQL Live Data API is custom quote `[REQUIRES DIRECT VENDOR CONFIRMATION]`. | Deep event data, proprietary xG/xT, StatsBomb 360 freeze-frames (visible players on key events). | Freeze-frames (360), not continuous full-match tracking. | Open Data license must be audited for commercial product inclusion vs internal research; commercial redistribution & ML training `[REQUIRES DIRECT VENDOR CONFIRMATION]`. |
| **SkillCorner** | Spatial tracking & physical intelligence | B2B custom licensing `[REQUIRES DIRECT VENDOR CONFIRMATION]`. Select open sample datasets exist (e.g., A-League/PySport). | Dynamic events + physical aggregates (sprints, HSR, distances). | **Broadcast computer-vision tracking** (22-player + ball coords, plus 3D body pose products). | Commercial redistribution, consumer display, and MotionField/game-animation derivative rights `[REQUIRES DIRECT VENDOR CONFIRMATION]`. |
| **Football-data.org** | Lightweight European backup / prototype | Free €0 (10 req/min, 12 major comps, delayed scores); Livescores €12/mo; Deep Data €29/mo (30 req/min); ML Pack Light €29/mo (10 seasons); Standard €49/mo (30 comps); Advanced €99/mo (50 comps); Pro €199/mo (100 comps); Odds/Stats add-ons +€15/mo each. | Fixtures, tables, lineups, scorers, cards, basic match stats (add-on). | None. | Verify commercial app display, caching & ML rights `[REQUIRES DIRECT VENDOR CONFIRMATION]`. |
| **API-Football** | Broad low-cost global fixture coverage | Free $0 (100 req/day, all endpoints); Pro ~$16–$19/mo (7,500 req/day); Ultra ~$26/mo (75,000/day); Mega ~$36/mo (150,000/day). *(Verify direct vs RapidAPI billing.)* | 900–1,200+ leagues, fixtures, livescores, standings, player/team stats, injuries, transfers, odds, predictions. | None. | Verify redistribution, caching & ML training rights `[REQUIRES DIRECT VENDOR CONFIRMATION]`. |

**Cross-cutting unverified columns (confirm directly in vendor RFP before signing ANY agreement):**
- Exact live feed latency SLA (seconds from stadium event to webhook/API).
- Historical archive depth & retroactive correction delivery guarantees.
- Max caching TTL & cold-storage retention rights after contract termination.
- Explicit right to display derived metrics (e.g., Standread xG/valuation/forecasts) publicly vs behind paywall.
- Explicit right to train commercial ML/forecasting models (and MotionField animation models where applicable).

---

## 2. Recommended Procurement Phasing (`[PROPOSED]`)

1. **Immediate (G0–G1, $0):** Retain existing TheSportsDB/FPL/RSS adapters strictly labeled `INTEL` / single-provider `DERIVED`; use **StatsBomb Open Data** & **SkillCorner open samples** solely inside `experiments/` for research/schema validation (verify attribution/license terms).
2. **Phase 1 Commercial (G6 entry):** Procure **Sportmonks** Growth (~€99/mo) or Pro (~€249/mo) after confirming commercial display, caching, and ML clauses — covers live fixtures, standings, lineups, xG, and player stats without premature enterprise lock-in.
3. **Phase 2 Spatial & Enterprise (G6–G9, revenue/funding gated):** Request RFP quotes from **SkillCorner** (tracking/physical) and **Stats Perform Opta / Opta Vision** (premium events + optical tracking) once unit economics and legal review are approved.

---

## 3. Provider-Independent Adapter Architecture

Builds directly on existing `backend/src/nqfin/ingestion/` (`ADR-0009`) and `lib/server/providers/`:

```text
FootballProvider (canonical interface + schema validator + provenance envelope)
├── TheSportsDBAdapter       (exists on main — free/intel-only)
├── FPLAdapter               (exists on main — fantasy bootstrap/fixtures)
├── RSSNewsAdapter           (exists on main — news feed)
├── SportmonksAdapter        (planned — Phase 1 commercial)
├── StatsBombAdapter         (planned — open research / commercial)
├── SkillCornerAdapter       (planned — spatial tracking)
├── OptaAdapter              (planned — enterprise strategic)
├── FootballDataAdapter      (planned — European fallback)
└── APIFootballAdapter       (planned — broad coverage fallback)
```

### Mandatory Ingestion Contracts (All Adapters)
1. **Idempotence:** Upsert keyed by `(provider_id, external_entity_id, event_seq, payload_hash)`. Duplicate polls produce zero duplicate rows.
2. **Correction lineage:** Corrections **supersede** prior records via append-only revision log (matches `backend/ARCHITECTURE_STATUS.md` invariant); original observation retained for audit.
3. **Canonical identity resolution:** External IDs map into Standread namespaces via `entity_mentions` / `entity_resolutions` (`backend/src/nqfin/entities/registry.py`); never leak raw provider IDs as primary keys.
4. **Freshness & provenance envelope:** Every record carries `provider`, `observedAt`, `ingestedAt`, `ttlSeconds`, `licenseScope`, `dataClass` (`OBSERVED` | `DERIVED` | `MODELLED` | `SYNTHETIC`).
5. **Strict synthetic isolation:** Synthetic test/demo fixtures are tagged `SYNTHETIC` and rejected from production intelligence/forecasting training queries by invariant check.
6. **Zero unauthorized scraping:** Undocumented scraping endpoints or unauthorized broadcast extraction are prohibited.

