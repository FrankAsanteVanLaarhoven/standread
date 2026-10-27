# NQ-FIN Capability Truth Matrix

Every visible claim, control and navigation item in `apps/public-web`, set
against the backend capability that would have to exist for it to be true.

## Why this document exists

The risk it addresses is **capability theatre**: polished surfaces describing
functions that are not connected to working behaviour. For most products that
is a user-experience defect. For this one it is a contradiction, because the
entire proposition is that NQ-FIN does not assert more than it can evidence. A
button that does nothing is not a rough edge — it is a claim the product cannot
support, made in the surface where a member has least ability to check it.

So the standard here is the same one applied to football claims: a capability
is not real because the code looks right. It is real when the path completes
and something can be named that proves it.

### The four states

| State | Requires |
| --- | --- |
| `OPERATIONAL` | Implemented, wired to a control a user can activate, authorised server-side, persisted where the claim implies durability, and covered by executable evidence that can be named. |
| `SANDBOX_OPERATIONAL` | Genuinely completes end to end, but only against the sandbox provider or a synthetic scenario, and is labelled as such wherever it appears. |
| `PARTIALLY_OPERATIONAL` | The backend and/or action exist but the user path is incomplete — no control, no error state, no persistence, or no evidence that actually covers the claim. |
| `UNAVAILABLE` | No working product path. Must not appear as an active control anywhere. |

`PLANNED` is documentation metadata. It is not a state a capability can be in,
because a plan is not a capability.

### The product rule

> Every active control must complete a meaningful operation.

No control may lead only to explanatory copy, silently do nothing, open a
placeholder, fabricate a successful outcome, depend on local-only state where
durable state is implied, or imply live football, replay, reports or licensed
content that does not exist.

## Summary

**223 claims inventoried** across four surface groups.

| State | Count |
| --- | ---: |
| `UNAVAILABLE` | 60 |
| `PARTIALLY_OPERATIONAL` | 158 |
| `SANDBOX_OPERATIONAL` | 1 |
| `OPERATIONAL` | 4 |
| **Total** | **223** |

### Reconciliation after M6.4-D

The inventory above is the state at the time of the audit and is deliberately
left that way: it is the record of what was found. What the M6.4-D increments
then made real is listed here with the browser evidence that proves it, rather
than by editing rows to agree with the present.

| Capability | State | Proved by |
| --- | --- | --- |
| Sandbox provider linking, end to end | `SANDBOX_OPERATIONAL` | `e2e/provider-linking.spec.ts` — connect, approve, entitlement created |
| Provider disconnect fails rights closed | `SANDBOX_OPERATIONAL` | `e2e/provider-linking.spec.ts` — revokes the entitlement and rights fail closed |
| Connection and entitlement survive a restart | `SANDBOX_OPERATIONAL` | `e2e/provider-linking.spec.ts` — restarting the backend preserves the connection |
| Session revocation from the portal | `OPERATIONAL` | `tests/session-controls.test.tsx`; `scripts/smoke_web.py` — the sessions context offers a control that ends a session |
| Rights inspector, six independent decisions | `OPERATIONAL` | `e2e/rights-inspector.spec.ts` — every viewing action is refused, and the tier is named as the reason |
| Membership plans and current subscription | `OPERATIONAL` | `e2e/membership.spec.ts` — the request is recorded and the tier does not move |
| Durable access requests with idempotency | `OPERATIONAL` | `e2e/membership.spec.ts` — submitting the same form twice yields a single durable request |
| Tier assignment changes capabilities and rights | `OPERATIONAL` | `e2e/membership.spec.ts` — the tier, the capabilities and the rights answer all change |
| Email delivery states whether it delivered | `OPERATIONAL` | `tests/unit/test_email_delivery.py`; `scripts/smoke_web.py` — signup states whether anything was actually delivered |

### M6.4-D4 — the customer intelligence facade

Every row below was proved by a browser journey against the production build, a
durable API in its own process, and a deterministic corpus seeded through the
domain. None was promoted on route existence.

| Capability | State | Proved by |
| --- | --- | --- |
| Customer intelligence search | `OPERATIONAL` | `e2e/intelligence.spec.ts` — search, open an entity, and see the limits of the answer |
| Customer entity view | `OPERATIONAL` | `e2e/intelligence.spec.ts` — search, open an entity, and see the limits of the answer |
| Customer claim provenance | `OPERATIONAL` | `e2e/intelligence.spec.ts` — corroboration, contradiction and revisions all render |
| Customer contradiction history | `OPERATIONAL` | `e2e/intelligence.spec.ts` — corroboration, contradiction and revisions all render |
| Customer revision history | `OPERATIONAL` | `e2e/intelligence.spec.ts` — corroboration, contradiction and revisions all render |
| Customer-safe source profile | `OPERATIONAL` | `e2e/intelligence.spec.ts` — the internal surface keeps the identity and the customer surface does not |
| Protected-source redaction | `OPERATIONAL` | `e2e/intelligence.spec.ts` — the internal surface keeps the identity and the customer surface does not; `tests/integration/test_customer_intelligence.py` — a protected origin yields no reference |
| Tier-scoped customer intelligence | `OPERATIONAL` | `e2e/intelligence.spec.ts` — the same URL returns less, and says why |
| Deterministic E2E corpus | `OPERATIONAL` | `tests/integration/test_seed_intelligence.py` — seeding three times leaves one corpus |

**What Journey E actually caught.** The protected-source row is `OPERATIONAL`
because a journey failed first. Omitting `source_ref` from the source page was
half the job: the claim families returned rows built for an editorial audience,
carrying `origin_source_id` and `source_ids` unconditionally, so opening any
claim a protected source supported handed a member that identifier — and with it
a handle to match the same hidden source across every other claim. Review did
not find it; driving the product did.

Still **not** operational, and still presented as such: billing, customer
self-service tier activation, report export, the match domain, editorial queues
for customers, and protected-source identity for customers.

### Verification status of this document

Stated plainly because the document would otherwise overstate its own rigour.

The audit ran as four parallel inventories followed by adversarial review, in
which a second reviewer tried to *refute* every `OPERATIONAL` and
`SANDBOX_OPERATIONAL` claim. That review completed for **76 rows** and
overturned 11 of the 15 claims it examined — chiefly for evidence
misattribution, where a named test did not in fact cover the claim it was cited
for.

It did **not** complete for 147 rows, because the run exhausted its session
budget. **Every one of those has since been reclassified to
`PARTIALLY_OPERATIONAL`.** Given that adversarial review overturned 11 of the 15
claims it reached, leaving unreviewed rows at their optimistic reading would have
been the same overstatement this document exists to prevent.

`scripts/validate_capability_matrix.py` now enforces that mechanically: a row
cannot be `OPERATIONAL` while marked `†`, nor cite a test file that does not
exist, nor name a test that is not in the file it cites, nor reference an
endpoint absent from the OpenAPI contract or a frontend route that does not
exist. Seventy rows were downgraded by that pass — most of them citing a real
test for a claim it did not cover, which is exactly what the human reviewers
found.

Four rows survive as `OPERATIONAL` and one as `SANDBOX_OPERATIONAL`. That is a
smaller number than the audit first suggested, and it is the number the evidence
supports.

Rows in the *Executed evidence* section below are the strongest grade in this
document: they were produced by running the product, not reading it.

## Executed evidence

Run against a durable SQLite store, a real API process and real HTTP.

### The provider chain works server-side; the product path does not

| Step | Result |
| --- | --- |
| `POST /v1/providers/{id}/authorize` | **200** — returns `authorization_url`, `state`, `nonce` |
| `GET /v1/providers/callback` | **200** — `{"status":"linked"}` |
| `GET /v1/entitlements` afterwards | **populated** — `cmp_league`/`GB`, `live_view:true`, `replay:true`, `record:false`, `multiview:false`, real `verified_at`/`expires_at` |

The chain creates a durable connection and a real entitlement. Three defects
stop it being a capability a member has:

1. **No control exists.** `linkProviderAction`, `refreshProviderAction`,
   `disconnectProviderAction` and `revokeSessionAction` are defined in
   `src/lib/actions.ts` and referenced by no file outside it. The providers
   canvas renders a `<button>` labelled *Link with the provider* with no
   `onClick` and no enclosing form. Pressing it does nothing.
2. **`linkProviderAction` fabricates success.** It calls `authorize`, discards
   the returned `state` and `nonce`, redirects nowhere, and returns
   `{ok: true, message: "Authorisation started at sandbox.provider.invalid."}`.
   No connection is created. Wired unchanged it would report success for an
   operation that did not happen.
3. **A browser cannot complete the flow.** `authorization_url` points at
   `sandbox.provider.invalid` — the `.invalid` TLD is reserved by RFC 2606 and
   never resolves. And `GET /v1/providers/callback` reads `state` and `nonce`
   from the headers `X-NQFIN-Auth-State` / `X-NQFIN-Auth-Nonce`, which a
   browser navigation cannot set. The endpoint is reachable only
   server-to-server.

### Session revocation is real and enforced

| Step | Result |
| --- | --- |
| `GET /v1/customers/sessions` as session A | **2** sessions, `current_session` correct |
| `GET /v1/customers/me` as session B | **200** |
| `DELETE /v1/customers/sessions/{B}` as A | **200** |
| `GET /v1/customers/me` as session B again | **401** |

Immediate and server-side. Only the control is missing.

### The rights engine already separates the dimensions

Free account holding a sandbox entitlement covering `cmp_league`/`GB`:

| Requested | Decision | Reason codes |
| --- | --- | --- |
| LIVE_VIEW / REPLAY / RECORD / MULTIVIEW | FALLBACK · METADATA_ONLY | `MEMBERSHIP_TIER_INSUFFICIENT`, `ACTION_NOT_GRANTED` |
| LIVE_VIEW on an uncovered competition | FALLBACK · METADATA_ONLY | `MEMBERSHIP_TIER_INSUFFICIENT`, `COMPETITION_NOT_COVERED`, `NO_APPLICABLE_VIDEO_ENTITLEMENT` |

Membership restriction is reported separately from missing content rights,
never merged. The engine is ready; only the interactive surface is absent.

### The inspector cannot offer eleven actions, and should not

The eleven actions named for the rights inspector span two enums the domain
keeps apart deliberately.

- **`ViewingAction` (6)** — *may this person watch this fixture*: `LIVE_VIEW`,
  `REPLAY`, `RECORD`, `EXPORT_CLIP`, `MULTIVIEW`, `TELESTRATION_OVERLAY`. The
  only enum `POST /v1/rights/decide` accepts.
- **`PlatformCapability` (9)** — *what the tier buys*: `TEXT_COMMENTARY`,
  `LIVE_SCORE`, `BASIC_ANALYSIS`, `ADVANCED_ANALYSIS`, `PROVIDER_LINKING`,
  `TACTICAL_BOARD`, `COLLABORATION_ROOMS`, `REPORT_EXPORT`,
  `ORGANISATION_WORKSPACE`.

`models.py` gives the reason: *"Conflating 'may this person use the tactical
board' with 'may this person watch this fixture' is the single confusion this
whole module exists to prevent, and one enum holding both would invite exactly
that."* `TACTICAL_OVERLAY` is named `TELESTRATION_OVERLAY` in the domain;
`TEXT_COMMENTARY`, `LIVE_SCORE`, `BASIC_ANALYSIS`, `ADVANCED_ANALYSIS` and
`REPORT_EXPORT` are capabilities the engine does not decide.

**Resolution:** the inspector presents both dimensions, visibly separated — a
six-action selector that calls the engine, and a tier-capability panel derived
from the `capabilities` the decision already returns. Same intent, without
merging what the product exists to distinguish.

### A free account can never produce ALLOW

`TIER_VIEWING_ACTIONS[FREE]` is empty, so every viewing action is refused at
the tier gate before content rights are consulted. `FAN_PREMIUM` unlocks
`LIVE_VIEW`, `REPLAY` and `TELESTRATION_OVERLAY`; `PROFESSIONAL` and
`ENTERPRISE` unlock all six. **There is no endpoint to change tier**, so the
engine's full range cannot be demonstrated to a real member today.

## Marketing

`UNAVAILABLE` 22 · `PARTIALLY_OPERATIONAL` 32 · `OPERATIONAL` 27 · **81 rows**

| Claim | Action | Route | Endpoint | Persistence | AuthZ | State | Evidence | Blocker |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| H2 "The match, its evidence and its rights on one surface." plus "score and o… | read only; honestly labelled as not built | /#live | none | none | n/a | `UNAVAILABLE` † | apps/public-web/tests/no-fabrication.test.ts :: no scorelin… | nothing exists behind this; correctly labelled and offered as no control |
| H2 "Draw over the game. Keep the evidence attached." plus "Annotations are ve… | read only; honestly labelled as not built | /#tactical | none | none | ViewingAction.TELESTRATIO… | `UNAVAILABLE` † | none for the annotation behaviour itself | no annotation code, no vector layer store, no video and no match clock exist.… |
| H2 "Export the finding. The evidence goes with it." plus "A report leaves NQ-… | read only; honestly labelled as not built | /#reporting | none - there is no report endpoint | none | PlatformCapability.REPORT… | `UNAVAILABLE` † | scripts/smoke_web.py :: /portal/reports renders its real co… | no export pipeline of any kind; the in-product page is honest about it |
| "Licensed feeds - Where NQ-FIN negotiates rights, playback, replay and permit… | read only; honestly labelled | /#rights | none | nqfin_licences table exis… | DeliveryMode.NQFIN_LICENS… | `UNAVAILABLE` † | tests/unit/test_rights_decisions.py :: test_an_nqfin_licenc… | no negotiated right exists, no playback exists; correctly badged "Not started" |
| "Metadata companion - Where the video right sits elsewhere: live score, offic… | read only; the badge tells the reader this is… | /#rights | POST /v1/rights/decide returns ME… | none for score, clock, ti… | n/a | `UNAVAILABLE` † | apps/public-web/tests/no-fabrication.test.ts :: the portal … | the single worst claim on the marketing surface. Six capabilities are named a… |
| "Clubs and analysts - Opposition structure, pressing triggers and squad intel… | read only; implies tactical analysis products… | /#enterprise | none | none - no match, club, sq… | n/a | `UNAVAILABLE` † | apps/public-web/tests/no-fabrication.test.ts :: no rendered… | nothing behind any of the three named things. "Opposition structure" and "pre… |
| "Broadcasters - Talking points with citations attached, ready for air and che… | read only; implies a broadcast-ready output | /#enterprise | none | none | n/a | `UNAVAILABLE` † | none | there is no talking-points feature, no citation-attached output and no broadc… |
| H2 "Start free, or ask about professional access." | contact somebody about professional access | /#join | none - no upgrade-request or enqu… | none | n/a | `UNAVAILABLE` † | none | there is no way to ask. A grep of apps/public-web/src finds no mailto, no con… |
| "A free account gives you scores, commentary, basic analysis and the provenan… | read only; sets the expectation of what a fre… | /#join | GET /v1/customers/me, /v1/entitle… | customer_accounts only | TIER_CAPABILITIES gives F… | `UNAVAILABLE` † | apps/public-web/tests/no-fabrication.test.ts :: the portal … | a free account today yields an account page, a session list, a provider list … |
| The four tier cards themselves (Free / Fan Premium / Professional / Enterpris… | choose or move to a tier | /pricing | none - there is no membership-pla… | membership_tier column on… | caller cannot name their … | `UNAVAILABLE` † | tests/integration/test_customer_routes.py :: test_the_calle… | the tier ladder is real inside the rights engine, but there is no product pat… |
| "Commercial-use licensing" | read only; an enterprise buyer expects to be … | /pricing | none - no licensing or enquiry en… | licence records carry a c… | a personal licence refuse… | `UNAVAILABLE` † | tests/unit/test_rights_decisions.py :: test_a_personal_licence_refuses_commercial_use; tests/unit/test_rights_decisions.py :: test_a_commercial_licence_permits_it | the engine distinguishes commercial from personal use, but there is no way fo… |
| "Multiple seats" | read only; expects to add colleagues to an or… | /pricing | none - no organisation, seat or i… | none - no organisation or… | PlatformCapability.ORGANI… | `UNAVAILABLE` † | none | no multi-seat model exists at any layer: no organisation entity, no invitatio… |
| "Negotiated content rights" | read only; implies NQ-FIN can negotiate right… | /pricing | none | none | n/a | `UNAVAILABLE` † | tests/unit/test_provider_linking.py :: test_a_real_broadcaster_is_refused_because_no_agreement_exists | directly contradicted by the site's own rights page and about page: no agreem… |
| "Full lineage and contradiction views" | read only; a paying Fan Premium member expect… | /pricing | none reachable from public-web | provenance graph (server-… | no tier gate exists for t… | `UNAVAILABLE` † | tests/integration/test_lineage_fold.py (server-side lineage only) | there is no lineage view and no contradiction view in public-web, and no Plat… |
| "Replay where a licence permits" | read only; expects to watch a replay when lic… | /pricing | POST /v1/rights/decide decides RE… | entitlement.replay boolean | ViewingAction.REPLAY is i… | `UNAVAILABLE` † | tests/unit/test_rights_decisions.py :: test_a_linked_provider_grants_what_the_provider_granted; scripts/smoke_web.py :: a free member with no entitlement gets FALLBACK on every action | the decision for REPLAY is genuinely computed, but there is no player, no vid… |
| "Live score and official clock" | read only; a Free member expects to get this | /pricing | none | none - no fixture, match-… | PlatformCapability.LIVE_S… | `UNAVAILABLE` † | apps/public-web/tests/no-fabrication.test.ts :: no scoreline pattern is rendered anywhere | no match domain until M6.5. Unlike every landing-page section, this bullet ca… |
| "Text commentary" | read only; a Free member expects to get this | /pricing | none | none - no commentary store | PlatformCapability.TEXT_C… | `UNAVAILABLE` † | none | no commentary exists or is ingested anywhere; untagged on the pricing card |
| "Basic analysis" | read only; a Free member expects to get this | /pricing | none | none | PlatformCapability.BASIC_… | `UNAVAILABLE` † | none | no analysis feature of any kind exists in public-web; untagged |
| "Investigation workspace" | read only; a Professional member expects an i… | /pricing | none - no saved-context, investig… | none | PlatformCapability.COLLAB… | `UNAVAILABLE` † | scripts/smoke_web.py :: /portal renders its real content (the section reads "Saved contexts and investigations - Nothing saved") | the portal says "A context is saved when you pin an object you are working on… |
| "Multiview where a licence permits" | read only; expects multiple simultaneous stre… | /pricing | POST /v1/rights/decide decides MU… | entitlement.multiview boo… | ViewingAction.MULTIVIEW r… | `UNAVAILABLE` † | tests/unit/test_rights_decisions.py :: test_multiview_needs_the_tier_even_when_the_provider_permits_it; tests/integration/test_customer_routes.py :: test_a_free_member_with_provider_multiview_still_gets_no_multiview | the gate is real and well tested; the capability is not. There is no video pi… |
| "Report exports (M8)" | read only; honestly milestone-tagged | /pricing | none - there is no report endpoint | none | PlatformCapability.REPORT… | `UNAVAILABLE` † | tests/unit/test_rights_decisions.py :: test_report_export_is_professional_and_above; scripts/smoke_web.py :: /portal/reports renders its real content | nothing built; this is the only pricing bullet carrying a milestone marker, w… |
| "Annotations never alter the source - Tactical drawings are vector layers bou… | read only; stated in the present tense as a r… | /rights-and-licensing | none | none | none | `UNAVAILABLE` † | none | there is no annotation subsystem, no vector layer, no match clock and no foot… |
| H2 "NQ-FIN is being built in the open, and is early." | read only; "in the open" implies a public rep… | /about | none | none | n/a | `PARTIALLY_OPERATIONAL` † | none | "early" is accurate and well judged. "in the open" is not supported by anythi… |
| "there is no widely used system that can tell you it was one. NQ-FIN is that … | read only | /about | none reachable from public-web | provenance graph + indepe… | bootstrap-key only | `PARTIALLY_OPERATIONAL` † | tests/unit/test_independence.py :: test_four_outlets_rewrit… | the engine that would justify "is that system" cannot be used by anyone throu… |
| "The match domain, the live command centre, tactical analysis and reporting a… | read only; a promise about the site's own lab… | /about | none | none | n/a | `PARTIALLY_OPERATIONAL` † | none - no test enforces the labelling rule this sentence as… | the labelling claim is false in two places. (1) The pricing page lists "Live … |
| H1 "The Intelligence Operating System for Football" under the eyebrow "Eviden… | read only | / | none | none | none | `PARTIALLY_OPERATIONAL` † | none | there is no football in the product. The intelligence layer that would justif… |
| "Most football products tell you what happened. This one tells you how it kno… | read only; implies the product will show evid… | / | none reachable from public-web (d… | provenance graph (server-… | discovery routes are key-… | `PARTIALLY_OPERATIONAL` † | tests/integration/test_query_provenance.py :: test_conteste… | the engine is real and tested, but public-web has no route to it. The portal'… |
| CTA button "Start free" -> /signup | create a free account and begin using the pro… | /signup | POST /v1/customers/signup | customer_accounts + email… | unauthenticated by design | `PARTIALLY_OPERATIONAL` † | scripts/smoke_web.py :: signup is accepted by the durable API; tests/integration/test_customer_routes.py :: test_signup_creates_an_unverified_account | same blocker as "Join NQ-FIN": signupAction returns "Check your inbox for a v… |
| CTA button "Compare membership" -> /pricing | compare and choose a membership | /pricing | none - there is no membership-pla… | none | none | `PARTIALLY_OPERATIONAL` † | scripts/smoke_web.py :: /pricing renders | the link resolves and a comparison table renders, but "compare membership" im… |
| H2 "Not a feed. A workspace." and "Select a claim, a source, a player or a hy… | read only; implies selecting claims, sources,… | /#canvas (workspace at /p… | GET /v1/customers/me, /v1/provide… | customer, provider connec… | session-cookie authentica… | `PARTIALLY_OPERATIONAL` † | apps/public-web/tests/context.test.ts :: permits the kinds … | a workspace with a URL-borne context model exists, but of the four object kin… |
| "Evidence, time, relationships and rights stop being separate screens and bec… | read only; implies four coordinated views ove… | /#canvas | POST /v1/rights/decide (rights vi… | rights decisions; session… | server-side | `PARTIALLY_OPERATIONAL` † | apps/public-web/tests/context.test.ts :: an object with not… | two of the four views are real (time via TemporalRail, rights via PermissionM… |
| H2 "Eleven outlets repeating one briefing is one source, not eleven." and "Co… | read only; implies the product will collapse … | /#evidence | none reachable from public-web | provenance graph (server-… | discovery layer is bootst… | `PARTIALLY_OPERATIONAL` † | tests/unit/test_independence.py :: test_four_outlets_rewrit… | the independence model is genuinely implemented and heavily tested server-sid… |
| "Every claim keeps its first source - A statement enters the graph attached t… | read only; implies a member can see a claim's… | /#evidence | none reachable from public-web | provenance graph (server-… | bootstrap-key only | `PARTIALLY_OPERATIONAL` † | tests/integration/test_query_provenance.py :: test_two_genu… | no customer-facing surface renders a claim or its origin |
| "Corroboration is traced, not counted - Independence is computed by walking e… | read only | /#evidence | none reachable from public-web | provenance graph (server-… | bootstrap-key only | `PARTIALLY_OPERATIONAL` † | tests/unit/test_independence.py :: test_diamond_derivation_… | implemented and tested server-side; unreachable from any customer session |
| "Corrections stay visible - The graph is append-only. A correction is a new r… | read only; implies a member can see what was … | /#evidence | none reachable from public-web | append-only provenance gr… | bootstrap-key only | `PARTIALLY_OPERATIONAL` † | tests/unit/test_truth_status.py :: test_successor_is_a_new_… | no correction history is renderable by a member |
| "Contradictions are surfaced, never filtered - Contested claims stay on scree… | read only; "stay on screen" names a screen | /#evidence | none reachable from public-web | provenance graph (server-… | bootstrap-key only | `PARTIALLY_OPERATIONAL` † | tests/integration/test_query_provenance.py :: test_conteste… | the query genuinely does not filter contested claims, but there is no screen … |
| "Unreachable citations are marked as such - Structurally it is support; evide… | read only; "the interface says which" names a… | /#evidence | none reachable from public-web | provenance graph stub rec… | bootstrap-key only | `PARTIALLY_OPERATIONAL` † | tests/integration/test_query_provenance.py :: test_a_stub_s… | the anatomy component can render an unretrievable origin and is unit-tested f… |
| "Your own subscription - Link a broadcaster account you already pay for. NQ-F… | link a broadcaster account | /#rights (destination wou… | POST /v1/providers/{id}/authorize… | provider_connections + en… | verified email required; … | `PARTIALLY_OPERATIONAL` † | tests/integration/test_customer_routes.py :: test_a_full_li… | the backend flow works end to end against the sandbox and is well tested, but… |
| "Journalists - Trace a transfer story to its first source and see who repeate… | read only; implies a journalist can do this t… | /#enterprise | none reachable from public-web | provenance graph + transf… | bootstrap-key only; a cus… | `PARTIALLY_OPERATIONAL` † | tests/integration/test_query_provenance.py :: test_four_out… | the capability exists server-side and is the strongest thing the project has … |
| "Agents - Representation history, contract context and market signals, each t… | read only | /#enterprise | none reachable from public-web | relationship graph (REPRE… | bootstrap-key only | `PARTIALLY_OPERATIONAL` † | tests/integration/test_query_relationships.py; tests/unit/t… | the relationship types genuinely exist in the ontology, but no customer route… |
| H2 "Everyone who has to be right about football." under eyebrow "Built for" | read only | /#enterprise | none | none | none | `PARTIALLY_OPERATIONAL` † | none | framing claim for four audience bullets, none of which carries a status tag w… |
| CTA button "Create an account" -> /signup | create a usable account | /signup | POST /v1/customers/signup | customer_accounts + email… | unauthenticated by design | `PARTIALLY_OPERATIONAL` † | scripts/smoke_web.py :: signup is accepted by the durable API; tests/integration/test_customer_routes.py :: test_signup_creates_an_unverified_account | account creation persists, but no verification mail can be delivered (Recordi… |
| CTA button "Compare membership" -> /pricing (second instance) | compare and choose a membership | /pricing | none - no membership-plans endpoi… | none | none | `PARTIALLY_OPERATIONAL` † | scripts/smoke_web.py :: /pricing renders | comparison renders; selection is impossible - no plan, upgrade or enquiry pat… |
| "NQ-FIN displays match video only through streams it is licensed or explicitl… | read only | all marketing routes | POST /v1/rights/decide (decision … | rights_decisions (decisio… | decision computed server-… | `PARTIALLY_OPERATIONAL` † | tests/unit/test_rights_decisions.py :: test_no_tier_grants_… | first half is vacuously satisfied (there is no video player and no fixture at… |
| Nav item "Live Intelligence" -> /#live | reach a live-intelligence product area | /#live | none | none | none (static public page) | `PARTIALLY_OPERATIONAL` † | scripts/smoke_web.py :: the landing narrative renders every beat | the anchor resolves, but a top-level nav item named for a product area whose … |
| Nav item "Tactical Analysis" -> /#tactical | reach a tactical-analysis product area | /#tactical | none | none | none (static public page) | `PARTIALLY_OPERATIONAL` † | scripts/smoke_web.py :: the landing narrative renders every beat | anchor resolves but the destination is a "Planned for M6.9" description; no a… |
| Button "Join NQ-FIN" -> /signup | create a working account and start using the … | /signup | POST /v1/customers/signup | customer_accounts + email… | unauthenticated by design… | `PARTIALLY_OPERATIONAL` † | scripts/smoke_web.py :: signup is accepted by the durable API; tests/integration/test_customer_routes.py :: test_signup_creates_an_unverified_account | the account is created and persisted, but the only EmailDelivery implementati… |
| "Sign out" button | end the session and return to the sign-in page | all routes under /portal | POST /v1/customers/logout | customer_session_revocati… | CSRF token from the custo… | `PARTIALLY_OPERATIONAL` † | tests/integration/test_customer_routes.py :: test_logout_revokes_only_this_session (backend only) | No web test and no smoke check exercises the rendered control or the cookie r… |
| CTA button "Start free" -> /signup | create a free account and begin using the pro… | /signup | POST /v1/customers/signup | customer_accounts + email… | unauthenticated by design | `PARTIALLY_OPERATIONAL` † | scripts/smoke_web.py :: signup is accepted by the durable API; tests/integration/test_customer_routes.py :: test_signup_creates_an_unverified_account | same blocker as "Join NQ-FIN": signupAction returns "Check your inbox for a v… |
| "Provenance on every claim" | read only; a Free member expects to see prove… | /pricing | none reachable from public-web | provenance graph (server-… | bootstrap-key only | `PARTIALLY_OPERATIONAL` † | tests/integration/test_query_provenance.py :: test_every_row_carries_its_explanation | the engine is real, but there are no claims in public-web and no route to the… |
| H2 "What NQ-FIN will and will not do with football video." plus "Each is enfo… | read only | /rights-and-licensing | none | none | n/a | `PARTIALLY_OPERATIONAL` † | none for the meta-claim itself | false for at least one of the six rules it introduces. "Annotations never alt… |
| "Video only through licensed or explicitly authorised streams - NQ-FIN never … | read only | /rights-and-licensing | POST /v1/rights/decide | entitlements, licences, d… | no tier grants video with… | `PARTIALLY_OPERATIONAL` † | tests/unit/test_rights_decisions.py :: test_no_tier_grants_… | the decision engine enforces it, but there is no video pipeline at all, so th… |
| "Metadata-only is a correct outcome - the product says so and delivers score,… | read only; a reader expects metadata coverage… | /rights-and-licensing | POST /v1/rights/decide returns FA… | decision records only - n… | server-side; metadata is … | `PARTIALLY_OPERATIONAL` † | tests/unit/test_rights_decisions.py :: test_metadata_is_a_f… | "the product says so" is true and demonstrably so. "and delivers score, clock… |
| H2 "The properties, and how you could check them." plus "Each item below desc… | read only; invites the reader to verify each … | /security | none | none | n/a | `PARTIALLY_OPERATIONAL` † | none for the meta-claim itself | at least three of the seven listed properties are not observable from outside… |
| "What exists today is the evidence graph, the truth-status machine, the sourc… | read only | /about | discovery and entity routes exist… | provenance graph, entity … | editorial and discovery r… | `PARTIALLY_OPERATIONAL` | tests/unit/test_truth_status.py :: test_every_status_has_an… | accurate as worded - it claims existence, not availability. Worth noting none… |
| "There is no agreement with any broadcaster. The only provider integration is… | read only | /about | GET /v1/providers | provider catalogue | unsupported providers ref… | `PARTIALLY_OPERATIONAL` | tests/unit/test_provider_linking.py :: test_a_real_broadcas… | none |
| "There is no recommendation rail, no infinite scroll and nothing competing fo… | read only | /#canvas | none | none | none | `PARTIALLY_OPERATIONAL` | apps/public-web/tests/fragmentation.test.ts :: no component… | none - this is a negative claim and it is structurally enforced |
| H2 "Three ways to watch, and one of them is honest about not watching." plus … | read only | /#rights | POST /v1/rights/decide | membership tier on custom… | tier and entitlement are … | `PARTIALLY_OPERATIONAL` | tests/unit/test_rights_decisions.py :: test_a_free_member_w… | the separation is genuinely enforced in the decision engine; the word "watch"… |
| Footer link "Rights and licensing" -> /rights-and-licensing | read the rights commitments | /rights-and-licensing | none | none | none (static public page) | `PARTIALLY_OPERATIONAL` | scripts/smoke_web.py :: /rights-and-licensing renders | none |
| Footer link "Security" -> /security | read the security properties | /security | none | none | none (static public page) | `PARTIALLY_OPERATIONAL` | scripts/smoke_web.py :: /security renders | none |
| Footer links "Company" -> /about and "Pricing" -> /pricing | reach the company and pricing pages | /about, /pricing | none | none | none (static public page) | `PARTIALLY_OPERATIONAL` | scripts/smoke_web.py :: /about renders; scripts/smoke_web.py :: /pricing renders | none |
| "All imagery on this site is original artwork generated by NQ-FIN; no club ma… | read only | all marketing routes | none | src/lib/assets.ts ASSET_R… | none | `PARTIALLY_OPERATIONAL` | apps/public-web/tests/assets.test.ts :: everything shipped … | none |
| Brand wordmark "NQ-FIN" | return to the landing page | / (all marketing routes) | none | none | none (static public page) | `PARTIALLY_OPERATIONAL` | scripts/smoke_web.py :: the landing page renders | none |
| Nav item "Platform" -> /#canvas | jump to the section explaining what the produ… | /#canvas | none | none | none (static public page) | `PARTIALLY_OPERATIONAL` | scripts/smoke_web.py :: the landing narrative renders every beat | none - the id="canvas" section exists on the landing page |
| Nav item "For Professionals" -> /#enterprise | jump to the audiences section | /#enterprise | none | none | none (static public page) | `PARTIALLY_OPERATIONAL` | scripts/smoke_web.py :: the landing narrative renders every beat | none for the link itself; the section it lands on is audited separately |
| Nav item "Pricing" -> /pricing | see prices and compare memberships | /pricing | none | none | none (static public page) | `PARTIALLY_OPERATIONAL` | scripts/smoke_web.py :: /pricing renders | route exists; the page carries no prices, which it states plainly |
| Nav item "Company" -> /about | read about the company | /about | none | none | none (static public page) | `PARTIALLY_OPERATIONAL` | scripts/smoke_web.py :: /about renders | none |
| Button "Sign in" -> /login | sign in to an existing account | /login | POST /v1/customers/login | customer_sessions (sessio… | server-side credential ch… | `PARTIALLY_OPERATIONAL` | scripts/smoke_web.py :: sign-in succeeds; tests/integration/test_customer_routes.py :: test_a_verified_member_signs_in_and_receives_a_secure_cookie | none for sign-in itself, but see the signup rows: no real email transport exi… |
| H2 "Membership buys tools. It never buys content." plus the sub paragraph | read only | /pricing | POST /v1/rights/decide | membership tier + entitle… | tier gate and entitlement… | `PARTIALLY_OPERATIONAL` | tests/unit/test_rights_decisions.py :: test_multiview_needs_the_tier_even_when_the_provider_permits_it; tests/integration/test_customer_routes.py :: test_a_free_member_with_provider_multiview_still_gets_no_multiview | none - this separation is real, enforced and tested |
| "Not yet priced" on every tier, plus the note "Nothing on this page is priced… | read only | /pricing | none | none - the domain deliber… | n/a | `PARTIALLY_OPERATIONAL` | scripts/smoke_web.py :: /pricing renders | accurate and correctly the only pricing statement made; note that it addresse… |
| Closing note "The only provider integration that exists today is a sandbox, n… | read only | /rights-and-licensing | GET /v1/providers | provider catalogue | an unsupported provider i… | `PARTIALLY_OPERATIONAL` | tests/unit/test_provider_linking.py :: test_the_only_suppor… | none - this is the most accurate statement on the marketing surface and direc… |
| "We never ask for a broadcaster password - There is no field anywhere in NQ-F… | read only | /rights-and-licensing | n/a | none | n/a | `PARTIALLY_OPERATIONAL` | tests/unit/test_provider_linking.py :: test_no_module_defin… | none - the brand names are permitted here only because they sit inside a nega… |
| "Every entitlement is enforced server-side - The API decides every permission… | read only | /rights-and-licensing | POST /v1/rights/decide | decision records; every d… | server-side only | `PARTIALLY_OPERATIONAL` | apps/public-web/tests/fragmentation.test.ts :: no client so… | none |
| "No club marks, competition marks or player likenesses - All imagery on this … | read only | /rights-and-licensing | none | src/lib/assets.ts ASSET_R… | a scene cannot render wit… | `PARTIALLY_OPERATIONAL` | apps/public-web/tests/assets.test.ts :: no asset depicts an… | none |
| "No broadcaster credential ever reaches NQ-FIN - There is no request model, f… | read only | /security | n/a | none | n/a | `PARTIALLY_OPERATIONAL` | tests/unit/test_provider_linking.py :: test_no_module_defin… | none - the structural test exists on both sides of the stack exactly as descr… |
| "Passwords are salted and never reversible - hashed with scrypt at per-hash s… | read only | /security | POST /v1/customers/signup, /login | password_hash column carr… | n/a | `PARTIALLY_OPERATIONAL` | tests/unit/test_customer_passwords.py :: test_the_same_pass… | none for the property; it is not externally observable as the page heading im… |
| "Sessions are stored as digests - What the database holds is a hash, not a us… | read only | /security | GET /v1/customers/sessions | customer_sessions storing… | session-cookie authentica… | `PARTIALLY_OPERATIONAL` | tests/unit/test_customer_passwords.py :: test_what_is_store… | none |
| "The browser holds one HttpOnly cookie - No API key, no editorial credential,… | read only | /security | POST /v1/customers/login | sealed provider tokens in… | all backend calls are mad… | `PARTIALLY_OPERATIONAL` | scripts/smoke_web.py :: the session cookie is HttpOnly; tes… | none |
| "Delegated authorisation is defended on all three axes - State, nonce and sin… | read only | /security | POST /v1/providers/{id}/authorize… | authorization state diges… | forged state refused, mis… | `PARTIALLY_OPERATIONAL` | tests/unit/test_provider_linking.py :: test_a_forged_state_… | none for the defence itself. Note it has only ever run against the sandbox pr… |
| "Return paths are an allow-list - The destination after linking is a value th… | read only | /security | POST /v1/providers/{id}/authorize | n/a | server-side allow-list of… | `PARTIALLY_OPERATIONAL` | tests/unit/test_provider_linking.py :: test_a_caller_suppli… | none |
| "Authorisation is server-side, always - Navigation is never treated as a perm… | read only | /security | POST /v1/rights/decide and every … | decision records | every permission computed… | `PARTIALLY_OPERATIONAL` | apps/public-web/tests/fragmentation.test.ts :: no client so… | none |

## Authentication

`UNAVAILABLE` 13 · `PARTIALLY_OPERATIONAL` 30 · `OPERATIONAL` 1 · **44 rows**

| Claim | Action | Route | Endpoint | Persistence | AuthZ | State | Evidence | Blocker |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Aside heading "Football intelligence with the evidence attached." | read only | /signup, /login, /verify-… | none — the evidence/provenance gr… | none from a customer sess… | none — no customer-author… | `UNAVAILABLE` | none | No customer-facing surface exposes a claim or its evidence chain. Additionall… |
| "Provenance, corrections and contradictions on every claim." | read only | /signup, /login, /verify-… | none | none from a customer sess… | none — no customer path t… | `UNAVAILABLE` | none | A signed-in member can reach no claim, no correction and no contradiction. Th… |
| "Rights-aware match access." | read only | /signup, /login, /verify-… | POST /v1/rights/decide exists, bu… | customer_rights_decisions… | session cookie; tier and … | `UNAVAILABLE` | none for "match access"; the decision engine alone is covered by tests/integration/test_customer_routes.py :: TestRightsRoute::test_a_free_member_with_no_entitlement_gets_metadata | No match domain: no fixtures, competitions, clubs, players or scores until M6… |
| "Tactical analysis that keeps its sources." | read only | /signup, /login, /verify-… | none | none | none | `UNAVAILABLE` | none | No tactical-analysis surface exists anywhere in apps/public-web. The portal h… |
| Signup lede: "Free membership. Scores, commentary and basic analysis from the… | read only — sets the expectation for what the… | /signup | none — no endpoint serves a score… | none | none | `UNAVAILABLE` | none | The most misleading string on the auth surface. There are no scores, no comme… |
| Success message "Check your inbox for a verification link." | go to their inbox and click a verification li… | /signup | POST /v1/customers/signup calls s… | email_verifications row i… | none | `UNAVAILABLE` | none — the only implementation of EmailDelivery is nqfin/customers/delivery.py :: RecordingDelivery, which appends to an in-process list. Backend tests read the token out of it (store[3].latest(...)); no test asserts a message leaves the process. | No email is ever sent by any deployment. src/nqfin/api/server.py :: create() … |
| Login hint, second clause: "Providers are linked from inside your account, by… | read only — but it promises a working link fl… | /login -> /portal/provide… | POST /v1/providers/{provider_id}/… | provider_authorizations, … | session cookie + CSRF hea… | `UNAVAILABLE` | none for the user path; the backend alone is covered by tes… | There is no control. linkProviderAction in src/lib/actions.ts is defined and … |
| Field "Verification code", prefilled from the ?token= query parameter | paste or arrive with the code from the verifi… | /verify-email?token=… | POST /v1/customers/verify-email | email_verifications looke… | none — unauthenticated by… | `UNAVAILABLE` | none for the user path | There is no way for a member to obtain a value for this field. The token reac… |
| Submit button "Send reset link" (busy "Sending…") and message "If that addres… | receive a password-reset link by email | /forgot-password | POST /v1/customers/password-reset… | password_resets row is wr… | none | `UNAVAILABLE` | none — no test asserts a message leaves the process; backen… | Nothing is sent. The button label and the message both assert a delivery that… |
| Field "Reset code", prefilled from the ?token= query parameter | paste or arrive with the code from the reset … | /reset-password?token=… | POST /v1/customers/password-reset… | password_resets looked up… | none — unauthenticated, o… | `UNAVAILABLE` | tests/integration/test_customer_routes.py :: TestPasswordReset::test_a_reset_token_works_once; TestConcurrency::test_reset_token_replay_succeeds_once — both obtain the token from the in-memory RecordingDelivery | No member can obtain a value for this field. The token exists only in the pro… |
| Failure note "Verify your email address to continue." | go and verify the address, then come back and… | /login | POST /v1/customers/login 403 when… | customer_status_events | sign-in refused until the… | `UNAVAILABLE` | tests/integration/test_customer_routes.py :: TestLogin::test_an_unverified_member_cannot_sign_in (proves the refusal, not the instruction) | This is the terminal state for every account created through the product, and… |
| Failure note "That verification link is no longer valid. Request a new one." | request a fresh verification link | /verify-email | POST /v1/customers/verify-email 4… | n/a | n/a | `UNAVAILABLE` | tests/integration/test_customer_routes.py :: TestSignupAndVerification::test_an_unknown_token_is_refused (proves the refusal, not the instruction) | "Request a new one" names an action the product does not offer. No resend-ver… |
| Failure note "That reset link is no longer valid. Request a new one." | go back to /forgot-password and request anoth… | /reset-password | POST /v1/customers/password-reset… | password_reset_consumptio… | n/a | `UNAVAILABLE` | tests/integration/test_customer_routes.py :: TestPasswordReset::test_a_reset_token_works_once (proves the refusal, not the instruction) | Unlike verification there is a route to request another, but it delivers noth… |
| Back link "← NQ-FIN" in the eyebrow above every auth form | return to the public landing page | /signup, /login, /verify-… | none | none | none | `PARTIALLY_OPERATIONAL` | scripts/smoke_web.py :: the landing page renders | The control is real — apps/public-web/src/app/(auth)/layout.tsx line 36 rende… |
| Signup field "Name" (optional, autoComplete=name) | supply a display name that will appear in the… | /signup | POST /v1/customers/signup (displa… | customer_accounts.display… | none — unauthenticated by… | `PARTIALLY_OPERATIONAL` | scripts/smoke_web.py :: the workspace shows the member's own name (but that account is created by calling the API directly, not by submitting this form) | No test submits this form. src/lib/actions.ts is explicitly excluded from vit… |
| Signup field "Email" (required, type=email, autoComplete=email) | supply the address the account is keyed on | /signup | POST /v1/customers/signup | customer_accounts.email (… | none — unauthenticated; d… | `PARTIALLY_OPERATIONAL` | tests/integration/test_customer_routes.py :: TestSignupAndVerification::test_a_duplicate_signup_is_indistinguishable_from_a_new_one; TestConcurrency::test_duplicate_signup_creates_one_account | Enumeration defence is real and tested at the API. Nothing tests it through t… |
| Signup field "Passphrase" with hint "At least 12 characters. Length is the on… | choose a password; expect rejection below 12 … | /signup | POST /v1/customers/signup -> nqfi… | customer_credentials.pass… | none — unauthenticated | `PARTIALLY_OPERATIONAL` | tests/integration/test_customer_routes.py :: TestSignupAndV… | The hint is accurate and the rule is enforced server-side. But the field has … |
| "Show" / "Hide" toggle beside every passphrase field | reveal the typed passphrase in plain text | /signup, /login, /reset-p… | none — client state only | none | none | `PARTIALLY_OPERATIONAL` | none | Works by inspection but nothing proves it. forms.tsx is not in the vitest cov… |
| Submit button "Create account" (busy label "Creating…") | create a usable NQ-FIN membership | /signup | POST /v1/customers/signup (201) | customer_accounts + custo… | none — unauthenticated by… | `PARTIALLY_OPERATIONAL` | tests/integration/test_customer_routes.py :: TestSignupAndVerification::test_signup_creates_an_unverified_account; scripts/smoke_web.py :: signup is accepted by the durable API (API called directly, not via this button) | The row is written, but the account it creates is permanently unusable: no em… |
| Footer: "Already have an account? Sign in" | navigate to /login | /signup | none | none | none | `PARTIALLY_OPERATIONAL` | scripts/smoke_web.py :: the sign-in page has NQ-FIN's own password field (proves /login renders) | The link exists (apps/public-web/src/app/(auth)/signup/page.tsx line 29, <Lin… |
| Login lede: "Your membership controls the tools. Content rights are separate." | read only — sets the expectation that tier ga… | /login | GET /v1/customers/me returns capa… | membership_subscriptions … | tier is read from stored … | `PARTIALLY_OPERATIONAL` | tests/integration/test_customer_routes.py :: TestRightsRoute::test_the_caller_cannot_name_their_own_tier; TestRightsRoute::test_a_free_member_with_provider_multiview_still_gets_no_multiview | The separation is real and well tested, but "the tools" do not exist: there i… |
| Login field "Email" (required, type=email, autoComplete=email) | identify the account to sign in to | /login | POST /v1/customers/login | read of customer_accounts… | none — unauthenticated; u… | `PARTIALLY_OPERATIONAL` | tests/integration/test_customer_routes.py :: TestLogin::test_a_wrong_password_and_an_unknown_address_answer_identically | Enumeration defence tested at the API only. No test submits this form, and no… |
| Login field "Passphrase" with Show/Hide (autoComplete=current-password) | supply the account password | /login | POST /v1/customers/login -> verif… | read of customer_credenti… | none — unauthenticated | `PARTIALLY_OPERATIONAL` | tests/integration/test_customer_routes.py :: TestLogin::test_a_verified_member_signs_in_and_receives_a_secure_cookie | autoComplete is correct here (this is the one place "current-password" is rig… |
| Submit button "Sign in" (busy label "Signing in…"), which on success navigate… | start an authenticated session and land in th… | /login -> /portal | POST /v1/customers/login (Set-Coo… | customer_sessions row per… | none to sign in; the issu… | `PARTIALLY_OPERATIONAL` | tests/integration/test_customer_routes.py :: TestLogin::tes… | Nothing exercises this button. smoke_web.py obtains its cookie by POSTing the… |
| Link "Forgot your passphrase?" | navigate to /forgot-password | /login -> /forgot-password | none | none | none | `PARTIALLY_OPERATIONAL` | none | The destination route is never fetched by smoke_web.py (it requests only /, /… |
| Link "No account? Create one" | navigate to /signup | /login -> /signup | none | none | none | `PARTIALLY_OPERATIONAL` | none | /signup is never requested by any test. smoke_web.py checks the landing, mark… |
| Login hint, first clause: "NQ-FIN never asks for a broadcaster password." | read only — an anti-phishing commitment | /login | none — provider auth is delegated… | none; delegated provider … | n/a | `PARTIALLY_OPERATIONAL` | tests/no-fabrication.test.ts :: no input anywhere could collect a provider password; tests/no-fabrication.test.ts :: the sign-in page offers no broadcaster button; scripts/smoke_web.py :: the sign-in page offers no broadcaster button | Two independent failures. (1) The evidence is misattributed. tests/no-fabrica… |
| Verify lede: "Verification is what lets you link a content provider. Linking … | read only — explains why verification gates l… | /verify-email | require_verified() on POST /v1/pr… | customer_status_events (A… | 403 EMAIL_NOT_VERIFIED be… | `PARTIALLY_OPERATIONAL` | tests/integration/test_customer_routes.py :: TestProviderLi… | The gate is real and tested. What it gates is not reachable: there is no wire… |
| Hint: "Taken from your verification link. It works once and then expires." | read only — a single-use and expiry guarantee | /verify-email | POST /v1/customers/verify-email; … | email_verification_consum… | none | `PARTIALLY_OPERATIONAL` | tests/integration/test_customer_routes.py :: TestSignupAndVerification::test_a_verification_token_works_once; TestConcurrency::test_simultaneous_verification_succeeds_once | "Works once" is genuinely enforced at the storage tier and tested under concu… |
| Submit button "Verify" (busy "Verifying…") and success message "Your email ad… | prove control of the address and unlock sign-… | /verify-email | POST /v1/customers/verify-email (… | email_verification_consum… | none — one-time token, no… | `PARTIALLY_OPERATIONAL` | tests/integration/test_customer_routes.py :: TestSignupAndV… | Backend is correct and tested; the control is unreachable because no token ca… |
| Link "Back to sign in" on /verify-email | navigate to /login | /verify-email -> /login | none | none | none | `PARTIALLY_OPERATIONAL` | none | /verify-email is never rendered by any test; the link is unverified even thou… |
| Forgot-password field "Email" (required, type=email) | name the address to reset | /forgot-password | POST /v1/customers/password-reset… | password_resets (sha256 d… | none — unauthenticated; r… | `PARTIALLY_OPERATIONAL` | tests/integration/test_customer_routes.py :: TestPasswordReset::test_a_raw_reset_token_never_appears_in_a_response | No frontend test submits this form; no test exercises the rate limit that is … |
| Link "Back to sign in" on /forgot-password | navigate to /login | /forgot-password -> /login | none | none | none | `PARTIALLY_OPERATIONAL` | none | /forgot-password is never rendered by any test. |
| Reset lede, first claim: "Every existing session ends when you do this." | read only — a revocation guarantee | /reset-password | POST /v1/customers/password-reset… | customer_session_revocati… | none — one-time token; cu… | `PARTIALLY_OPERATIONAL` | tests/integration/test_customer_routes.py :: TestPasswordReset::test_a_reset_revokes_every_existing_session | The behaviour is real and directly tested. It is unreachable in the product b… |
| Reset lede, second claim: "You will not be signed in automatically — the link… | read only — expect to sign in again after res… | /reset-password | POST /v1/customers/password-reset… | no session row created | n/a | `PARTIALLY_OPERATIONAL` | tests/integration/test_customer_routes.py :: TestPasswordRe… | True and tested at the API; the frontend action correspondingly does not redi… |
| Field "New passphrase" with hint "At least 12 characters." and Show/Hide | choose the replacement password | /reset-password | POST /v1/customers/password-reset… | customer_credentials appe… | none — one-time token | `PARTIALLY_OPERATIONAL` | tests/integration/test_customer_routes.py :: TestPasswordReset::test_the_new_password_works_and_the_old_one_does_not | Same PasswordField defect as signup: autoComplete is hardcoded "current-passw… |
| Submit button "Change passphrase" (busy "Saving…") and message "Password chan… | complete the reset and regain access | /reset-password | POST /v1/customers/password-reset… | password_reset_consumptio… | none — one-time token, no… | `PARTIALLY_OPERATIONAL` | tests/integration/test_customer_routes.py :: TestPasswordRe… | Backend is correct, single-use is enforced by a primary key and proven under … |
| Link "Back to sign in" on /reset-password | navigate to /login | /reset-password -> /login | none | none | none | `PARTIALLY_OPERATIONAL` | none | /reset-password is never rendered by any test. |
| Failure note "Those details do not match an account." (rendered in the form's… | read only — told the sign-in attempt failed w… | /login | POST /v1/customers/login 401 {"co… | rate_limit_events row rec… | identical response for un… | `PARTIALLY_OPERATIONAL` | tests/integration/test_customer_routes.py :: TestLogin::tes… | The non-disclosure property is tested at the API and deliberately preserved i… |
| Failure note "Choose a longer passphrase — at least 12 characters." | pick a longer password and resubmit | /signup, /reset-password | 422 from hash_password's WeakPass… | none — nothing is written… | n/a | `PARTIALLY_OPERATIONAL` | tests/integration/test_customer_routes.py :: TestSignupAndVerification::test_a_weak_password_is_refused | Accurate and enforced. Rendering is untested, and the requirement is not expr… |
| Failure note "Too many attempts. Wait a few minutes and try again." | wait a few minutes, then retry | /signup, /login, /verify-… | 429 from _limit() on every auth r… | rate_limit_events, subjec… | per-bucket allowances in … | `PARTIALLY_OPERATIONAL` | none — grep across tests/ for RATE_LIMITED, check_limit, rate_limit and ALLOWANCES returns nothing | Three separate problems. (1) No test anywhere exercises rate limiting. (2) Th… |
| Failure note "This deployment has no store configured and cannot accept chang… | read only — told the deployment is misconfigu… | /signup, /login, /verify-… | 503 from _engine(state) when AppS… | n/a | checked before any write … | `PARTIALLY_OPERATIONAL` | none for this code path through the auth forms | The 503 is the right answer and is raised before anything is written. No test… |
| Generic failure note "That request could not be completed." | read only — the catch-all shown for any unmap… | /signup, /login, /verify-… | n/a — raised client-side after a … | none | n/a | `PARTIALLY_OPERATIONAL` | none — src/lib/client.ts is named in vitest.config.ts's coverage exclude list and no test file imports it | The no-retry policy is deliberate and correct (retrying a login multiplies ra… |
| Forgot-password lede: "We answer the same way whether or not an account exist… | read only — a no-enumeration guarantee | /forgot-password | POST /v1/customers/password-reset… | rate_limit_events recorde… | none — unauthenticated by… | `OPERATIONAL` | tests/integration/test_customer_routes.py :: TestPasswordRe… | none — and src/lib/actions.ts :: requestResetAction reinforces it by returnin… |

## Portal shell and account

`UNAVAILABLE` 15 · `PARTIALLY_OPERATIONAL` 8 · `SANDBOX_OPERATIONAL` 5 · `OPERATIONAL` 38 · **66 rows**

| Claim | Action | Route | Endpoint | Persistence | AuthZ | State | Evidence | Blocker |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Command "Search matches, clubs and players" under the group "Not yet built", … | search football data | none | none | none | none | `UNAVAILABLE` † | tests/interaction.test.tsx :: "refuses to navigate to a blo… | Nothing exists behind it. This is correctly and explicitly labelled as unbuil… |
| "Saved contexts and investigations" · badge "Nothing saved" · "A context is s… | a reader is told that pinning exists and that… | /portal | none — there is no save/pin endpo… | none — no table, no colum… | none | `UNAVAILABLE` † | none | The sharpest piece of theatre on this surface. There is no pin control anywhe… |
| "Intelligence explorer — Internal preview" (caution tone) | a reader concludes an explorer exists and may… | none — no route in public… | none reachable by a customer; ent… | discovery-layer tables ex… | bootstrap API key only — … | `UNAVAILABLE` † | none | Nothing in this product exposes it, and no customer-authorised read path is d… |
| "Report exports — Planned · M8" | read only | /portal/reports states th… | none | none | none | `UNAVAILABLE` † | scripts/smoke_web.py :: "/portal/reports renders its real content" (asserts the page says "Nothing to export yet") | none — correctly labelled as planned, with no control and no sample behind it |
| "Tactical video analysis — Planned · M6.9" | read only | none | none | none | none | `UNAVAILABLE` † | none | none — correctly labelled as planned and offers no control |
| "Live command centre — Planned · M6.11" | read only | none | none | none | none | `UNAVAILABLE` † | none | none — correctly labelled as planned and offers no control |
| "Real broadcaster integrations — Each needs a signed agreement" | read only | none | GET /v1/providers returns exactly… | none | none | `UNAVAILABLE` † | scripts/smoke_web.py :: "/portal/providers offers no broadcaster NQ-FIN has no agreement with"; tests/no-fabrication.test.ts :: "no unsupported provider appears" | none — this is the honest statement, and it is enforced by tests that ban bro… |
| "The match domain · no content exists behind these yet" with badge "Planned ·… | read only | /portal | none | none | assertPopulatable in lib/… | `UNAVAILABLE` † | tests/no-fabrication.test.ts :: "the portal states plainly … | none — labelled, inert, and defended by a runtime guard |
| "Fixtures — scheduled matches with venues and kick-off times" · M6.5 | read only | none | none | none | none | `UNAVAILABLE` † | tests/no-fabrication.test.ts :: "no fabricated football object appears" | none — description only, not a control |
| "Competitions — leagues, cups and seasons" · M6.5 | read only | none | none | none | none | `UNAVAILABLE` † | tests/no-fabrication.test.ts :: "no fabricated football object appears" | none — description only, not a control |
| "Line-ups — starting elevens, benches and late changes" · M6.5 | read only | none | none | none | none | `UNAVAILABLE` † | tests/no-fabrication.test.ts :: "no fabricated football object appears" | none — description only, not a control |
| "Live score state — score and the official match clock" · M6.5 | read only | none | none | none | none | `UNAVAILABLE` † | tests/no-fabrication.test.ts :: "no scoreline pattern is rendered anywhere" | none — description only; the accompanying test bans any rendered scoreline |
| "Match events — goals, cards, substitutions and VAR decisions" · M6.5 | read only | none | none | none | none | `UNAVAILABLE` † | tests/no-fabrication.test.ts :: "no fabricated football object appears" | none — description only, not a control |
| "Provider disagreement — where two feeds time one event differently" · M6.5 | read only | none | none | none | none | `UNAVAILABLE` † | none | Description only. Note this one names a capability with no counterpart anywhe… |
| Action button "Link with the provider" on the sandbox provider object | start the delegated authorisation with the pr… | /portal/providers | POST /v1/providers/{provider_id}/… | provider_authorizations_t… | require_csrf + require_ve… | `UNAVAILABLE` † | tests/objects.test.ts :: "an unimplemented integration cannot be linked and explains why" and "an already-linked provider offers no second link" cover only the two blocked branches; tests/interaction.test.tsx :: "renders an available action as a link and a blocked one as a disabled control" only ever supplies an available action that has an href, so the live branch is untested | The action sets available: true but supplies no href. ActionSet renders href-… |
| Search field, placeholder "Search the workspace, jump to a context, inspect r… | type to search the workspace's contents | all routes under /portal | none — the filter runs entirely i… | none | none | `PARTIALLY_OPERATIONAL` † | tests/interaction.test.tsx :: "says plainly that it does no… | It is a substring filter over the eight static command labels supplied by por… |
| "Licensed video — None applies" | read only | all routes under /portal | none — this item never calls /v1/… | none | none — constant text | `PARTIALLY_OPERATIONAL` † | scripts/smoke_web.py :: "the status bar states plainly that no licensed video applies" (asserts only that the literal string is present) | The most load-bearing status fact in the product is a constant, not a computa… |
| "⌘K" glyph at the right of the status bar | a reader would expect this to open a command/… | all routes under /portal | none | none | none | `PARTIALLY_OPERATIONAL` † | tests/interaction.test.tsx :: "opens on Cmd-K and takes focus" | The glyph has no click handler and there is no other pointer affordance anywh… |
| "Providers with a working integration — N" | read only | /portal | GET /v1/providers | none (the catalogue is a … | Session cookie. | `PARTIALLY_OPERATIONAL` † | none | The count is the raw length of the API response, not a count filtered on `imp… |
| Band heading "System capabilities · shown as implemented, not as intended" | read only — the heading is a truth claim abou… | /portal | none — the list is a hardcoded co… | none | none | `PARTIALLY_OPERATIONAL` † | none — no test asserts any entry in CAPABILITIES matches reality | The heading promises the list reflects implementation, but the list is a hand… |
| "Provider linking (sandbox) — Available" (verified tone) | a reader concludes they can link the sandbox … | /portal (the capability w… | POST /v1/providers/{provider_id}/… | provider_authorizations_t… | require_csrf + require_ve… | `PARTIALLY_OPERATIONAL` † | tests/unit/test_provider_linking.py :: test_a_sealed_token_does_not_contain_the_token (backend only); no web test and no smoke check exercises linking | linkProviderAction exists in lib/actions.ts but is wired to nothing. The only… |
| "Session and device management — Available" (verified tone) | a reader concludes they can manage — i.e. rev… | /portal (the capability w… | GET /v1/customers/sessions works;… | customer_sessions_table, … | CSRF header required on D… | `PARTIALLY_OPERATIONAL` † | scripts/smoke_web.py :: "the temporal rail is populated from real session timestamps" (listing only) | sessionObject in lib/objects.ts builds an empty actions array and revokeSessi… |
| Action "Connect a provider" (or, when unverified, a disabled control reading … | connect a content provider to the account | /portal and /portal/accou… | POST /v1/providers/{provider_id}/… | provider_authorizations_t… | require_csrf + require_ve… | `PARTIALLY_OPERATIONAL` † | tests/objects.test.ts :: "an unverified account blocks prov… | The verified branch is a link to /portal/providers, where the "Link with the … |
| Command "Open the evidence rail" under "Surfaces", with the key hint "ev" | open a rail showing the evidence behind what … | /portal?ev=1 | POST /v1/rights/decide (the rail'… | rights_decisions_table (t… | Session cookie; reason co… | `PARTIALLY_OPERATIONAL` | none for the rail or the ev=1 flow — tests/interaction.test.tsx only covers EvidenceEntry in isolation ("marks an origin nobody can retrieve rather than showing it as evidence"); tests/context.test.ts :: "opening evidence changes only the rail" tests the query helper, not this page | The rail only ever carries the synthetic probe's reason codes, and only on /p… |
| "What you may do · decided by the rights service" with the decision word (FAL… | read only | /portal | POST /v1/rights/decide | rights_decisions_table (e… | Customer and tier come fr… | `PARTIALLY_OPERATIONAL` | scripts/smoke_web.py :: "a free member with no entitlement … | Exercised only against cmp_not_a_real_competition / fix_not_a_real_fixture. L… |
| Permission map with five rows — live view, replay, record, export clip, multi… | read what this account may do | /portal | POST /v1/rights/decide | rights_decisions_table | Permissions map is exhaus… | `PARTIALLY_OPERATIONAL` | scripts/smoke_web.py :: "the permission map has one row per… | Every row is genuinely server-decided (verified: the engine returns all Viewi… |
| "Rights decisions — Available" (verified tone) | a reader concludes the rights engine answers … | /portal, /portal/rights | POST /v1/rights/decide | rights_decisions_table (e… | Customer, tier and entitl… | `PARTIALLY_OPERATIONAL` | scripts/smoke_web.py :: "a free member with no entitlement gets FALLBACK on every action"; tests/fragmentation.test.ts :: "no client source decides a permission for itself" | Genuinely works, but can only be asked about deliberately fake subjects until… |
| Evidence panel: heading "Evidence", a "close" link, one entry per rights reas… | read the evidence behind the decision on scre… | /portal?ev=1 | POST /v1/rights/decide (reason_co… | rights_decisions_table | Session cookie; reason co… | `PARTIALLY_OPERATIONAL` | tests/objects.test.ts :: "every reason code becomes evidenc… | Reachable only through the command surface, which is itself keyboard-only. Po… |
| "Membership is what NQ-FIN sells you. It is never what a broadcaster licensed… | read only | /portal/account | GET /v1/customers/me | membership_subscriptions_… | Session cookie; PlatformC… | `PARTIALLY_OPERATIONAL` | tests/objects.test.ts :: "states plainly that tools and con… | none |
| "{Tier} membership · what NQ-FIN provides" with state badge "Current" | read only | /portal/account | GET /v1/customers/me | membership_subscriptions_… | Tier read from stored sub… | `PARTIALLY_OPERATIONAL` | scripts/smoke_web.py :: "/portal/account renders its real content" | No control anywhere to change, upgrade or cancel a tier — correctly, since no… |
| Facts block listing each included capability with the value "included" | read only | /portal/account | GET /v1/customers/me (capabilitie… | membership_subscriptions_… | Capabilities derived serv… | `PARTIALLY_OPERATIONAL` | tests/objects.test.ts :: "names its own coverage boundary rather than implying completeness" | The listed capability names are platform capabilities (e.g. LIVE_SCORE, TEXT_… |
| Informational warning: "Membership buys tools. It does not buy content — the … | read only | /portal/account | none | none | n/a | `PARTIALLY_OPERATIONAL` | tests/objects.test.ts :: "states plainly that tools and con… | none |
| Coverage band: "N platform capabilities are included at this tier." with the … | read only | /portal/account | GET /v1/customers/me | membership_subscriptions_… | n/a | `PARTIALLY_OPERATIONAL` | tests/objects.test.ts :: "names its own coverage boundary r… | none |
| "What this application holds in your browser — one HttpOnly session cookie" | read only | /portal/account | POST /v1/customers/login issues t… | customer_sessions_table | Server-only client (lib/c… | `PARTIALLY_OPERATIONAL` | scripts/smoke_web.py :: "the session cookie is HttpOnly", "the session cookie is SameSite", "the session cookie is scoped to the whole origin" | The smoke checks verify the API's cookie, not the one public-web re-issues in… |
| "Broadcaster credentials — never requested, never stored" | read only | /portal/account | none — the authorize flow is a de… | none by design | n/a | `PARTIALLY_OPERATIONAL` | tests/no-fabrication.test.ts :: "no input anywhere could collect a provider password", "the only password fields belong to NQ-FIN's own sign-in", "the sign-in page offers no broadcaster button"; scripts/smoke_web.py :: "the sign-in page offers no broadcaster button" | none — enforced by source-scanning tests rather than by convention |
| "Delegated provider tokens — encrypted server-side, never sent to the browser" | read only | /portal/account | POST /v1/providers/{provider_id}/… | provider_connections_tabl… | Token sealed at rest and … | `PARTIALLY_OPERATIONAL` | tests/unit/test_provider_linking.py :: test_a_sealed_token_does_not_contain_the_token, test_two_seals_of_one_token_differ; tests/integration/test_customer_routes.py :: test_the_delegated_token_is_encrypted_at_rest | The mechanism is real and tested, but no member can currently produce a deleg… |
| Command "My Football Intelligence Space" under "Contexts" | jump to /portal | /portal | GET /v1/customers/me and the Spac… | read-only | Portal layout redirects a… | `PARTIALLY_OPERATIONAL` | tests/interaction.test.tsx :: "leaves after a selection rather than staying open" | none |
| Command "Rights and entitlements" under "Contexts" | jump to /portal/rights | /portal/rights | GET /v1/entitlements, POST /v1/ri… | provider_entitlements_tab… | Session cookie; decisions… | `PARTIALLY_OPERATIONAL` | scripts/smoke_web.py :: "/portal/rights renders its real content" | none |
| Command "Sources and providers" under "Contexts" | jump to /portal/providers | /portal/providers | GET /v1/providers | provider_connections_tabl… | Session cookie. | `PARTIALLY_OPERATIONAL` | scripts/smoke_web.py :: "/portal/providers renders its real content" | Destination reachable; its only action is inert. |
| Command "Devices and sessions" under "Contexts" | jump to /portal/sessions | /portal/sessions | GET /v1/customers/sessions | customer_sessions_table | Session cookie; own sessi… | `PARTIALLY_OPERATIONAL` | scripts/smoke_web.py :: "/portal/sessions renders its real content" | none |
| Command "Account" under "Contexts" | jump to /portal/account | /portal/account | GET /v1/customers/me | customer_accounts_table | Session cookie. | `PARTIALLY_OPERATIONAL` | scripts/smoke_web.py :: "/portal/account renders its real content" | none |
| Command "Reports" under "Contexts" | jump to /portal/reports | /portal/reports | none | none | Portal layout requires a … | `PARTIALLY_OPERATIONAL` | scripts/smoke_web.py :: "/portal/reports renders its real content" | Navigates to a page that states the capability does not exist. |
| Footer legend "↑↓ move  ↵ open  esc close" | drive the command surface by keyboard alone | all routes under /portal | none | none | none | `PARTIALLY_OPERATIONAL` | tests/interaction.test.tsx :: "is navigable by keyboard alone, end to end" and "closes on escape and returns focus to whatever opened it" | none |
| Empty state: "Nothing here matches "…". The command surface reaches what this… | read only | all routes under /portal | none | none | none | `PARTIALLY_OPERATIONAL` | tests/interaction.test.tsx :: "says plainly that it does no… | Accurate about football data; still overstates "reaches what this account act… |
| Dock item "Space" (glyph ◈) | navigate to the intelligence space | /portal | GET /v1/customers/me, GET /v1/pro… | read-only; rights_decisio… | Portal layout redirects a… | `PARTIALLY_OPERATIONAL` | scripts/smoke_web.py :: "the dock offers the Space context" and "the workspace renders for a signed-in member" | none |
| Dock item "Rights" (glyph ⊞) | navigate to rights and entitlements | /portal/rights | GET /v1/entitlements, POST /v1/ri… | provider_entitlements_tab… | Session cookie; the right… | `PARTIALLY_OPERATIONAL` | scripts/smoke_web.py :: "/portal/rights renders its real content" | none |
| Dock item "Sources" (glyph ⇄) | navigate to the providers you can link | /portal/providers | GET /v1/providers | provider_connections_tabl… | Session cookie required b… | `PARTIALLY_OPERATIONAL` | scripts/smoke_web.py :: "/portal/providers renders its real content" | Navigation works, but the only action on the destination page is an inert but… |
| Dock item "Devices" (glyph ▤) | navigate to devices and sessions | /portal/sessions | GET /v1/customers/sessions | customer_sessions_table, … | Session cookie; the endpo… | `PARTIALLY_OPERATIONAL` | scripts/smoke_web.py :: "/portal/sessions renders its real content" and "the temporal rail is populated from real session timestamps" | Read-only destination: sessionObject in objects.ts builds an empty actions ar… |
| Dock item "Account" (glyph ◐) | navigate to the account context | /portal/account | GET /v1/customers/me | customer_accounts_table, … | Session cookie; portal la… | `PARTIALLY_OPERATIONAL` | scripts/smoke_web.py :: "/portal/account renders its real content" | none |
| Dock item "Reports" (glyph ▦) | navigate to reports | /portal/reports | none — the page is static and cal… | none | Portal layout requires a … | `PARTIALLY_OPERATIONAL` | scripts/smoke_web.py :: "/portal/reports renders its real content" | Navigation is real; the reporting capability behind it does not exist. The de… |
| "Membership" label with the tier word (e.g. "free") as a state badge | read only | all routes under /portal | GET /v1/customers/me | customer_accounts_table +… | Session cookie required; … | `PARTIALLY_OPERATIONAL` | scripts/smoke_web.py :: "the status bar shows the tier the account really holds" | none |
| "Account" label with the account standing (e.g. "active", "pending verificati… | read only | all routes under /portal | GET /v1/customers/me | customer_accounts_table, … | Session cookie required; … | `PARTIALLY_OPERATIONAL` | scripts/smoke_web.py :: "the status bar shows account stand… | none |
| "Select a permission to see which factor decided it." — expanding a row shows… | press a permission row to see why it was deci… | /portal | POST /v1/rights/decide (reason_co… | rights_decisions_table | Labelling only — the comp… | `PARTIALLY_OPERATIONAL` | tests/interaction.test.tsx :: "names the factor that decide… | none |
| "This is a probe against the live rights service using a deliberately non-exi… | read only | /portal | POST /v1/rights/decide | rights_decisions_table | n/a | `PARTIALLY_OPERATIONAL` | tests/no-fabrication.test.ts :: "the rights probe uses iden… | none — this is the disclosure that keeps the band above honest |
| "Connected sources" with a badge reading "None linked" or "N verified" | read only | /portal | GET /v1/providers | provider_connections_table | Session cookie; connectio… | `PARTIALLY_OPERATIONAL` | none — no unit test and no smoke check covers this band | Always "None linked" in practice, because no control exists that could produc… |
| "Entitlements recorded for you — N" | read only | /portal | GET /v1/entitlements | provider_entitlements_tab… | Session cookie; own entit… | `PARTIALLY_OPERATIONAL` | none for this band; scripts/smoke_web.py :: "/portal/rights renders its real content" covers the same endpoint on the rights context | No test names this counter. |
| "No provider entitlement recorded here is evidence that none exists elsewhere… | read only | /portal | none | none | n/a | `PARTIALLY_OPERATIONAL` | tests/no-fabrication.test.ts :: "no input anywhere could co… | none — the claim is enforced by a test that scans every source file |
| Link "Review sources" | go to the providers context | /portal → /portal/provide… | GET /v1/providers | provider_connections_tabl… | Session cookie. | `PARTIALLY_OPERATIONAL` | scripts/smoke_web.py :: "/portal/providers renders its real content" | none — it promises review, which is all the destination offers |
| Link "Inspect rights" | go to the rights context | /portal → /portal/rights | GET /v1/entitlements, POST /v1/ri… | provider_entitlements_tab… | Session cookie; decisions… | `PARTIALLY_OPERATIONAL` | scripts/smoke_web.py :: "/portal/rights renders its real content" | none |
| "Everything here is read from your account on this request. Membership contro… | read only | /portal | GET /v1/customers/me, GET /v1/pro… | read-only | Session cookie forwarded … | `PARTIALLY_OPERATIONAL` | tests/objects.test.ts :: "membership is related to the acco… | none |
| Account object header: display name / email, with the account status as a sta… | read only | /portal and /portal/accou… | GET /v1/customers/me | customer_accounts_table | Session cookie; status is… | `PARTIALLY_OPERATIONAL` | tests/objects.test.ts :: "every status maps to a distinct w… | none |
| Facts block: "Account" (customer id), "Membership" (tier word), "Capabilities… | read only | /portal and /portal/accou… | GET /v1/customers/me | customer_accounts_table, … | Session cookie. | `PARTIALLY_OPERATIONAL` | scripts/smoke_web.py :: "the workspace shows the member's o… | "N included" is a count with no way to see what the N are on this surface; th… |
| Confidence band: "Established" with basis "Read from your account record on t… | read only | /portal and /portal/accou… | GET /v1/customers/me | customer_accounts_table | Session cookie. | `PARTIALLY_OPERATIONAL` | tests/interaction.test.tsx :: "states confidence as a word … | none |
| Blocking warning when unverified: "This address is not verified. Verification… | read only | /portal and /portal/accou… | GET /v1/customers/me; the constra… | customer_accounts_table, … | Verification is enforced … | `PARTIALLY_OPERATIONAL` | tests/objects.test.ts :: "an unverified account blocks prov… | none |
| Relationship: "governs → {Tier} membership — determines which tools NQ-FIN pr… | read only | /portal and /portal/accou… | GET /v1/customers/me | membership_subscriptions_… | Session cookie. | `PARTIALLY_OPERATIONAL` | tests/objects.test.ts :: "membership is related to the acco… | none |
| Action "Review sessions" | go to the sessions list | /portal and /portal/accou… | GET /v1/customers/sessions (on th… | customer_sessions_table | Session cookie; own sessi… | `PARTIALLY_OPERATIONAL` | tests/interaction.test.tsx :: "renders an available action as a link and a blocked one as a disabled control" | none |

## Portal capability contexts

`UNAVAILABLE` 11 · `PARTIALLY_OPERATIONAL` 18 · `OPERATIONAL` 3 · **32 rows**

| Claim | Action | Route | Endpoint | Persistence | AuthZ | State | Evidence | Blocker |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Enabled button labelled "Link with the provider" | Press it to start provider authorisation. It now does. | /portal/providers | POST /v1/providers/{provider_id}/authorize | provider_authorizations, provider_connections | session + CSRF; verified email | `SANDBOX_OPERATIONAL` | e2e/provider-linking.spec.ts :: connect, approve, and the entitlement is really there | Sandbox provider only; a real broadcaster needs a signed agreement. |
| Caution · "The provider has asked you to sign in again before this entitlemen… | Sign in again with the provider. There is no … | /portal/providers | POST /v1/providers/{provider_id}/… | provider_connections.stat… | require_csrf + require_ve… | `UNAVAILABLE` | tests/objects.test.ts :: reauthentication is surfaced as an… | The warning instructs the member to take an action the product provides no wa… |
| Caution · "This integration is listed but not implemented. Nothing can be lin… | read only | /portal/providers | GET /v1/providers (implemented fl… | none — hardcoded implemen… | CustomerDep | `UNAVAILABLE` | tests/objects.test.ts :: an unimplemented integration canno… | Dead branch in practice: the backend only ever returns implemented=True, so t… |
| "Report exports · every figure traceable to the claim behind it" with badge "… | read only — nothing is pressable | /portal/reports | none | none | none | `UNAVAILABLE` | scripts/smoke_web.py :: /portal/reports uses the unified ob… | Honest as presented — no toolbar, no sample, no disabled export button. One c… |
| Six rows — PDF, DOCX, PPTX, XLSX, CSV, JSON — each with the meta value "M8" | Read as: these six formats are the planned ex… | /portal/reports | none for any of the six | none | none | `UNAVAILABLE` | none — no test asserts these rows are inert or that they carry a milestone marker | Each format is a distinct forward-looking claim with nothing behind it. They … |
| h1 "Nothing to export yet" + "Reporting turns an investigation into a documen… | read only | /portal/reports | none — no report endpoint exists | none | portal layout requires a … | `UNAVAILABLE` | scripts/smoke_web.py :: /portal/reports renders its real co… | Correctly presented. The page states the feature does not exist rather than i… |
| "Device" listed as one of the five factors that can decide a permission | read only — a member reading this expects tha… | /portal/rights | POST /v1/rights/decide | customer_sessions / custo… | rights.py:192 and :231 co… | `UNAVAILABLE` | none for the product path. The domain rule is exercised only by unit tests that construct RightsRequest directly (tests/unit/test_rights_decisions.py); no test drives it through POST /v1/rights/decide. | decide_rights in src/nqfin/api/routers/customers.py:1062 builds RightsRequest… |
| Section labelled "When these entitlements were verified and when they lapse" | Scrub the rail to read entitlement state at a… | /portal/rights | GET /v1/entitlements (verified_at… | provider_entitlements.ver… | CustomerDep | `UNAVAILABLE` | none at this route — temporal.test.tsx tests the component in isolation, never against entitlement data | marks is empty for every member who holds no entitlement, and TemporalRail re… |
| Clickable rail dots, header text that switches from "reading current state" t… | Scrub to an instant and see the page's state … | /portal/sessions, /portal… | none — no endpoint accepts an as-… | none — no bitemporal read… | none | `UNAVAILABLE` | tests/temporal.test.tsx :: writes only the instant into the… | No page reads `t`. Grep of src/app shows searchParams consumed only by /porta… |
| "Concurrency limits are set by whoever licensed the content, not by NQ-FIN, a… | read only — read as a statement that having m… | /portal/sessions | POST /v1/rights/decide — the rout… | customer_sessions exists;… | licence.max_concurrent_se… | `UNAVAILABLE` | none through the API. tests/integration/test_concurrency_an… | False as shipped. decide_rights never populates active_device_count, so it is… |
| State badges "Current" / "Active" / "Revoked"; sessionObject renders actions:… | A member reviewing "what is signed in as me" … | /portal/sessions | DELETE /v1/customers/sessions/{se… | customer_session_revocati… | a session may only be rev… | `UNAVAILABLE` | none in the web app. Backend only: tests/integration/test_c… | revokeSessionAction is defined in src/lib/actions.ts:144 and referenced by no… |
| "None available" badge + "No provider catalogue is available right now. A bro… | read only | /portal/providers | GET /v1/providers failure path | none | none | `PARTIALLY_OPERATIONAL` | none — no test renders SourcesContext at all, and smoke_web… | The branch is unreachable against the real API (list_providers always returns… |
| h1 "Providers you can link" under kindline "Sources" | Read as: this page is where I link a provider… | /portal/providers | GET /v1/providers (catalogue read… | provider_connections / pr… | CustomerDep — cookie sess… | `PARTIALLY_OPERATIONAL` | scripts/smoke_web.py :: /portal/providers renders its real content | The catalogue read is real, but the headline promises an action the page cann… |
| "You sign in with the provider, never with NQ-FIN. We never ask for, receive,… | read only | /portal/providers | none — statement about the product | none | none needed; enforced str… | `PARTIALLY_OPERATIONAL` | tests/no-fabrication.test.ts :: no input anywhere could col… | The security half is true, but the first clause describes a flow the product … |
| "Only providers with a working integration are listed." + gap "A broadcaster … | read only | /portal/providers | GET /v1/providers | none | none | `PARTIALLY_OPERATIONAL` | tests/objects.test.ts :: states that absence from the list … | The gap sentence is genuinely covered — tests/objects.test.ts:188 asserts kno… |
| "Integration: sandbox", "Authorisation: delegated_redirect", "Territories: GB… | read only | /portal/providers | GET /v1/providers | none — constants on Provi… | CustomerDep | `PARTIALLY_OPERATIONAL` | tests/no-fabrication.test.ts :: the provider list is render… | The values do render ("IntegrationsandboxAuthorisationdelegated_redirectTerri… |
| "NQ-FIN Sandbox Provider · sandbox-provider" with a state badge rendering the… | read only | /portal/providers | GET /v1/providers | provider_connections (sta… | CustomerDep — the catalog… | `PARTIALLY_OPERATIONAL` | tests/objects.test.ts :: a linked-but-unverified connection… | The band renders (verified by rendering: "NQ-FIN Sandbox Provider · sandbox-p… |
| Blocking · "Verify your email address before linking a provider. This is enfo… | Read as: the control below is live and the AP… | /portal/providers | POST /v1/providers/{provider_id}/… | customer_accounts.verifie… | require_csrf(customer, cs… | `PARTIALLY_OPERATIONAL` | tests/integration/test_customer_routes.py :: test_authoriza… | The sentence "not by hiding the control" is self-refuting here: there is no w… |
| "None recorded" badge + "No entitlement is recorded against this account. Tha… | read only | /portal/rights | GET /v1/entitlements | nqfin_entitlement_grants … | CustomerDep — entitlement… | `PARTIALLY_OPERATIONAL` | none for this branch — smoke_web.py asserts only that /port… | This is the branch every real member sees, and it is the untested one. The wo… |
| "Permission map · for your account, right now" with a badge showing the liter… | read only | /portal/rights | POST /v1/rights/decide with fixtu… | rights_decisions row appe… | CustomerDep; tier read fr… | `PARTIALLY_OPERATIONAL` | scripts/smoke_web.py :: a free member with no entitlement g… | The subtitle says "for your account, right now" and omits what /portal/page.t… |
| "Unavailable" badge + an ApiError userFacing sentence in place of the map | read only | /portal/rights | POST /v1/rights/decide failure pa… | none | none | `PARTIALLY_OPERATIONAL` | none — no test renders RightsContext, and smoke_web.py never induces a decide failure | The error branch fails safe (no permission is shown) but has no executable ev… |
| "Decided by the rights service · mode METADATA_ONLY" (+ " · via {provider}" w… | read only | /portal/rights | POST /v1/rights/decide (mode, pro… | rights_decisions.mode / p… | values reproduced verbati… | `PARTIALLY_OPERATIONAL` | tests/objects.test.ts :: every reason code becomes evidence… | The named test_evidence does not cover this path. Both cited tests (tests/obj… |
| Definition list: Membership / Provider entitlement / Jurisdiction / Device / … | Expand and collapse. Genuinely interactive, b… | /portal/rights | POST /v1/rights/decide | rights_decisions.reason_c… | REASON_FACTOR is a labell… | `PARTIALLY_OPERATIONAL` | tests/interaction.test.tsx :: only one explanation is open … | Expansion is the entire interactive surface of the rights context — there is … |
| h1 "What you hold, and what it permits" under kindline "Rights" | read only | /portal/rights | GET /v1/entitlements + POST /v1/r… | nqfin_entitlement_grants,… | CustomerDep on both calls… | `PARTIALLY_OPERATIONAL` | scripts/smoke_web.py :: /portal/rights renders its real content; tests/integration/test_customer_routes.py :: test_the_caller_cannot_name_their_own_tier | The h1 renders and is checked live (scripts/smoke_web.py:359-369), and test_t… |
| "Every outcome below is decided server-side. Nothing on this page computes a … | read only | /portal/rights | POST /v1/rights/decide | rights_decisions (every d… | decide() runs entirely in… | `PARTIALLY_OPERATIONAL` | tests/fragmentation.test.ts :: the permission matrix reads … | The grant bit is genuinely server-only — decision.permissions[action] === tru… |
| Entitlement card: provider name or "Direct NQ-FIN licence", state "Time-limit… | read only | /portal/rights | GET /v1/entitlements | provider_entitlements / n… | CustomerDep | `PARTIALLY_OPERATIONAL` | tests/objects.test.ts :: records confirmation and expiry as… | The renderer is correct and unit-tested, but no user can ever populate it thr… |
| "Select any permission to see which of membership, provider entitlement, juri… | Click a permission and learn what decided THA… | /portal/rights | POST /v1/rights/decide — a single… | rights_decisions.reason_c… | reason codes emitted serv… | `PARTIALLY_OPERATIONAL` | tests/interaction.test.tsx :: names the factor that decided… | `attributed` and `unattributed` are computed once from decision.reason_codes … |
| Per row: "Allowed" (verified), "Fallback" (caution) or "Not granted" (refused) | read only | /portal/rights | POST /v1/rights/decide — permissi… | rights_decisions.permissi… | a key the server did not … | `PARTIALLY_OPERATIONAL` | tests/interaction.test.tsx :: calls a fallback a fallback rather than a denial; tests/interaction.test.tsx :: treats a permission the server did not state as absent, never as granted | Two of the three words are evidenced: tests/interaction.test.tsx:225 ("calls … |
| Five rows: "live view", "replay", "record", "export clip", "multiview" | Read as: these are the actions I can be permi… | /portal/rights | POST /v1/rights/decide — one call… | rights_decisions | server-side decide(); per… | `PARTIALLY_OPERATIONAL` | tests/interaction.test.tsx :: renders one map rather than a card per permission; scripts/smoke_web.py :: the permission map has one row per action | Of the eleven actions you asked about, five are displayed and ZERO are select… |
| "Not established" / "Established" with basis "A link alone is not an entitlem… | read only | /portal/providers | GET /v1/providers (connection_sta… | provider_connections.stat… | CustomerDep | `OPERATIONAL` | tests/objects.test.ts :: a linked-but-unverified connection… | none — this is the one distinction the surface gets exactly right |
| h1 "Where this account is signed in" under kindline "Devices", followed by on… | read only — review what is signed in as me | /portal/sessions | GET /v1/customers/sessions | customer_sessions (+ cust… | CustomerDep; the route re… | `OPERATIONAL` | scripts/smoke_web.py :: /portal/sessions renders its real c… | none for the read path |
| "Time" rail with dots for "Signed in" and "Session expires" (or "Revoked"), c… | read only | /portal/sessions | GET /v1/customers/sessions (creat… | customer_sessions.created… | CustomerDep | `OPERATIONAL` | scripts/smoke_web.py :: the temporal rail is populated from… | none for rendering — this is the one context whose rail carries real timestam… |


## What must change

In priority order. Each item is presented to a member as available and is not.

### 1. No email is ever sent, so no real member can create an account

`server.py` configures no delivery adapter, so `AppState` falls back to
`RecordingDelivery`, which appends to a list in process memory. **No email
transport exists anywhere in the repository** — no SMTP, no provider SDK,
nothing.

Meanwhile `/signup` reports *"Check your inbox for a verification link"* and
`/forgot-password` reports that a reset link has been sent. Neither has been.
The token is unreachable — held in the memory of a process the member cannot
read — and without verification they cannot link a provider either.

This is the most serious entry in this document: the primary acquisition
journey cannot be completed by anybody, and the interface says it has been.

`RecordingDelivery` itself is not the fault; its docstring is explicit that it
is not a deployment transport and is the default so a misconfigured deployment
sends nothing rather than somewhere unintended. That reasoning is right. The
fault is a product surface that reports delivery that did not occur.

**Change:** implement a delivery adapter and configure it; until one exists,
signup and reset must state plainly that verification is not yet automated
rather than reporting an inbox message that was never sent.

### 2. Four implemented capabilities have no control

`linkProviderAction`, `refreshProviderAction`, `disconnectProviderAction` and
`revokeSessionAction` all call working, authorised, persisted endpoints — proven
by execution above — and are referenced by no file outside `src/lib/actions.ts`.

`/portal/providers` renders an enabled-looking *Link with the provider* button
with no handler. `/portal/sessions` shows every session and offers no way to
revoke one, which is the single action that page exists for.

**Change:** wire all four to real controls with loading, success, empty, denied
and failure states.

### 3. `linkProviderAction` would lie if wired

It calls `authorize`, discards `state` and `nonce`, navigates nowhere, and
returns success. Wiring it unchanged would satisfy the letter of "the button
does something" while breaking the rule it exists to serve.

**Change:** complete the flow — an explicitly labelled sandbox consent step
served by `public-web`, then the callback completed server-side — or state that
linking is not yet startable.

### 4. The provider flow is not completable in a browser

`authorization_url` targets `sandbox.provider.invalid`, which never resolves,
and the callback reads `state`/`nonce` from headers a browser navigation cannot
set.

**Change:** either have `public-web` host the sandbox consent step and complete
the callback server-side (preserves the property that NQ-FIN receives no
credential, and keeps the sandbox honestly identified as NQ-FIN's own stand-in),
or have the backend accept query parameters on the callback.

### 5. Pricing advertises capabilities that do not exist

The tier cards list *Investigation workspace*, *Report exports (M8)*, *Multiview
where a licence permits* and *Full lineage and contradiction views*. There is no
report endpoint, no customer-authorised route into the intelligence layer, and
no way to change tier — the cards are not selectable and nothing happens if a
reader wants one.

**Change:** mark each bullet with its real state, and replace the implied
"choose a tier" affordance with the honest one — there is no purchase path, and
`NOT_YET_PRICED` is already stated.

### 6. Temporal rails are presented as scrubbable and are not

`/portal/sessions` and `/portal/rights` render clickable rail dots and a header
that switches to *"reading state at …"*, but the page content does not change:
nothing re-queries at the selected instant.

**Change:** either re-read state at the chosen instant, or render the rail as a
non-interactive chronology.

### 7. Statements about unbuilt surfaces sit in the acquisition journey

*"Search matches, clubs and players"* in the command surface, *"Intelligence
explorer — Internal preview"*, *"Saved contexts and investigations"* implying
pinning exists, and *"ask about professional access"* with no contact path.

**Change:** each becomes a labelled roadmap state with its milestone, or leaves
active presentation.

## Already operational

Not everything here is a fault. These complete genuinely, are authorised
server-side, persist where they should, and are covered by evidence that can be
named:

- **Sign in and sign out.** Real session cookie, `HttpOnly`, `SameSite=lax`,
  `Path=/`; logout revokes it. Proven in `scripts/smoke_web.py`.
- **Session listing.** Real persisted sessions with genuine timestamps and a
  correct current-session flag.
- **Session revocation at the API.** `200` before, `200` to revoke, `401`
  after — immediate and server-side. Only the control is missing.
- **The rights engine.** Three dimensions never merged, exhaustive permission
  maps, stable reason codes, fails closed. No permission is computed in the
  browser, and a test asserts the matrix cannot derive one.
- **Provider authorisation, callback and entitlement issue** — server-side, with
  state, nonce and single-use enforcement.
- **Metadata fallback.** `FALLBACK` / `METADATA_ONLY` is rendered as a valid
  outcome rather than a denial.
- **The credential property.** No field anywhere accepts a broadcaster
  password; the sign-in page carries no provider buttons. Enforced by test.
- **Refusal to fabricate football.** No fixture, club, competition or scoreline
  is rendered anywhere, enforced by `assertPopulatable` and by scans over
  rendered text.
- **Asset licensing.** Every rendered scene carries a licence record and an
  unregistered id throws.

## Method

Four parallel inventories of the running source, then adversarial review that
attempted to refute each positive claim, then reconciliation against evidence
produced by executing the product against a durable store. Where the two
disagreed, execution won.

Rows marked `†` did not receive adversarial review — see *Verification status*.
