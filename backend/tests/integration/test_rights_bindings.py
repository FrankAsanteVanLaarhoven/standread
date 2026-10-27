"""The one writer for holder-owned competition vocabulary.

A binding is the only thing that turns a rights holder's term and a canonical
match competition into coverage. There is exactly one function that records one,
so there is exactly one place that can refuse a shape which cannot mean anything
— a second writer would be a second set of rules, and the looser one decides.

Most of these tests assert that the writer does **not** constrain something.
The many-to-many cardinality is load-bearing: the domain has holders whose
package term covers several competitions, and competitions covered by several
holders under different names. A uniqueness constraint protecting a tidier model
would make the real one unrepresentable.
"""

from __future__ import annotations

from datetime import UTC, datetime

import pytest
from sqlalchemy import create_engine, select

from nqfin.customers.repositories import bindings_for_holders, record_binding
from nqfin.customers.tables import rights_competition_bindings_table
from nqfin.persistence.store import create_schema

NOW = datetime(2026, 8, 9, 18, 0, tzinfo=UTC)
EDITOR = "svc:editor"


@pytest.fixture
def store(tmp_path):
    engine = create_engine(f"sqlite+pysqlite:///{tmp_path / 'b.db'}")
    create_schema(engine)
    yield engine
    engine.dispose()


def _record(conn, holder="prv_a", term="cmp_league", canonical="cmp_premier", **over):
    fields = {
        "rights_holder_id": holder,
        "rights_competition_id": term,
        "match_competition_id": canonical,
        "recorded_by_principal": EDITOR,
        "at": NOW,
    }
    fields.update(over)
    return record_binding(conn, **fields)


class TestABindingIsRecordedWithItsAuthor:
    def test_every_field_survives_the_round_trip(self, store):
        with store.begin() as conn:
            _record(conn, note="2026/27 domestic contract, clause 4")

        with store.connect() as conn:
            row = conn.execute(select(rights_competition_bindings_table)).mappings().one()

        assert row["rights_holder_id"] == "prv_a"
        assert row["rights_competition_id"] == "cmp_league"
        assert row["match_competition_id"] == "cmp_premier"
        assert row["recorded_by_principal"] == EDITOR
        assert row["note"] == "2026/27 domestic contract, clause 4"

    def test_the_author_is_required(self, store):
        """A binding asserts that a contract term means a particular football
        competition. That is an editorial judgement with commercial
        consequence, so it is attributed rather than anonymous."""
        with pytest.raises(ValueError, match="recorded_by_principal"), store.begin() as conn:
            _record(conn, recorded_by_principal="")

    def test_the_reader_returns_only_the_holders_asked_for(self, store):
        with store.begin() as conn:
            _record(conn, holder="prv_a")
            _record(conn, holder="prv_b", term="91")

        with store.connect() as conn:
            found = bindings_for_holders(conn, ["prv_a"])

        assert [b.rights_holder_id for b in found] == ["prv_a"]

    def test_asking_about_no_holders_reads_nothing(self, store):
        """A member with no grants must not cause a full-table read."""
        with store.begin() as conn:
            _record(conn)

        with store.connect() as conn:
            assert bindings_for_holders(conn, []) == []


class TestTheWriterRefusesOnlyWhatCannotMeanAnything:
    @pytest.mark.parametrize(
        "field", ["rights_holder_id", "rights_competition_id", "match_competition_id"]
    )
    def test_an_empty_identifier_is_refused(self, store, field):
        with pytest.raises(ValueError, match=field), store.begin() as conn:
            _record(conn, **{field: ""})

    def test_a_holder_and_a_competition_sharing_a_literal_is_recorded(self, store):
        """An earlier version refused this, and refusing it was the same mistake
        the binding table exists to eliminate.

        `rights_holder_id` and `match_competition_id` are different semantic
        types in different namespaces. A shared literal between them conveys
        nothing — including nothing suspicious — so rejecting it was lexical
        inference wearing a validation costume. The rule has to cut both ways:
        lexical equality never creates authority, and lexical inequality never
        removes it. Only an explicit domain relationship decides, and there is
        no domain invariant saying a holder's identifier may not coincide with
        some competition's.
        """
        with store.begin() as conn:
            _record(conn, holder="cmp_same", canonical="cmp_same", term="term_x")

        with store.connect() as conn:
            [binding] = bindings_for_holders(conn, ["cmp_same"])

        assert binding.rights_holder_id == binding.match_competition_id == "cmp_same"

    def test_a_term_and_a_competition_may_share_a_literal(self, store):
        """The collision this whole design exists for. Identical strings in the
        two namespaces are permitted to be *recorded* — what they are not
        permitted to do is establish coverage without this row existing."""
        with store.begin() as conn:
            _record(conn, holder="prv_a", term="cmp_same", canonical="cmp_same")

        with store.connect() as conn:
            [binding] = bindings_for_holders(conn, ["prv_a"])

        assert binding.rights_competition_id == binding.match_competition_id == "cmp_same"


class TestCardinalityIsNotNarrowedByStorage:
    def test_one_term_may_cover_many_competitions(self, store):
        """A package term. A uniqueness constraint on (holder, term) would force
        an author to discard every competition after the first."""
        with store.begin() as conn:
            _record(conn, term="package_x", canonical="cmp_premier")
            _record(conn, term="package_x", canonical="cmp_fa_cup")

        with store.connect() as conn:
            found = bindings_for_holders(conn, ["prv_a"])

        assert {b.match_competition_id for b in found} == {"cmp_premier", "cmp_fa_cup"}

    def test_many_holders_may_cover_one_competition_in_their_own_words(self, store):
        with store.begin() as conn:
            _record(conn, holder="prv_a", term="cmp_league", canonical="cmp_premier")
            _record(conn, holder="prv_b", term="91", canonical="cmp_premier")
            _record(conn, holder="lic_1", term="domestic_pack", canonical="cmp_premier")

        with store.connect() as conn:
            found = bindings_for_holders(conn, ["prv_a", "prv_b", "lic_1"])

        assert {b.rights_competition_id for b in found} == {"cmp_league", "91", "domestic_pack"}
        assert {b.match_competition_id for b in found} == {"cmp_premier"}

    def test_an_exact_repeat_is_a_duplicate_rather_than_a_revision(self, store):
        from sqlalchemy.exc import IntegrityError

        with store.begin() as conn:
            _record(conn)

        with pytest.raises(IntegrityError), store.begin() as conn:
            _record(conn)
