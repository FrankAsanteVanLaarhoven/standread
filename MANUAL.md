# NQ-FIN — Platform Manual

A section-by-section guide to using the platform. Read the section for your
role, or read all of it — nothing here requires engineering knowledge.

---

## Contents

1. [Getting started](#1-getting-started)
2. [Signing up — the intake questionnaire](#2-signing-up--the-intake-questionnaire)
3. [Tiers — what each one gives you](#3-tiers--what-each-one-gives-you)
4. [The OS shell — how the platform is laid out](#4-the-os-shell--how-the-platform-is-laid-out)
5. [God View](#5-god-view)
6. [Reality Engine — the 2D/3D tactical board](#6-reality-engine--the-2d3d-tactical-board)
7. [The Hypothesis Intelligence Desk](#7-the-hypothesis-intelligence-desk)
8. [Investigation graph](#8-investigation-graph)
9. [Entity dossiers & the evidence drawer](#9-entity-dossiers--the-evidence-drawer)
10. [Watch mode & the session recorder](#10-watch-mode--the-session-recorder)
11. [Your account portal](#11-your-account-portal)
12. [Role-by-role quick guide](#12-role-by-role-quick-guide)
13. [Glossary](#13-glossary)

---

## 1. Getting started

- **Anyone** can open the platform and explore in view-only mode — no account
  needed to watch matches, browse dossiers, or read intelligence output.
- **Creating an account** unlocks editing, saving, exporting, and (on higher
  tiers) collaboration and API access.
- Sign up at `/sign-up`, sign in at `/sign-in`. Your account chip (top-right of
  the command bar) always shows your current tier and links to both.

---

## 2. Signing up — the intake questionnaire

Sign-up is a short, guided flow instead of a blank form:

1. **Who are you?** Pick the role that best matches you — Journalist, Pundit,
   Coach/Analyst, Researcher, Governance/Compliance, Player/Agent, Fan Club,
   Gamer, or "Just a fan." This tailors the recommendation and pre-fills
   sensible defaults; it never locks you out of any tier.
2. **What will you mostly do here?** Multi-select: watch matches, study
   tactics, build hypotheses, export reports, collaborate with a team,
   integrate via API, moderate a community, etc.
3. **Anything else?** A free-text box for context ("I write a weekly tactics
   column," "I run recruitment for an academy," "I want this for my fan
   podcast"). This is stored on your profile so support and future features
   can use it — it never gates access.
4. **Recommended tier.** Based on your answers, the platform recommends one
   tier and explains why in one sentence. **You are never forced into the
   recommendation** — every tier is selectable regardless of your answers, as
   long as you're willing to pay for it. Enterprise additionally asks for an
   organization name.
5. **Create your account.** Email + password. You're signed in immediately
   and land in the workspace tuned to your tier.

You can change your tier at any time from **Account → Change plan** — no need
to re-answer the questionnaire.

---

## 3. Tiers — what each one gives you

| | **Free** | **Pro** | **Enterprise** |
|---|---|---|---|
| Who it's for | Curious fans, casual browsing | Journalists, pundits, coaches, analysts, individual researchers, players/agents | Clubs, federations, media orgs, betting/compliance teams, registered organizations |
| Watch matches & dossiers | ✅ | ✅ | ✅ |
| Tactical board — **view** | ✅ | ✅ | ✅ |
| Tactical board — **edit / drag players / save formations** | ❌ view-only | ✅ | ✅ |
| Hypothesis Intelligence Desk — generate briefs | ❌ | ✅ | ✅ |
| Save & export briefs / reports | ❌ | ✅ | ✅ |
| Session recorder — record & scrub | ❌ | ✅ | ✅ |
| Investigation graph — build own graphs | ❌ view sample only | ✅ | ✅ |
| Squads — save custom lineups | ❌ | ✅ | ✅ |
| Team seats / shared workspaces | ❌ | ❌ single seat | ✅ multi-seat |
| API access | ❌ | ❌ | ✅ |
| Priority data refresh & support | ❌ | ✅ | ✅ |

**Free is deliberately view-only.** You can watch, read, and explore
everything, but every editing/saving/exporting action shows an "Upgrade to
unlock" banner explaining exactly what that action requires — nothing is
hidden, it's just gated.

Anyone can sign up for any tier they can afford — the questionnaire only
recommends, it never restricts. Billing/checkout is not yet wired (see
README §9); today, choosing Pro or Enterprise activates the tier's tools
immediately on your account so you can evaluate them.

---

## 4. The OS shell — how the platform is laid out

The whole platform runs inside one page shaped like a desktop OS:

- **Top command bar** — service switcher (God View / Reality Engine /
  Investigation), the registry search (⌘K-style launcher), sound toggle, and
  your account chip.
- **Main stage** — whichever service is active. Services stay "alive" once
  opened — switching away and back does not reset your work (no refresh).
- **Overlays** — Watch Theatre, Entity Dossier, and the Registry Launcher open
  on top of the current service without leaving it.

---

## 5. God View

Your command center. Shows live/recent fixtures, trending entities, and a
watchlist. Click a fixture to open it in **Reality Engine**; click any
player/club/referee chip to open their **Entity Dossier**. Click **Watch** on
a fixture to open the **Watch Theatre** overlay.

---

## 6. Reality Engine — the 2D/3D tactical board

- **2D mode** — the classic top-down tactics board.
- **3D Stadium mode** — a full 3D pitch with camera presets (Eagle-eye, Drone,
  Bench cam, Free orbit), kit customization, stadium/lighting presets, and
  player ratings.
- **Sandbox vs. live** — "Clone shape" copies the current on-pitch shape into
  an editable sandbox; the original stays untouched. Everything you drag is
  local until you save a squad.
- **Squads** — name and save a formation for later recall (Pro+).
- **Formations** — one-click quick formations (4-3-3, 4-4-2, etc.) applied to
  either team.
- **The collapsible side drawer** (right edge) has two tabs:
  - **Customize** — kits, stadium presets, ratings toggle, squads.
  - **Intelligence** — the Hypothesis Intelligence Desk (see §7).
  Click the tab handle on the edge to slide the drawer fully open or closed;
  collapsing it gives you the entire 3D scene.
- Free-tier viewers see the board and camera controls but dragging
  players/ball, saving squads, and applying formations show the upgrade
  banner instead of editing.

---

## 7. The Hypothesis Intelligence Desk

A structured "what if" tool for turning an opinion into a rigorous, honestly
labelled brief — built for every kind of football mind:

1. **Pick your lens** — Journalist, Pundit, Coach, Researcher, Governance,
   Player, Fan, or Gamer. Each lens changes the prompt starters and framing.
2. **State your hypothesis** — type your own, or pick a lens-tailored
   suggestion ("This shape wins the midfield battle — agree or disagree?").
3. **Generate brief** — produces a claim statement, the assumptions it rests
   on, what evidence would *support* it, what would *weaken* it, a
   counter-view, a falsifiability test, and a confidence label.
4. **Save, copy, share, or export** — saved requests appear in a list you can
   revisit, export as text, or share via the system share sheet.

Every brief is tagged **HYPOTHESIS** — an analyst thinking tool, never
presented as fact or as observed match data. Requires Pro or Enterprise.

---

## 8. Investigation graph

A node/edge graph for tracing relationships between entities (clubs, players,
agents, transfers, officials) — built for exposing patterns worth
investigating. Free tier can view a sample graph; building and saving your
own graphs requires Pro or Enterprise.

---

## 9. Entity dossiers & the evidence drawer

Click any player, club, or official to open their dossier: profile, history,
and stats. Every stat is clickable and opens the **evidence drawer** — "Why do
we believe this?" — showing the field's lineage: whether it's provider-reported,
derived, model-inferred, or unavailable, and how corroborated it is. This is
the platform's core honesty mechanism: nothing is presented as more certain
than it actually is.

---

## 10. Watch mode & the session recorder

**Watch Theatre** replays a fixture's pulse (goals, cards, key moments) with
honest labelling of what's real vs. modeled. The **session recorder** (Pro+)
lets you record your own tactical board session — moves, formation changes,
camera angles — and scrub back through it like a video, useful for building
teaching clips or match-analysis walkthroughs.

---

## 11. Your account portal

`/account` shows:

- Your role, tier, and organization (if set).
- The full capability matrix for your tier, with anything you don't yet have
  greyed out and labelled with which tier unlocks it.
- **Change plan** — switch tiers instantly (billing wiring is a follow-up; see
  README §9).
- Sign out.

---

## 12. Role-by-role quick guide

- **Journalists** — Hypothesis Desk for story angles, dossiers for background,
  exportable briefs for citations.
- **Pundits** — Tactical sandbox to illustrate a take, Hypothesis Desk to
  pressure-test it before saying it on air.
- **Fan clubs** — God View to follow your club, Watch Theatre for match nights,
  free tier is enough for most casual use.
- **Tech/analytics teams** — Investigation graph + Enterprise API access to
  pull data into your own tools.
- **Researchers** — Evidence drawer + lineage system for provenance-checked
  analysis; Hypothesis Desk's falsifiability framing suits academic rigor.
- **Governance/compliance** — Investigation graph for relationship mapping,
  Governance lens in the Hypothesis Desk for policy-risk framing.
- **Players/agents/managers/trainers** — Tactical board to plan and share
  shape, dossiers for opponent scouting.
- **Gamers** — 3D Stadium mode's camera system and kit customization, Gamer
  lens in the Hypothesis Desk for "what beats this meta" style questions.

---

## 13. Glossary

- **Lineage** — the record of where a piece of data came from and how sure we
  are of it.
- **Provenance-first** — the platform's rule that every field shows its own
  confidence; nothing is silently upgraded to look more certain.
- **Sandbox** — your private, editable copy of the tactical board.
- **Hypothesis** — an explicitly-labelled "what if," never presented as fact.
- **Capability** — a single gated action (e.g. `tactical.edit`); each tier
  unlocks a specific set of capabilities (see README §7 for the full list).
