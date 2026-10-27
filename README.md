# Standread Enterprise Edition

**Feel the game. Read the game. Command the pitch.**

Standread Enterprise is an elite football intelligence workspace, club operations platform, and high-fidelity tactical simulation system. Engineered for sporting directors, head performance analysts, data science units, tactical scouts, and broadcast institutions, Standread delivers real-time match state analysis, spatial simulation, OpenRouter-driven intelligence synthesis, and institutional-grade governance.

Standread operates on an unyielding principle of evidentiary integrity: **published match observation**, **model-derived hypothesis**, and **spatial simulation** are strictly quarantined and distinct.

The repository lives at [github.com/FrankAsanteVanLaarhoven/standread](https://github.com/FrankAsanteVanLaarhoven/standread). Branded production domains are registered at [standread.com](https://standread.com).

---

## Enterprise Core Capabilities

| Pillar | Capability | Operational Purpose |
| --- | --- | --- |
| **Tactical Reality Engine** | 2D/3D pitch simulation, camera orbits, spatial coordinate systems, and continuous session recording. | Real-time tactical restructuring, pressing traps, spatial overloads, and in-game scenario modelling. |
| **Hypothesis Intelligence Desk** | OpenRouter LLM pipeline operating over strict board context packets. | Controlled, zero-hallucination tactical hypothesis generation bound strictly to verified pitch facts. |
| **God View & Investigation** | Macro multi-fixture monitoring, cross-club entity graphs, and contract/evidence dossiers. | Scouting intelligence, relational mapping, governance audit, and transfer network investigation. |
| **Night League Engine** | Physics-based ball flight mechanics, 15-player squad budget constraints, and tactical program execution. | Strategic squad assembly, dead-ball flight simulation, and scenario rehearsal. |
| **Enterprise Backend Core** | Python/FastAPI (`backend/src/nqfin`), Postgres schemas, and lineage tracking. | Enterprise authorization, stream reservations, rights validation, and durable ingestion pipelines. |

---

## Product Suite & Workspaces

The Standread shell provides an integrated command environment accessible via keyboard shortcuts (`Cmd/Ctrl+K`) and parameterized routing:

| Surface | Context Route | Enterprise Target & Description |
| --- | --- | --- |
| **God View** | `/app` | Live multi-pitch telemetry, live scorelines, real-time fixture statuses, and global relational network graph. |
| **Reality Engine** | `/app?context=reality` | Active fixture war room: 2D tactical board, 3D analyst stadium (`Three.js`/`r3f`), frame recorder, and hypothesis desk. |
| **Investigation** | `/app?context=investigation` | Relational intelligence graph examining connections between players, clubs, intermediaries, and claims. |
| **Standread Scout** | `/app?context=scout` | Advanced squad valuation, contract metrics, performance shortlists, and structural gap analysis. |
| **Standread Studio** | `/app?context=studio` | Broadcast-ready tactics display, lower-third overlays, and live score bug integrations. |
| **Standread Play** | `/app?context=league` | Night League tactical simulation desk: pitch, squad management, tactical markings, and flight engine. |
| **Match Theatre** | `/app?watch=:fixtureId` | Focused fixture observation suite with synchronized timeline events and lineup telemetry. |
| **Entity Dossiers** | `/app?entity=:kind::id` | Deep profiles and evidence drawers for players, coaches, clubs, and governance officials. |

Full procedural documentation and role-tailored guides are maintained in [MANUAL.md](./MANUAL.md).

---

## Enterprise System Architecture

Standread combines a low-latency Next.js real-time presentation layer with an enterprise Python/Postgres backend:

```
standread/
├── app/                           # Next.js 16.3 App Router Presentation Tier
│   ├── app/                       # Core Command Shell & Enterprise Workspaces
│   ├── (auth)/                    # Multi-tenant Sign-in, Sign-up, Onboarding
│   ├── account/                   # Plan administration & seat management
│   └── api/                       # Edge proxies & intelligence routes
│       ├── intelligence/          # OpenRouter hypothesis dispatch & link verification
│       ├── fpl/                   # Live data acquisition proxies
│       └── auth/                  # Better Auth session router
├── components/                    # High-density UI & visual simulation layer
│   ├── os/                        # Shell, God View, Investigation, Command Bar
│   │   ├── league/                # Night League flight & pitch controls
│   │   └── stadium/               # WebGL / Three.js 3D pitch rendering
│   └── ui/                        # Curated styling tokens and primitives
├── lib/                           # Shared client/server domain libraries
│   ├── intelligence/              # OpenRouter API clients & packet generators
│   ├── league/                    # Night League flight physics & test suites
│   ├── tactical/                  # Tactical recorder, session serialization, report formats
│   ├── db/                        # Drizzle ORM schema & Postgres connector
│   └── tiers.ts                   # Role-based access control (RBAC) & capability matrix
└── backend/                       # NQ-FIN Enterprise Backend Services (Python/FastAPI)
    ├── src/nqfin/                 # Core Python package
    │   ├── api/                   # FastAPI enterprise routers (entities, ingestion, graph, intelligence)
    │   ├── auth/                  # OIDC, key management, cryptographic audit, scopes
    │   ├── customers/             # Multi-tenant memberships, reservations, and delivery policies
    │   ├── domain/                # Truth-status models, invariants, and graph projections
    │   ├── ingestion/             # Fault-tolerant adapters & observation stores
    │   ├── match/                 # Match period lineage & temporal clocks
    │   └── persistence/           # SQL unit-of-work, entity stores, idempotency pruning
    ├── migrations/                # Alembic schema versioning
    └── tests/                     # Conformance, integration, invariant, and regression test suites
```

---

## Evidentiary Invariants

The platform enforces strict data integrity rules across all interfaces:
1. **No Fabricated Facts**: A hypothesis generated by an LLM is labelled as a *Model Reading of a Hypothesis*, never as an observed fact.
2. **Context-Bounded Prompts**: The hypothesis engine receives only the current board context packet (formation, count, view, lens). It has no internet browse capability during generation to eliminate hallucinated events.
3. **Temporal Invariants**: Match clocks, period states, and timeline markers adhere to monotonic time rules enforced by the backend lineage engine.
4. **Data Isolation**: Enterprise accounts enforce strict tenant boundaries on saved tactics, proprietary dossiers, and custom intelligence reports.

---

## Configuration & Environment

Configuration is controlled via environment variables. Copy `.env.example` to `.env.local`:

```bash
cp .env.example .env.local
```

### Key Configuration Variables

| Variable | Tier / Scope | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Critical | PostgreSQL connection URI for multi-tenant auth and tactical storage. |
| `BETTER_AUTH_SECRET` | Critical | 256-bit cryptographic key (`openssl rand -base64 32`) for secure sessions. |
| `BETTER_AUTH_URL` | Production | Explicit public canonical URL for callbacks (e.g. `https://standread.com`). |
| `OPENROUTER_API_KEY` | Intelligence | API secret for the hypothesis desk model link (server-only). |
| `OPENROUTER_MODEL` | Intelligence | Target model slug (defaults to `~openai/gpt-sol-latest` or user-defined). |
| `OPENROUTER_SITE_URL` | Intelligence | Referrer passed in HTTP headers for OpenRouter metrics and rankings. |
| `THESPORTSDB_API_KEY` | Data Acquisition| Match schedule and player portrait acquisition service. |
| `REDIS_URL` | Performance | Distributed cache for the live fact-file wire. |
| `X_BEARER_TOKEN` | Ingestion | Real-time correspondent wire ingestion. |

---

## Access Tiers & Commercial Authority

Enterprise access is governed by the capability matrix in `lib/tiers.ts`:

| Tier | Designation | Entitlements |
| --- | --- | --- |
| `free` | **Supporter** | View-only exploration of God View and Night League. Read-only fixture views. |
| `pro` | **Professional** | 3D stadium access, tactical board editing, session recorder, exportable briefings, custom squads. |
| `enterprise` | **Enterprise** | Multi-seat organizational licenses, dedicated NQ-FIN backend APIs, custom data feeds, regulatory compliance tools, and priority inference. |

---

## Quickstart & Verification

### Prerequisites
- Node.js 20+ (v25 recommended)
- pnpm 10+
- Python 3.11+ (for backend services)

### 1. Frontend Command Desk
```bash
# Install dependencies
pnpm install

# Run complete unit test suite (199+ invariant and behavioral tests)
pnpm test

# Type-check TypeScript codebase
pnpm exec tsc --noEmit

# Launch development server
pnpm dev
```
Open [http://127.0.0.1:3210](http://127.0.0.1:3210) (or default port 3000).

### 2. Enterprise Backend Services
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -e .
pytest tests/
```

---

## Security & Compliance

- **Cryptographic Session Signing**: Every session is signed with `BETTER_AUTH_SECRET`. Privileged server actions independently re-validate organizational permissions.
- **Strict Network Boundary**: LLM API keys and database credentials reside exclusively on the server tier and are never exposed in browser bundles.
- **Audit Logging**: Backend ingestion, rights assignments, and schema modifications are permanently recorded via idempotency and provenance tables.

---

© Standread Enterprise. All rights reserved.
