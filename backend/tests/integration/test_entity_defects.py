"""Three entity-layer defects, each as one minimal reproduction.

Each is a case where the system's *record* of an identity decision says
something other than what happened, and where the wrong reading is the
dangerous one:

* a review queue that never empties across a restart, so the interface keeps
  saying an identity is an open question after an editor has settled it;
* an audit column that cannot tell a service that ran the matcher from an
  editor who made a judgement;
* a durable record that cannot tell *we found nobody* from *we found somebody
  and ruled them out*.

Written before the fixes, and each fails against the code as it stood.
"""

from __future__ import annotations

import inspect
from datetime import UTC, date, datetime
from pathlib import Path

import pytest
from sqlalchemy import Engine, create_engine, event, select, update

from nqfin.api.routers.entities import _queued_for, _write_merge, _write_resolution
from nqfin.entities.catalogue import search_catalogue
from nqfin.entities.models import (
    Entity,
    EntityId,
    EntityKind,
    EntityMention,
    ExternalRef,
    MatchDecision,
)
from nqfin.entities.registry import EntityRegistry
from nqfin.persistence import entity_store
from nqfin.persistence.entity_store import dump_registry, load_registry
from nqfin.persistence.repositories import append_review_item
from nqfin.persistence.store import create_schema
from nqfin.persistence.tables import (
    entity_resolutions_table,
    entity_review_items_table,
    entity_review_resolutions_table,
)

NOW = datetime(2026, 8, 6, 12, 0, tzinfo=UTC)

_OPENED: list[Engine] = []


@pytest.fixture(autouse=True)
def _dispose_engines():
    yield
    while _OPENED:
        _OPENED.pop().dispose()


@pytest.fixture
def engine(tmp_path) -> Engine:
    url = f"sqlite+pysqlite:///{tmp_path / 'entities.db'}"
    built = create_engine(url)
    _OPENED.append(built)

    @event.listens_for(built, "connect")
    def _foreign_keys(dbapi_connection, _record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    create_schema(built)
    return built


def _registry_with_a_queued_review() -> tuple[EntityRegistry, EntityMention, Entity]:
    """A mononym match: exactly strong enough to queue, never to merge.

    Two footballers called Fred is the case the matcher is built to be
    uncertain about, so it produces a `REVIEW` without any contrivance.
    """
    registry = EntityRegistry()
    existing = registry.add_entity(
        Entity(
            display_name="Fred",
            kind=EntityKind.PLAYER,
            known_names=frozenset({"Fred"}),
            created_at=NOW,
        )
    )
    mention = EntityMention(name="Fred", kind=EntityKind.PLAYER, club_hint="Rival FC")
    resolution = registry.resolve(mention, NOW, actor_id="svc:ingest")
    assert resolution.decision is MatchDecision.REVIEW, "the fixture must produce a review item"
    return registry, mention, existing


class TestAReviewItemSurvivesTheEditorWhoSettledIt:
    """Defect 1: `awaiting_review` stays true for ever after a restart.

    `entity_review_items` stores the mention's *name and kind* and not its id,
    so a restored review item carries a freshly minted `MentionId` that no
    resolution refers to. `re_resolve` clears the queue by mention id, so after
    a restart it clears nothing — the item is never marked worked, is written
    back on the next dump, and the entity is reported as awaiting review for
    ever.

    What a reader sees: a terminal that declines to auto-select a player whose
    identity an editor settled weeks ago, and a review queue that grows
    monotonically because the only thing that empties it cannot match it.
    """

    def test_re_resolving_after_a_restart_clears_the_queue(self, engine):
        registry, mention, existing = _registry_with_a_queued_review()
        with engine.begin() as conn:
            dump_registry(registry, conn)

        with engine.connect() as conn:
            restarted = load_registry(conn)

        assert len(restarted.review_queue()) == 1, "the item survived the restart, as it should"

        restarted.re_resolve(mention.id, existing.id, NOW, actor_id="editor:1", reason="one player")

        assert restarted.review_queue() == ()

    def test_the_catalogue_stops_reporting_the_entity_as_awaiting_review(self, engine):
        """The reader-facing half. A stale queue is only a problem because
        something published from it."""
        registry, mention, existing = _registry_with_a_queued_review()
        with engine.begin() as conn:
            dump_registry(registry, conn)
        with engine.connect() as conn:
            restarted = load_registry(conn)

        restarted.re_resolve(mention.id, existing.id, NOW, actor_id="editor:1", reason="one player")

        awaiting = {e.entity_id for e in search_catalogue(restarted) if e.awaiting_review}

        assert awaiting == set()

    def test_the_worked_item_does_not_come_back_on_the_next_restart(self, engine):
        """The monotonic half: an item the dump never marks worked is written
        back and restored again, so the queue can only grow."""
        registry, mention, existing = _registry_with_a_queued_review()
        with engine.begin() as conn:
            dump_registry(registry, conn)
        with engine.connect() as conn:
            restarted = load_registry(conn)

        restarted.re_resolve(mention.id, existing.id, NOW, actor_id="editor:1", reason="one player")
        with engine.begin() as conn:
            dump_registry(restarted, conn)
        with engine.connect() as conn:
            again = load_registry(conn)

        assert again.review_queue() == ()


class TestWhoRanTheMatcherIsNotWhoDecided:
    """Defect 2: `resolved_by` cannot distinguish a service from an editor.

    `resolve` stamps its `actor_id` on every branch, including the automatic
    ones, so an ingestion service that merely ran the matcher is recorded in the
    same column, in the same way, as an editor who made a judgement.

    What a reader sees: an audit answering "who decided this mention is Fred
    Rodrigues" with the name of a cron job — or worse, a compliance report
    counting automatic merges as human review.

    The column is not reinterpreted. `resolved_by` keeps meaning exactly what it
    has always meant, and a second column records the narrower fact, so no
    historical value changes meaning.
    """

    def test_an_automatic_resolution_records_no_decider(self):
        registry = EntityRegistry()
        registry.add_entity(
            Entity(
                display_name="Bruno Fernandes",
                kind=EntityKind.PLAYER,
                external_refs=frozenset({"opta:9911"}),
                created_at=NOW,
            )
        )
        mention = EntityMention(
            name="B. Fernandes",
            kind=EntityKind.PLAYER,
            external_ref=ExternalRef(provider="opta", external_id="9911"),
        )

        resolution = registry.resolve(mention, NOW, actor_id="svc:ingest")

        assert resolution.decision is MatchDecision.AUTO_MERGE
        assert resolution.resolved_by == "svc:ingest", "who ran it, unchanged"
        assert resolution.decided_by_principal is None, "nobody decided; the matcher did"

    def test_an_editorial_re_resolution_records_the_decider(self):
        registry, mention, existing = _registry_with_a_queued_review()

        resolution = registry.re_resolve(
            mention.id, existing.id, NOW, actor_id="editor:1", reason="one player"
        )

        assert resolution.decided_by_principal == "editor:1"

    def test_the_distinction_survives_a_restart(self, engine):
        """A durable audit that loses the distinction on reload has not made
        it."""
        registry, mention, existing = _registry_with_a_queued_review()
        registry.re_resolve(mention.id, existing.id, NOW, actor_id="editor:1", reason="one player")

        with engine.begin() as conn:
            dump_registry(registry, conn)
        with engine.connect() as conn:
            restarted = load_registry(conn)

        deciders = {r.decided_by_principal for r in restarted.resolutions()}

        assert deciders == {None, "editor:1"}


class TestAVetoIsNotTheAbsenceOfAMatch:
    """Defect 3: an entirely vetoed candidate set is recorded as `no_match`.

    A veto is positive evidence that two records are different people — a
    conflicting date of birth between two footballers of the same name. A
    no-match is the absence of evidence that they are the same. Collapsing the
    first into the second discards the strongest signal the matcher has, at the
    moment it fires.

    The reasons survive as text, but the machine-readable verdict does not, and
    the text is not what a merge-suggestion job reads. What a reader sees: the
    same two records offered for merging again next week, with no record that
    the system already ruled it out.

    The resolution's own decision stays `NO_MATCH` — a new entity was created,
    which is the outcome. What changes is the assessment behind it.
    """

    def test_the_assessment_records_that_a_candidate_was_ruled_out(self):
        registry = EntityRegistry()
        registry.add_entity(
            Entity(
                display_name="Danny Ward",
                kind=EntityKind.PLAYER,
                date_of_birth=date(1993, 6, 22),
                known_names=frozenset({"Danny Ward"}),
                created_at=NOW,
            )
        )
        namesake = EntityMention(
            name="Danny Ward",
            kind=EntityKind.PLAYER,
            date_of_birth=date(1991, 12, 11),
        )

        resolution = registry.resolve(namesake, NOW, actor_id="svc:ingest")

        assert resolution.decision is MatchDecision.NO_MATCH, "a new entity is still the outcome"
        assert resolution.created_new_entity
        assert resolution.assessment is not None
        assert resolution.assessment.decision is MatchDecision.VETO
        assert any("date_of_birth_conflict" in r.name for r in resolution.assessment.reasons)

    def test_finding_nobody_at_all_is_still_a_no_match(self):
        """The control. Without it the fix could report every new entity as
        vetoed, which would be the same defect with the labels swapped."""
        registry = EntityRegistry()
        mention = EntityMention(name="Nobody Here", kind=EntityKind.PLAYER)

        resolution = registry.resolve(mention, NOW, actor_id="svc:ingest")

        assert resolution.decision is MatchDecision.NO_MATCH
        assert resolution.assessment is None, "no candidates means nothing to assess"

    def test_a_candidate_that_merely_looked_weak_is_a_no_match(self):
        """The second control: a rejected-but-not-contradicted candidate must
        not be reported as vetoed."""
        registry = EntityRegistry()
        registry.add_entity(
            Entity(
                display_name="Marcus Rashford",
                kind=EntityKind.PLAYER,
                known_names=frozenset({"Marcus Rashford"}),
                created_at=NOW,
            )
        )
        mention = EntityMention(name="Marcus Rashfard", kind=EntityKind.PLAYER)

        resolution = registry.resolve(mention, NOW, actor_id="svc:ingest")

        if resolution.assessment is not None:
            assert resolution.assessment.decision is not MatchDecision.VETO

    def test_the_veto_verdict_survives_a_restart(self, engine):
        """A verdict that is lost on reload has not been recorded. The stored
        `decision` column is the *resolution's*, which is `no_match` — so
        without a durable home the fix would hold only until the next deploy."""
        registry = EntityRegistry()
        registry.add_entity(
            Entity(
                display_name="Danny Ward",
                kind=EntityKind.PLAYER,
                date_of_birth=date(1993, 6, 22),
                known_names=frozenset({"Danny Ward"}),
                created_at=NOW,
            )
        )
        registry.resolve(
            EntityMention(
                name="Danny Ward", kind=EntityKind.PLAYER, date_of_birth=date(1991, 12, 11)
            ),
            NOW,
            actor_id="svc:ingest",
        )

        with engine.begin() as conn:
            dump_registry(registry, conn)
        with engine.connect() as conn:
            restarted = load_registry(conn)

        (restored,) = [r for r in restarted.resolutions() if r.decision is MatchDecision.NO_MATCH]

        assert restored.assessment is not None
        assert restored.assessment.decision is MatchDecision.VETO


class TestTheDurableFixRunsOnThePathTheApiUses:
    """The fix was real and unreachable.

    `entity_resolutions` has two writers. `dump_registry` writes the whole
    registry and is called by nothing outside tests. `_write_resolution` is what
    `POST /entities/resolve` and `POST /entities/mentions/{id}/resolution` reach
    through, and the `append_resolution` beneath it did not write either column
    the migration added — so every resolution the API recorded had a NULL
    verdict and a NULL decider while the commit message, the model docstring and
    the engineering contract all said otherwise.

    Every test of that fix went through `dump_registry`, which is why it passed.
    A seam only tests exercise is not a path, and a fix proven only there is a
    fix nobody has. These drive the route's own writer.
    """

    def _stored(self, engine: Engine, registry: EntityRegistry, mention: EntityMention) -> dict:
        plan = registry.plan_resolution(mention, NOW)
        registry.apply_resolution(plan)
        with engine.begin() as conn:
            _write_resolution(conn, plan, at=NOW, mention=mention)
        with engine.connect() as conn:
            return dict(conn.execute(select(entity_resolutions_table)).mappings().all()[-1])

    def test_a_veto_verdict_reaches_storage_through_the_route_writer(self, engine):
        registry = EntityRegistry()
        self._stored(engine, registry, _person("Danny Ward", date(1993, 6, 22)))

        twin = _person("Danny Ward", date(1991, 12, 11))
        # Positive control: the verdict exists in memory, so a NULL below is a
        # fact about the write path rather than about the matcher.
        assert registry.plan_resolution(twin, NOW).resolution.assessment is not None

        stored = self._stored(engine, registry, twin)

        assert stored["decision"] == MatchDecision.NO_MATCH.value
        assert stored["assessment_decision"] == MatchDecision.VETO.value

    def test_a_first_sighting_records_no_verdict_rather_than_a_substituted_one(self):
        """With no candidates there is nothing to explain. Writing the
        resolution's own decision into the verdict column would make "nobody to
        compare against" and "compared and rejected" read alike."""
        registry = EntityRegistry()
        plan = registry.plan_resolution(_person("Tomas Ekwueme-Hart", date(1999, 1, 2)), NOW)

        assert plan.resolution.assessment is None

    def test_both_writers_agree_on_what_they_persist(self):
        """The structural half. Two writers into one table diverged silently
        once; this fails if a column is added to either and not the other."""
        from nqfin.persistence import entity_store, repositories

        dumper = Path(entity_store.__file__).read_text(encoding="utf-8")
        appender = inspect.getsource(repositories.append_resolution)

        for column in ("assessment_decision", "decided_by_principal", "resolved_by"):
            assert column in dumper, f"entity_store omits {column}"
            assert column in appender, f"append_resolution omits {column}"


def _person(name: str, born: date) -> EntityMention:
    return EntityMention(name=name, kind=EntityKind.PLAYER, date_of_birth=born)


class TestAnUnrecordedVerdictStaysUnrecorded:
    """A reconstruction that cannot say "we do not know" eventually says
    something false.

    `decision` and `assessment_decision` are different facts: the first is what
    resolving the mention concluded, the second is the verdict on one candidate.
    A `no_match` resolution sitting on a `veto` assessment is the pairing the
    column was added for — so substituting one for the other reports a candidate
    that was actively contradicted as one that merely failed to match.

    The substitution was also load-bearing in the wrong direction. Until the API
    writer was fixed, every row it wrote left the column NULL, so the fallback
    fired on all production data and turned "unrecorded" into a positive verdict
    everywhere.
    """

    def test_a_recorded_veto_round_trips(self, engine):
        """Positive control. Without it the checks below would pass on a build
        that returned None for everything, which is not a distinction."""
        registry = EntityRegistry()
        self._write(engine, registry, _person("Danny Ward", date(1993, 6, 22)))
        contested = self._write(engine, registry, _person("Danny Ward", date(1991, 12, 11)))

        with engine.connect() as conn:
            restored = load_registry(conn)
        stored = next(r for r in restored.resolutions() if r.id == contested)

        assert stored.decision is MatchDecision.NO_MATCH
        assert stored.assessment is not None
        assert stored.assessment.decision is MatchDecision.VETO

    def test_a_row_with_no_recorded_verdict_reconstructs_as_none(self, engine):
        """The required semantics: `assessment_decision` NULL and `decision`
        NO_MATCH must not produce an assessment."""
        registry = EntityRegistry()
        self._write(engine, registry, _person("Danny Ward", date(1993, 6, 22)))
        row_id = self._write(engine, registry, _person("Danny Ward", date(1991, 12, 11)))

        # A pre-migration row: the verdict column absent, score and reasons
        # intact — which is exactly what every row written before the column
        # existed looks like.
        with engine.begin() as conn:
            conn.execute(
                update(entity_resolutions_table)
                .where(entity_resolutions_table.c.id == row_id)
                .values(assessment_decision=None)
            )

        with engine.connect() as conn:
            restored = load_registry(conn)
        legacy = next(r for r in restored.resolutions() if r.id == row_id)

        assert legacy.decision is MatchDecision.NO_MATCH
        assert legacy.assessment is None

    def test_the_resolution_decision_is_never_borrowed_as_a_verdict(self):
        """Bound to the source, because the behavioural test above passes for
        any build that happens to return None — including one that borrows
        `decision` in some other branch."""
        source = inspect.getsource(entity_store)

        assert 'row["assessment_decision"] or row["decision"]' not in source
        assert 'MatchDecision(row["assessment_decision"])' in source

    def test_the_two_cases_stay_separable_in_storage(self, engine):
        """A legacy row keeps its score; a genuinely unassessed one has none.
        Both reconstruct as None, so the distinction has to survive somewhere —
        it survives in the columns, which is what makes a later migration
        possible rather than a guess."""
        registry = EntityRegistry()
        first = self._write(engine, registry, _person("Tomas Ekwueme-Hart", date(1999, 1, 2)))
        self._write(engine, registry, _person("Danny Ward", date(1993, 6, 22)))
        contested = self._write(engine, registry, _person("Danny Ward", date(1991, 12, 11)))

        with engine.begin() as conn:
            conn.execute(
                update(entity_resolutions_table)
                .where(entity_resolutions_table.c.id == contested)
                .values(assessment_decision=None)
            )

        with engine.connect() as conn:
            rows = {r["id"]: r for r in conn.execute(select(entity_resolutions_table)).mappings()}

        # Never assessed: nothing to compare against, so no score either.
        assert rows[first]["assessment_decision"] is None
        assert rows[first]["score"] is None
        # Assessed before the column existed: verdict absent, score present.
        assert rows[contested]["assessment_decision"] is None
        assert rows[contested]["score"] is not None

    def _write(self, engine: Engine, registry: EntityRegistry, mention: EntityMention) -> str:
        plan = registry.plan_resolution(mention, NOW)
        registry.apply_resolution(plan)
        with engine.begin() as conn:
            _write_resolution(conn, plan, at=NOW, mention=mention)
        return str(plan.resolution.id)


class TestTheReviewQueueSurvivesARestart:
    """Editorial work was in-memory only on every reachable path.

    Nothing but `dump_registry` wrote `entity_review_items`, and no request
    reaches `dump_registry` — so a mention the matcher flagged as ambiguous
    lived exactly as long as the process. After a restart the portal reported
    an empty review queue over identities that were still unresolved, which is
    worse than reporting a backlog: an empty queue says the work is finished.

    Reproduced on the production writer before being fixed:

        live process : review queue has 1 item
        durable rows : entity_review_items = 0
        after restart: review queue has 0 items
    """

    def test_a_queued_item_is_written_when_the_route_writes_the_resolution(self, engine):
        registry = EntityRegistry()
        queued = self._resolve_pair(engine, registry)

        assert len(registry.review_queue()) == 1  # positive control
        with engine.connect() as conn:
            rows = conn.execute(select(entity_review_items_table)).mappings().all()

        assert len(rows) == 1
        assert rows[0]["entity_id"] == queued
        # Named, so the item can be cleared later. An item restored with a
        # freshly minted mention id matches nothing and is re-queued for ever.
        assert rows[0]["mention_id"] is not None

    def test_it_is_still_queued_after_a_restart(self, engine):
        registry = EntityRegistry()
        self._resolve_pair(engine, registry)

        with engine.connect() as conn:
            restarted = load_registry(conn)

        assert len(restarted.review_queue()) == 1

    def test_a_merge_settles_it_and_the_settlement_survives_a_restart(self, engine):
        """The other end of the same defect. Persisting only the creation would
        resurrect every worked item on the next restart."""
        registry = EntityRegistry()
        queued = self._resolve_pair(engine, registry)
        other = next(
            r.entity_id for r in registry.resolutions() if r.entity_id and r.entity_id != queued
        )

        record = registry.plan_merge(EntityId(other), EntityId(queued), NOW, actor_id="editor-1")
        settled = _queued_for(_FakeState(registry), record)
        with engine.begin() as conn:
            _write_merge(conn, record, settled=settled, at=NOW)
        registry.apply_merge(record)

        assert list(registry.review_queue()) == []
        with engine.connect() as conn:
            restarted = load_registry(conn)

        assert list(restarted.review_queue()) == []

    def test_the_item_is_marked_rather_than_deleted(self, engine):
        """How long an identity decision sat unreviewed is operational
        evidence. The queue derives from items with no completion, so there is
        no mutable done-flag to be flipped without trace."""
        registry = EntityRegistry()
        queued = self._resolve_pair(engine, registry)
        other = next(
            r.entity_id for r in registry.resolutions() if r.entity_id and r.entity_id != queued
        )
        record = registry.plan_merge(EntityId(other), EntityId(queued), NOW, actor_id="editor-1")
        with engine.begin() as conn:
            _write_merge(conn, record, settled=_queued_for(_FakeState(registry), record), at=NOW)

        with engine.connect() as conn:
            items = conn.execute(select(entity_review_items_table)).mappings().all()
            done = conn.execute(select(entity_review_resolutions_table)).mappings().all()

        assert len(items) == 1  # the item itself is still there
        assert len(done) == 1
        assert done[0]["entity_id"] == queued

    def test_writing_the_same_item_twice_leaves_one(self, engine):
        """Two ambiguous mentions for one entity are one outstanding decision,
        and a retried request must not deepen the queue."""
        registry = EntityRegistry()
        queued = self._resolve_pair(engine, registry)
        item = next(r for r in registry.review_queue() if r.entity_id == queued)

        with engine.begin() as conn:
            append_review_item(conn, item, entity_created_at=None, at=NOW)
            append_review_item(conn, item, entity_created_at=None, at=NOW)

        with engine.connect() as conn:
            rows = conn.execute(select(entity_review_items_table)).mappings().all()

        assert len({row["entity_id"] for row in rows}) == len(rows)

    def _resolve_pair(self, engine: Engine, registry: EntityRegistry) -> str:
        """Two similar names, so the matcher asks for review on the second."""
        queued = ""
        for hint in ("Northbridge", "Vale City"):
            mention = EntityMention(name="Rian Vale", kind=EntityKind.PLAYER, club_hint=hint)
            plan = registry.plan_resolution(mention, NOW)
            registry.apply_resolution(plan)
            with engine.begin() as conn:
                _write_resolution(conn, plan, at=NOW, mention=mention)
            if plan.queue_review and plan.resolution.entity_id:
                queued = str(plan.resolution.entity_id)
        return queued


class _FakeState:
    """`_queued_for` reads only the registry off the application state."""

    def __init__(self, registry: EntityRegistry) -> None:
        self.entities = registry
