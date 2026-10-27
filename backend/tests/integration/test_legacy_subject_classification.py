"""Classifying what callers actually put in `Claim.subject_actor_ids`.

The column is reachable from `POST /claims` with no value validation, so its
contents are unknown until someone looks. This is the machinery that looks, plus
the gate that stops anyone converting it on a hunch.

The synthetic corpus below is the permanent regression suite. The row-level
inventory of a real deployment cannot be produced from this repository — that
gates the *migration*, not the *work*, and the distinction matters: "we could
not inventory" must not become "we skipped the triage".
"""

from __future__ import annotations

import json
import uuid
from datetime import UTC, datetime

import pytest
from sqlalchemy import create_engine, insert

from nqfin.persistence.legacy_subjects import (
    BINDABLE,
    Classification,
    DryRunReport,
    MigrationApproval,
    MigrationNotApprovedError,
    SubjectClass,
    classify,
    classify_all,
    dry_run,
    offending_values,
    render_report,
    require_approval,
)
from nqfin.persistence.store import create_schema
from nqfin.persistence.tables import claims_table, entities_table

T0 = datetime(2026, 1, 15, 12, 0, tzinfo=UTC)

REAL_ENTITY = "ent_0123456789abcdef01234567"
MISSING_ENTITY = "ent_ffffffffffffffffffffffff"
KNOWN = frozenset({REAL_ENTITY})

#: One value per class. Every class must be reachable, or it is dead vocabulary
#: that makes the classifier look more careful than it is.
CORPUS: list[tuple[str, SubjectClass]] = [
    (REAL_ENTITY, SubjectClass.VALID_ENTITY_ID),
    (MISSING_ENTITY, SubjectClass.DANGLING_ENTITY_REF),
    ("svc:editor", SubjectClass.VALID_PRINCIPAL_ID),
    ("oidc:https://idp.example#user-42", SubjectClass.VALID_PRINCIPAL_ID),
    ("ent_not_hex_at_all", SubjectClass.AMBIGUOUS),
    ("legacy-system:42", SubjectClass.AMBIGUOUS),
    ("Marcus Rashford", SubjectClass.LEGACY_FREE_TEXT),
    ("", SubjectClass.UNBINDABLE),
    ("   ", SubjectClass.UNBINDABLE),
    ("bad\x00value", SubjectClass.UNBINDABLE),
]


@pytest.fixture
def conn():  # type: ignore[no-untyped-def]
    engine = create_engine("sqlite+pysqlite:///:memory:")
    create_schema(engine)
    with engine.begin() as conn:
        conn.execute(
            insert(entities_table),
            [{"id": REAL_ENTITY, "display_name": "A Player", "kind": "player", "created_at": T0}],
        )
        yield conn


def seed(conn, *subject_lists: list[str]) -> None:
    """Insert one claim per subject list.

    Ids are minted per call rather than from an index, so seeding twice in one
    test — which is how the stale-approval case is built — does not collide.
    """
    conn.execute(
        insert(claims_table),
        [
            {
                "id": f"clm_{uuid.uuid4().hex[:24]}",
                "statement": "a claim",
                "status": "unresolved",
                "subject_actor_ids": subjects,
                "deal_id": None,
                "revision": 1,
                "created_at": T0,
            }
            for subjects in subject_lists
        ],
    )


class TestClassification:
    @pytest.mark.parametrize(("value", "expected"), CORPUS, ids=lambda v: str(v)[:28])
    def test_the_corpus_classifies_as_specified(self, value, expected):
        assert classify(value, KNOWN).subject_class is expected

    def test_every_class_is_reachable(self):
        """A class no input can reach is vocabulary, not classification."""
        reached = {classify(value, KNOWN).subject_class for value, _ in CORPUS}
        assert reached == set(SubjectClass)

    def test_classification_is_total(self):
        """Every value lands somewhere. A gap silently drops rows."""
        assert all(classify(v, KNOWN).subject_class is not None for v, _ in CORPUS)

    def test_only_a_resolvable_entity_id_is_bindable(self):
        """The whole point. Nothing else may become a proposition endpoint."""
        bindable = {v for v, _ in CORPUS if classify(v, KNOWN).bindable}
        assert bindable == {REAL_ENTITY}
        assert {SubjectClass.VALID_ENTITY_ID} == BINDABLE

    def test_a_dangling_reference_is_not_grouped_with_free_text(self):
        """A well-formed id pointing at nothing is a data-loss signal.

        Grouped with names and typos it would hide inside the noisiest bucket,
        which is where the most alarming finding is least likely to be read.
        """
        dangling = classify(MISSING_ENTITY, KNOWN)
        assert dangling.subject_class is SubjectClass.DANGLING_ENTITY_REF
        assert "investigate" in dangling.reason

    def test_a_principal_recorded_as_a_subject_is_named_as_such(self):
        """The conflation ADR-0020 describes, found as data rather than argued."""
        assert "security principal" in classify("svc:editor", KNOWN).reason

    def test_an_entity_id_is_dangling_not_valid_when_the_entity_is_unknown(self):
        assert classify(REAL_ENTITY, frozenset()).subject_class is (
            SubjectClass.DANGLING_ENTITY_REF
        )

    def test_every_classification_carries_a_reason(self):
        assert all(classify(v, KNOWN).reason for v, _ in CORPUS)


class TestIdempotence:
    """A classifier that drifts turns an approval into a snapshot of one run."""

    def test_classifying_the_same_value_repeatedly_gives_the_same_answer(self):
        for value, _ in CORPUS:
            results = [classify(value, KNOWN) for _ in range(3)]
            assert len({(r.subject_class, r.reason) for r in results}) == 1

    def test_input_order_does_not_affect_any_verdict(self):
        forward = {c.value: c.subject_class for c in classify_all([v for v, _ in CORPUS], KNOWN)}
        backward = {
            c.value: c.subject_class for c in classify_all([v for v, _ in reversed(CORPUS)], KNOWN)
        }
        assert forward == backward

    def test_the_report_checksum_is_stable_across_runs(self, conn):
        seed(conn, [v for v, _ in CORPUS])
        assert dry_run(conn).checksum == dry_run(conn).checksum

    def test_the_checksum_moves_when_the_column_changes(self, conn):
        """A checksum nothing can move cannot detect a stale approval."""
        seed(conn, [REAL_ENTITY])
        before = dry_run(conn).checksum
        conn.execute(
            insert(claims_table),
            [
                {
                    "id": f"clm_{uuid.uuid4().hex[:24]}",
                    "statement": "another",
                    "status": "unresolved",
                    "subject_actor_ids": ["Marcus Rashford"],
                    "deal_id": None,
                    "revision": 1,
                    "created_at": T0,
                }
            ],
        )
        assert dry_run(conn).checksum != before


class TestDryRunReport:
    def test_an_empty_column_reports_zeroes_rather_than_failing(self, conn):
        report = dry_run(conn)
        assert report.rows == 0
        assert all(count == 0 for count in report.counts.values())

    def test_the_report_counts_every_class(self, conn):
        seed(conn, [v for v, _ in CORPUS])
        report = dry_run(conn)
        assert report.rows == len(CORPUS)
        assert report.counts[SubjectClass.VALID_PRINCIPAL_ID.value] == 2
        assert report.counts[SubjectClass.UNBINDABLE.value] == 3

    def test_repeats_count_as_rows_because_each_is_a_row_to_migrate(self, conn):
        seed(conn, [REAL_ENTITY], [REAL_ENTITY], [REAL_ENTITY])
        report = dry_run(conn)
        assert report.rows == 3
        assert report.distinct == 1

    def test_the_report_is_machine_readable_and_names_every_class(self, conn):
        seed(conn, [v for v, _ in CORPUS])
        parsed = json.loads(render_report(conn))
        assert set(parsed["counts"]) == {c.value for c in SubjectClass}
        assert parsed["destructive_writes"] == 0

    def test_examples_are_bounded_so_the_artefact_is_not_a_data_export(self, conn):
        seed(conn, [f"name number {i}" for i in range(50)])
        examples = dry_run(conn).examples[SubjectClass.LEGACY_FREE_TEXT.value]
        assert 0 < len(examples) <= 5

    def test_the_report_states_it_wrote_nothing(self, conn):
        """Stated rather than inferred from the absence of a warning."""
        seed(conn, [REAL_ENTITY])
        assert dry_run(conn).destructive_writes == 0


class TestTheMigrationGate:
    def _approval(self, conn, **kwargs: object) -> MigrationApproval:
        defaults: dict[str, object] = {
            "report_checksum": dry_run(conn).checksum,
            "approved_by": "editor:jane",
        }
        defaults.update(kwargs)
        return MigrationApproval(**defaults)  # type: ignore[arg-type]

    def test_a_migration_without_an_approval_is_refused(self, conn):
        """Run from muscle memory."""
        seed(conn, [REAL_ENTITY])
        with pytest.raises(MigrationNotApprovedError, match="no migration approval"):
            require_approval(conn, None)

    def test_an_unattributed_approval_is_refused(self, conn):
        seed(conn, [REAL_ENTITY])
        with pytest.raises(MigrationNotApprovedError, match="name who approved"):
            require_approval(conn, self._approval(conn, approved_by="  "))

    def test_an_approval_for_a_different_census_is_refused(self, conn):
        """Rows arrived after the report was read.

        The dangerous case, because the approval is genuine and the reviewer did
        look — at data that is no longer what is about to be migrated.
        """
        seed(conn, [REAL_ENTITY])
        approval = self._approval(conn)
        seed(conn, ["Marcus Rashford"])
        with pytest.raises(MigrationNotApprovedError, match="re-run the dry run"):
            require_approval(conn, approval)

    def test_unacknowledged_unbindable_values_halt_the_migration(self, conn):
        seed(conn, [REAL_ENTITY, "svc:editor"])
        with pytest.raises(MigrationNotApprovedError, match="not bindable"):
            require_approval(conn, self._approval(conn))

    def test_acknowledging_them_permits_it_and_they_are_still_never_converted(self, conn):
        seed(conn, [REAL_ENTITY, "svc:editor"])
        report = require_approval(conn, self._approval(conn, acknowledged_unbindable=True))
        assert report.unbindable_rows == 1

    def test_a_clean_column_passes_without_acknowledgement(self, conn):
        seed(conn, [REAL_ENTITY])
        assert require_approval(conn, self._approval(conn)).unbindable_rows == 0

    def test_the_gate_names_the_offending_values_not_merely_a_count(self, conn):
        """ "Thirty unbindable rows" is not something anyone can investigate."""
        seed(conn, [REAL_ENTITY, MISSING_ENTITY, "svc:editor", "Marcus Rashford"])
        offending = offending_values(conn)
        assert {c.value for c in offending} == {MISSING_ENTITY, "svc:editor", "Marcus Rashford"}
        assert all(isinstance(c, Classification) for c in offending)

    def test_the_gate_reads_and_never_writes(self, conn):
        """The gate runs before a destructive step; it must not be one itself."""
        seed(conn, [REAL_ENTITY])
        before = list(conn.execute(claims_table.select()))
        require_approval(conn, self._approval(conn))
        assert list(conn.execute(claims_table.select())) == before


def test_the_report_type_survives_json_round_trip():
    """The artefact is attached to a review, so it has to reload as it was."""
    report = DryRunReport(
        rows=2,
        distinct=2,
        counts={SubjectClass.VALID_ENTITY_ID.value: 1, SubjectClass.UNBINDABLE.value: 1},
        examples={SubjectClass.VALID_ENTITY_ID.value: (REAL_ENTITY,)},
    )
    parsed = json.loads(report.to_json())
    assert parsed["rows"] == 2
    assert parsed["counts"][SubjectClass.VALID_ENTITY_ID.value] == 1
    assert parsed["counts"][SubjectClass.AMBIGUOUS.value] == 0
