# Engineering contract

What must hold in this repository, and why. Read before changing anything in
`src/nqfin/domain/`, `src/nqfin/entities/`, or `tests/conformance/`.

This is not style guidance. Every rule below exists because breaking it
produces a specific, named failure that reaches a reader.

---

## The one principle everything derives from

**Be wrong in the cautious direction.**

Every uncertain call in this system is resolved by asking which error is
recoverable:

| Decision | Under-call | Over-call |
| --- | --- | --- |
| Corroboration | delayed publication | false confirmation |
| Entity identity | duplicate entity | claim about the wrong footballer |
| Correction propagation | extra editorial review | live false claim |
| Adapter derivation | missed candidate | circular reporting reads as independent |

The left column costs time. The right column ends the platform's reason to
exist. When a change makes the system more willing to assert, that is a design
decision requiring an ADR, not a tuning tweak.

---

## Invariants that must not be weakened

These are load-bearing. If a change requires relaxing one, the change is wrong
or it needs an ADR arguing otherwise explicitly.

**1. The provenance graph is append-only.** No update method, no delete method,
no `UPDATE` statement anywhere in the schema. Corrections are new nodes joined
by edges. `tests/unit/test_graph.py` asserts no mutation API appears on the
class. See ADR-0001, ADR-0011.

**2. Volume of reporting never substitutes for independence.** Two reports
corroborate only when their origin sets are disjoint, computed over derivation
chains *and* source ancestry. `tests/unit/test_independence.py` is the file that
must not be weakened — it is downstream of every credibility claim the platform
makes. See ADR-0003.

**3. A name never merges two entities by itself.** However exact. Only provider
identifiers merge unaided; conflicting dates of birth veto everything. See
ADR-0010.

**4. Adapters are pure and declare their capabilities.** No I/O, no clock, no
randomness in `normalise`. The conformance suite holds every adapter to its own
declarations, and `tests/conformance/test_suite_has_teeth.py` proves the suite
catches broken ones. If a check there stops failing, the check has rotted. See
ADR-0009.

**5. Confidence is explainable arithmetic, not a model.** Named bounded factors
with human-readable reasons. Scores clamp to `[0.01, 0.99]` — certainty is not
reachable from evidence. See ADR-0004.

**6. Every write is attributed and authorised by consequence.** An ingestion
credential can pour evidence in all day and can never confirm a fact, record a
retraction, clear a corrected premise, or decide two footballers are one person.
See ADR-0008.

---

## Quality gates

Nothing merges without all of these green:

```bash
make check          # ruff + ruff format --check + mypy --strict + pytest
```

A deployment is bootstrapped once: `nqfin admin bootstrap` creates the first
administrator and prints its key a single time. **Fresh** means no
`admin_bootstrap` row *and* no existing credential carrying `Scope.ADMIN` —
one empty table is not evidence of a fresh deployment when another already
holds administrators.

`make check` prefers `.venv/bin/python` when it exists, so it behaves the same
whether or not you remembered to activate. It fails immediately with an
instruction if a dev tool is missing, rather than dying three targets in and
leaving you to conclude the gate is broken. Override with
`make PY=/path/to/python check`, and note which interpreter it used — the run
prints it.

Additionally, and enforced in CI:

- `python -m nqfin.api.export_openapi docs/openapi.json` must produce no diff
- migrations must apply **and reverse**: `alembic upgrade head && alembic downgrade base`
- no committed model weights, dense indexes, local databases, or credentials

Coverage floor is 90%. Raising the floor is welcome; lowering it needs a reason
in the pull request.

---

## Authorship

Commits, documentation, metadata, contributors and history show only:

```
Frank Asante Van Laarhoven <frankleroyvan@gmail.com>
```

No co-authored-by trailers, no generated-by markers, no assistant or tool
branding in commit messages, code comments, or documentation.

**This is now enforced rather than described.** `GOVERNANCE.md` states the
policy; `scripts/enforce_sole_authorship.py` and
`scripts/enforce_history_authorship.sh` implement it; three hooks under
`.githooks/` run it locally; `.github/workflows/sole-authorship.yml` is the
authoritative boundary, because a local hook can be bypassed with
`--no-verify` and a clone that never ran `git config core.hooksPath` never had
one. `make check` runs the content and identity halves;
`make authorship-history` runs the full audit, which `pre-push` also runs.

Enable the hooks once per clone — `make install` does it, or:

```bash
git config core.hooksPath .githooks
```

Provider and model names stay permitted wherever they are technically
necessary, which here is most of the ingestion layer. The guards match
attribution *grammar* — a trailer key, a claim of generation — never a product
name, and `tests/regression/test_authorship_enforcement.py` asserts both
directions.

**Verified state.** Every reachable commit on `main`,
`m5.1-ontology-expansion` and `m6.4-c-public-web` carries that identity in
**both** fields:

```
Author:    Frank Asante Van Laarhoven <frankleroyvan@gmail.com>
Committer: Frank Asante Van Laarhoven <frankleroyvan@gmail.com>
```

This paragraph previously said five commits carried `FAVL-AI Automata` as
committer and had been left unrepaired. That was true when written and stopped
being true when the three branches were rewritten; the document was not updated
with the repository, so the contract asserted the opposite of what the
repository contained. Eight commits were affected in total — five with a
mismatched committer, three authored *and* committed by the other identity, two
of those reachable only from a stale branch. `git log --format='%an <%ae>'`
would have shown none of the first five, because it reads authorship only.

Audit **both** fields, and audit every ref rather than the checked-out branch —
GitHub attributes a contributor from any commit reachable through any branch:

```bash
git log --all --format='%an <%ae>%n%cn <%ce>' | sort -u   # must print one line
```

The root cause was a global `user.email` that repo-local config happened to
override. Check `git config --global --get user.email` on every machine used
for this repository, not just the local value.

Rewriting this history again has one trap worth reading before you start — see
**"Before any rewritten-history push"** under *Review protocol*.

Any local tooling configuration files belong in `.gitignore`, not in the tree.

---

## How to write a test here

Tests document *why* a rule exists, in the failure it prevents. Compare:

```python
def test_independence():           # says nothing
def test_four_outlets_rewriting_one_wire_story_count_once():   # says everything
```

Docstrings on non-obvious tests should name the real-world failure, not restate
the assertion. When adding a rule to a policy table, add the adversarial case
that would exploit its absence.

---

## Working on this codebase

**Plan before implementing.** Small commits, each independently green. Report
branch, commit, files changed, tests passed, artefact safety.

**Never fabricate.** State uncertainty. Vendor figures in
`docs/data-sources.md` are marked unverified for exactly this reason; keep them
that way until someone has a contract in hand.

**Read the ADR before changing the behaviour it covers.** They are in
`docs/adr/`, numbered, and each records the failure mode that motivated the
decision. If a change contradicts one, supersede it with a new ADR rather than
quietly diverging.

**When a test fails, fix the code.** If the test is genuinely wrong, say so
explicitly and explain why in the commit — do not weaken an assertion to get to
green. Two bugs in this repository were caught exactly this way: correction
propagation silently healing dependencies (ADR-0005), and a shared surname with
an identical date of birth being dropped instead of reviewed (ADR-0010).

---

## Current state and known gaps

Implemented: provenance graph, truth-status machine, independence engine,
transfer lifecycle, confidence, correction propagation, insert-only persistence,
authenticated API with risk-graded authorisation and audit, ingestion adapter
contract with conformance suite, entity resolution with reversible merges and
persistence, and the match domain through M6.5-C — records, revision lineage,
insert-only match tables, restart reconstruction, and provider-observation
ingestion with canonical payload digests and three dispositions.

### M6.5-B/C assurance status

Audited at `fe02085` after three defects were found in work that had already
been reported green. The conclusions, stated so nothing downstream overclaims:

> **M6.5-B** — Persistence, reconstruction and lineage controls implemented and
> tested at their direct persistence seams; no application writer or reader is
> yet wired, so production-path assurance is not claimed.

> **M6.5-C** — Core ingestion service implemented and tested; production
> delivery adapter not yet wired.

Every invariant carries a status from this vocabulary rather than a pass/fail,
because forcing these rows into two values is what made the previous report
misleading — each would have read "pass".

| Status | Meaning |
| --- | --- |
| `PRODUCTION_PROVEN` | exercised through a real reachable application path |
| `SEAM_PROVEN` | works through its direct service or persistence seam |
| `CONTROL_PROVEN` | the guard is mutation- or positive-control verified |
| `IMPLEMENTED_NOT_REACHABLE` | implemented, but no route or worker reaches it |
| `GAP_CONFIRMED` | a reproduction demonstrates missing or wrong behaviour |
| `NOT_APPLICABLE` | no production path is intended at this milestone |

**M6.5-B.** Every `append_*`, `load_match_records`, `load_fixture_observations`
and `check_chains` is `SEAM_PROVEN`; head derivation, fork, dangling,
cross-lineage and cycle detection are additionally `CONTROL_PROVEN`. Writer and
reader reachability are `IMPLEMENTED_NOT_REACHABLE`.

**M6.5-C.** Replay, changed-payload preservation, absence of truth-status
movement and atomic ingestion are `SEAM_PROVEN`; the payload digest is also
`CONTROL_PROVEN`. Route and worker reachability are
`IMPLEMENTED_NOT_REACHABLE`, and end-to-end production proof is not yet
established.

### Concurrent-stream capacity (M6.4-C)

`PRODUCTION_PROVEN`. `POST /v1/rights/reserve`,
`DELETE /v1/rights/reservations/{slot_id}` and `GET /v1/rights/reservations` are
the production writer and reader for `active_stream_sessions`, and
`tests/integration/test_stream_capacity_route.py` asserts every guarantee
through HTTP rather than at the storage seam. See ADR-0023.

**The defect this closed was live on every request the API ever served.**
`RightsRequest.active_device_count` defaulted to `0` and `decide_rights` never
supplied it, so `count >= max_concurrent_devices` and
`count >= max_concurrent_seats` both evaluated `0 >= n`. Neither limit was weak;
both were inert. `usage` is now a required per-grant mapping with no default, so
a caller that has not established usage cannot express that it has, and a grant
missing from it is refused with `CONCURRENCY_NOT_ESTABLISHED`.

Five further defects were found by adversarial review of the fix and are pinned
by name in that file. Each was a way for the new limit to be present and not
enforced, which is the failure mode this whole area keeps producing:

- the device count included the requesting device, so a second tile on one
  device read as a second device — refusing a member their second stream with
  three of four free, and making `STREAM_CAPACITY_REACHED` unreachable for any
  grant at its device limit, which is most of them;
- `device_id` is nullable and a slot with no device is invisible to
  `count(distinct device_id)`, so omitting the field reproduced `0 >= n` exactly;
- the reserve route took a slot for any allowed action, including annotations the
  capacity gate never governed;
- `/rights/decide` and `/rights/reserve` derived the tile identity differently,
  so a stream that named its own content was counted against the capacity it
  already occupied;
- superseding a connection left its slots live, so a re-link doubled a limit and
  a disconnect left leases running on authority the member had withdrawn.

**`stream_capacity()` changed answer, and the change is an ADR rather than a
tweak.** A multiview grant stating no capacity now permits one stream, not zero.
Zero denied the single stream the same grant licenses through `live_view`, so
setting the multiview flag *removed* a member's video. The correction makes the
system more willing to assert, which is exactly the case the principle above
says requires an ADR — ADR-0023, decision 2, and the two committed assertions it
changed say so in their own docstrings.

Capacity is enforced by a unique index over `(customer_id,
coalesce(connection_id, licence_id), slot_index)`, not by a check: two tiles
opening *different* fixtures both count one stream free and both insert, and
`uq_active_stream_sessions_live` catches only a second slot for the *same* tile.
That index is expression-based, and SQLAlchemy's SQLite dialect skips expression
indexes when reflecting — so a future migration recreating this table through
`batch_alter_table` would drop it silently. `TestTheIndexIsWhatBoundsCapacity`
makes it fire rather than asserting its name.

`IMPLEMENTED_NOT_REACHABLE` is **not** a failure. It records that a correct
implementation has no caller — which is a scheduling fact, and becomes a defect
only if something claims otherwise. The evidence for the reachability rows is
mechanical: no module under `src/nqfin/api/`, `src/nqfin/admin/` or any worker
references `match_store`, `observation_store`, `ingest_observation` or
`nqfin.match`. Contrast `append_resolution`, which
`src/nqfin/api/routers/entities.py` does call — and where the same class of
omission produced a live NULL column rather than a latent one.

**Fixture ingestion is not idempotent, because it does not exist.** M6.5-C
ingests observations; a fixture is created by a direct `append_fixture`, and
`match_fixtures` deliberately carries no uniqueness over clubs and kickoff — a
constraint there would discard a second provider's account of one match at the
point of capture. So a redelivered calendar payload creates a second fixture
today. The fix is the same shape as the observation index, keyed on the
provider's external fixture key, and it is not written.

**Invalid match lineage is named, never silent.** Four conditions —
`MATCH_LINEAGE_FORK`, `MATCH_LINEAGE_DANGLING_PREDECESSOR`,
`MATCH_LINEAGE_CROSS_LINEAGE_SUCCESSION`, `MATCH_LINEAGE_CYCLE` — each carry a
machine-readable code, because prose is not a contract and a caller matching on
an error message breaks the first time somebody improves the wording. The rule
is `valid lineage -> exactly one trusted head; invalid lineage -> a named
finding and no trusted head; never a chain that quietly disappears`.
`trusted_heads` withholds the head; `heads` still reports the raw structure, so
a broken import stays inspectable. The rows are never dropped.

Next milestone is specified in
[`docs/milestones/m5-intelligence-queryability.md`](milestones/m5-intelligence-queryability.md),
resting on ADRs 0012–0021. Read those before starting M5 work.

M5.1 adds the typed relationship ontology and the projection builder that
derives edges from adjudicated claims. The eight projection invariants of
ADR-0016 are executable in `tests/invariants/test_projection_invariants.py`;
that file is in the same category as `test_independence.py` and must not be
weakened without an ADR.

Open, in rough priority order:

1. **Relationship declarations are not bound to their claim's content.** A claim
   confirmed by one fact can justify an unrelated typed edge. Unexploitable
   today; a live integrity vulnerability the moment an adapter can write one.
   Blocks M5.2. See `docs/milestones/m5-1-1-semantic-binding.md` and ADR-0019.
2. **`Claim.subject_actor_ids` accepts arbitrary unvalidated strings.** It is a
   live `POST /claims` input typed `tuple[str, ...]` with no validation, and
   `new_actor_id()` has never been called — so no stored value is an actor id.
   Any deployment that has served traffic holds values of unknown shape, and the
   M5.1.1 migration must classify rather than cast. (ADR-0020)
3. **Contradictory relationship end dates fold silently.** Two confirmed claims
   giving different `valid_to` values for one interval produce the earlier date
   and no contradiction record. The cautious direction, and every justifying
   claim stays on the edge so nothing is lost — but surfacing it belongs to the
   M5.2 query layer and is not done. (ADR-0018, ADR-0013)
4. **Conflicting attribute observations are silent.** Two providers disagreeing
   on a date of birth adds a row and nothing surfaces it. It should reach a
   reviewer the way claim contradictions do. (ADR-0011)

4a. **A worked review item is stamped with the wrong time.** `dump_registry`
   uses the earliest entity creation time as its stamp, so
   `entity_review_resolutions.resolved_at` records a moment before the review
   item existed. Observed while fixing the queue-clearing defect and left
   alone: it is a separate change with its own reproduction to write, and
   nothing published reads the column yet. The dump signature has no clock to
   use, which is the actual fix.
5. **Resolution is not wired into ingestion.** Deliberate — automatic
   resolution would let an ingestion credential drive identity decisions — but
   the editorial path for bulk resolution does not exist yet. (ADR-0010)
6. **Forecast calibration is stubbed.** Blocked on a backtest corpus of
   resolved historical transfers with the time each became knowable. This is a
   data-acquisition problem, not an engineering one; building the harness first
   produces a scorer with nothing to score.
7. **No rate limiting or key rotation.** Gateway responsibility today; see
   `docs/threat-model.md`.
8. **Live connectors** are gated on the copyright and redistribution questions
   in `docs/data-sources.md`. Those are legal determinations. Engineering
   should not resolve them by default.
9. **The public web application is `Partial`.** `apps/public-web` ships the
   landing narrative, authentication, and a six-context member workspace built
   on the unified object anatomy — all rendered from real backend state, with
   no fabricated football object anywhere (enforced by test, not review). The
   named gap is reach, not correctness: the discovery layer (M6.1) exists on
   the server but the application has no authorised read path to it, so the
   command surface cannot search entities or claims and says so rather than
   returning an empty result. Match, fixture and live-event surfaces are absent
   until M6.5. See `docs/product/m6.4-c-unified-interface.md`, which also
   records the one deviation from the specified stack (no Tailwind, no shadcn).
10. **Ten routes still return an inline `dict[str, str]`.** Session and
    provider acknowledgements, mostly, which `apps/public-web` reads by key.
    Both intelligence APIs now publish a named model for every route; these do
    not, so a renamed key breaks a caller with nothing failing. The exact list
    is frozen in `tests/integration/test_internal_schemas.py` so it cannot grow
    quietly.
11. **`Resolution.resolved_by` records who *ran* the resolver, not who
    decided — and now says so beside a column that answers the other
    question.** `resolve` and `adjudicate` stamp their `actor_id` on every
    branch, including the automatic ones, so an ingestion service appears there
    exactly as an editor who made a judgement does. `resolved_by` keeps that
    meaning unchanged; `decided_by_principal` is populated only where a person
    is required to have judged. Historical rows carry `None` there, which means
    *not recorded* rather than *not editorial* — so the column may be trusted
    when it is set and never when it is empty. Reinterpreting `resolved_by`
    instead would have decided retroactively what every stored value meant.
    Pinned by
    `tests/integration/test_resolution_audit.py::TestResolvedByRecordsWhoRanItNotWhoDecided`
    and reproduced in `tests/integration/test_entity_defects.py`.
12. **A rare concurrency failure inside Pydantic's lazy schema build.**
    Recorded as "failed once, not reproduced"; it has since **recurred**, so
    the shape is now known even though it is still not reliably reproducible.

    Both sightings were in `race()`-style tests where several clients hit a
    freshly constructed app through one `threading.Barrier`
    (`test_concurrent_revocation_of_one_session_succeeds_once`, then
    `test_simultaneous_verification_succeeds_once`). Both surfaced as
    `assert not failures` inside the helper — a worker thread raised — with the
    traceback ending in `AttributeError: __pydantic_core_schema__`, which is
    `pydantic/type_adapter.py::_getattr_no_parents`. That function raising is
    ordinary control flow inside Pydantic; what matters is that it escaped,
    which is what a partially-built adapter looks like when two threads reach
    it at once.

    Frequency, measured rather than guessed: roughly one failure in twelve
    targeted runs under CPU contention, then **zero in sixty** under heavier
    contention, and zero across twelve consecutive full-suite runs. It is rare
    enough that a fix cannot be verified against it, so none is claimed —
    shipping an unverifiable fix is the failure this repository keeps finding
    in other people's work.

    The next step is unchanged and now better motivated: build every response
    schema eagerly at application startup rather than on first validation. That
    is cheap, is the cautious direction, and removes the window in production
    as well as in the harness — the first concurrent requests after a deploy
    race the same lazy build. Whoever does it should say plainly that it is
    mitigation of a characterised race, not a fix proven against a
    reproduction.

    Not to be confused with the observation-ingestion flake beside it, which
    looked identical from a distance and was something else entirely — an
    over-specified assertion, fixed in `350a198`. Two intermittent failures in
    one suite are not evidence of one cause.

Both intelligence APIs now publish typed contracts. Every route on
`/v1/intelligence/*` and `/v1/customer-intelligence/*` names a response model,
every envelope pins its row type, and no schema in `docs/openapi.json` emits an
array with no item schema. The customer and internal families are separate
types that do not inherit from each other in either direction, which is what
keeps a field added to a journalist's row from reaching a member.

---

## Review protocol

Every change is checked against the ten articles of the
[architecture constitution](architecture-constitution.md). An ADR that
contradicts one is proposing an amendment and must say so.

Changes to the following get an adversarial review before merge, not a
skim-and-approve:

- anything in `src/nqfin/domain/independence.py` or `truth_status.py`
- anything in `src/nqfin/entities/matching.py`
- the conformance suite or its registry
- the authorisation policy table
- any schema change (check it introduces no `UPDATE` path)
- anything computing or applying a source reliability prior (ADR-0014, ADR-0015)
- the relationship projection builder, especially its justification predicate
  and confidence fold (ADR-0012, ADR-0019)

**Never `git am --abort` without comparing `abort-safety` to `HEAD`.** The
recorded pre-apply commit is not necessarily the commit you are on. A stale
`.git/rebase-apply` was found pointing five commits behind `HEAD`; aborting it
would have discarded the reconciled ADR lineage and two implementation
increments. Read `.git/rebase-apply/abort-safety`, compare it with
`git rev-parse HEAD`, and if they differ, clear the directory instead — that
removes the in-progress marker without moving the branch.

**Before any rewritten-history push, re-read the candidate heads after every
fetch.** A mirror fetch may overwrite rewritten local refs even when an explicit
fetch refspec was supplied: `remote.origin.mirror=true` sets the fetch refspec to
`+refs/*:refs/*`, which wins. This happened during the contributor-attribution
rewrite — fetching to establish a `--force-with-lease` baseline silently reset
all three rewritten heads back to their originals, and pushing at that moment
would have republished the unrewritten history and reported success, because the
push output looks identical either way.

A repository with `remote.origin.mirror=true` must never be the publication
workspace for a rewrite unless its refspec behaviour is explicitly controlled.
Rewrite in a mirror if you like; **push from a normal clone**, which has real
remote-tracking refs and therefore gives `--force-with-lease` a baseline instead
of a missing one. Verify the tips by SHA after the push, not the exit code.

**Bind a policy to the vocabulary or to the output, never to the carrier.** A
guard living in one class's constructor disappears when that class is
superseded, and no test notices if every test asserts the rule *through* that
class. This happened: ADR-0018's medical refusal was lost when relationship
semantics moved from the declaration record to the claim proposition. State the
rule over the enum it constrains, or over what the builder emits, and the next
change of carrier inherits it. `tests/invariants/test_policy_carriers.py` holds
the audit.

**Fix the detector, not the policy, when a false positive reveals an imprecise
invariant.** A text-scanning boundary check flagged a docstring that named a
type it was guarding. The fix was to parse rather than grep, not to add an
exception — an invariant with an allow-list of false positives is where the real
violation eventually hides.

**A passing test is not evidence for a production invariant when the tested
seam is not reachable from the production writer, route, worker, or authorised
application operation.** `entity_resolutions` has two writers: `dump_registry`,
which nothing outside tests calls, and `append_resolution`, which both
resolution routes reach through. Two columns were added to the first and not
the second, so every resolution the API wrote had them NULL while the commit
message, the model docstring, this contract and `docs/openapi.json` — which
published one of them as *required* — all said otherwise. Every test passed,
through the door nobody uses. Before claiming an invariant holds, name the
production writer and the production reader; if either is "none", say so in
those words rather than reporting the seam result as assurance.

**A positive control must exercise the same expression as the check it
guards.** Demonstrating that a scanner or a branch executed is insufficient if
the protected predicate cannot itself evaluate true. A sweep over the match
schema compared `Column` objects against a set of strings, so it could not fire
on any schema for any column; its control asserted `"supersedes" in table.c`, a
string lookup that exercises neither the loop variable's type nor the broken
comparison. The control must run the real predicate over input that must
produce a finding — and fail if it does not.

**Cite by name, not by number.** Numbered lists in living documents renumber
when an item is inserted, silently invalidating every cross-reference to them.
Cite the gap or case by its name as well as its number.

**Watch for drift signals.** Some milestones predict where their diff should
land. M5.1.1 changes the claim model and the ingestion mapper; if it
substantially rewrites the projection builder, the model change is being worked
around rather than absorbed. A diff in an unexpected file is a design question
before it is a code question.

The review question is not "does this work" but **"what could this now assert
that it could not assert before, and who gets hurt if that assertion is wrong."**
