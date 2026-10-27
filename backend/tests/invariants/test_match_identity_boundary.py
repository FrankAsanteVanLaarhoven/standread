"""No canonical football entity may be stored anywhere in the match layer.

The domain half of this rule is asserted in `test_match_domain.py`, over the
five modules under `src/nqfin/match/`. That scope was correct when it was
written and stopped being correct the moment M6.5-B added tables: the guard
reads a package directory, and a column named `entity_id` in
`persistence/tables.py` is not in it. The constraint held only where it was
already easy to follow.

**The rule.** A match record names a club or a player by
:class:`~nqfin.domain.ids.MentionId` — what a source said on one occasion —
and the canonical entity is resolved on read. Storing an `EntityId` instead is
broken by ADR-0001 rather than by ADR-0010: there is no `UPDATE` path, so an
entity merge, split or re-adjudication could only be corrected by appending one
row *per match record*. Over a decade of fixtures that is an O(rows)
correction nobody will run, and the wrong club stays attached permanently.
Resolving from a mention makes the same correction one append that re-points
everything at once, because the merge closure is recomputed on read.

**What this file scans**, and why each surface is here rather than assumed:

* the match domain modules — where a field would be declared;
* the persistence tables — where a column would be added;
* the Alembic migrations — where a column can arrive without ever appearing in
  `tables.py`, if somebody writes raw DDL;
* the match store and observation store — where reconstruction could resolve a
  mention and then write the answer back;
* the ingestion path — where a provider payload carrying a club id could be
  mapped straight onto one;
* the API schemas — where a response model could publish one even if no table
  holds it.

Every sweep here is an absence check, and an absence check passes on an empty
file list. Each therefore carries an **anti-vacuity control** naming something
the sweep must find. Without those, a mistyped path proves the walker is broken
rather than the code clean — which is the failure mode this repository has hit
more than once.
"""

from __future__ import annotations

import ast
import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]

#: Every file the rule applies to, grouped so a failure names the surface.
#:
#: Paths rather than a glob over `src/`, because the rule is about the match
#: layer specifically: `entity_store.py` stores `EntityId` values and must, and
#: a sweep wide enough to catch it would have to carve out exceptions until it
#: caught nothing.
SURFACES: dict[str, tuple[Path, ...]] = {
    "domain": tuple(sorted((ROOT / "src" / "nqfin" / "match").rglob("*.py"))),
    "tables": (ROOT / "src" / "nqfin" / "persistence" / "tables.py",),
    "stores": (
        ROOT / "src" / "nqfin" / "persistence" / "match_store.py",
        ROOT / "src" / "nqfin" / "persistence" / "observation_store.py",
    ),
    "ingestion": (ROOT / "src" / "nqfin" / "ingestion" / "observations.py",),
    # The read surface, registered the day it landed. The forward guard below
    # existed to force exactly this: a match model at the API boundary is where
    # a `home_club_entity_id` would be most tempting and least visible.
    "read_api": (
        ROOT / "src" / "nqfin" / "api" / "routers" / "match.py",
        ROOT / "src" / "nqfin" / "queries" / "wall.py",
    ),
    "migrations": tuple(
        path
        for path in sorted((ROOT / "migrations" / "versions").glob("*.py"))
        if re.search(r"match|observation", path.read_text(encoding="utf-8"), re.IGNORECASE)
    ),
}

#: The two shared schema modules, which still hold no match type.
#:
#: A match read surface now exists — `api/routers/match.py`, swept under
#: `read_api` above — and it publishes its own response models rather than
#: adding them here. That separation is the thing still worth guarding: the
#: customer and internal schema families are shared by every other route, and a
#: match type landing in one of them would put `FixtureId` in front of callers
#: who never asked for the match domain.
SCHEMA_MODULES = (
    ROOT / "src" / "nqfin" / "api" / "internal_schemas.py",
    ROOT / "src" / "nqfin" / "api" / "customer_schemas.py",
)

#: Names that mean the match domain specifically.
#:
#: `MatchType` and `MatchDecision` belong to entity resolution and are not this
#: layer, so a pattern like `Match\w+` is too loose — it was, and it caught
#: `InternalSearchEntityRow.match_type` on the first run.
MATCH_TYPES = re.compile(
    r"\b(match_\w+_table|MatchObservation|MatchTeam|MatchSide|MatchTeamId|"
    r"FixtureId|FixtureState|CompetitionId|SeasonId|VenueId|MatchObservationId)\b"
)

ALL_FILES = tuple(path for group in SURFACES.values() for path in group)

#: Column and field names that name a canonical football entity.
#:
#: A regex over the *word*, so `team_entity_id`, `venue_entity_id` and
#: `home_club_entity_id` are all caught by the one rule — naming them
#: individually is a list somebody has to keep extending, and the one they
#: forget is the one that ships.
ENTITY_NAME = re.compile(r"\b\w*entity_id\b")

#: Where a match-layer file may legitimately say `entity_id`.
#:
#: Only the ingestion mapper's *input* side: a provider payload may carry a
#: supplier's own identifier for a club, which is not an NQ-FIN `EntityId`.
#: Nothing is exempt today; the set exists so that adding an exemption is a
#: visible, reviewed edit rather than a silent widening of the regex.
EXEMPT: frozenset[str] = frozenset()


def executable(source: str) -> str:
    """Source with docstrings removed.

    A rule's own explanation must neither satisfy the rule nor trip it. Several
    files below name `EntityId` in prose precisely to say why they do not carry
    one, and a scan reading prose would report those sentences as violations of
    the rules they describe.
    """
    tree = ast.parse(source)
    for node in ast.walk(tree):
        if isinstance(node, ast.Module | ast.ClassDef | ast.FunctionDef | ast.AsyncFunctionDef):
            body = node.body
            if (
                body
                and isinstance(body[0], ast.Expr)
                and isinstance(body[0].value, ast.Constant)
                and isinstance(body[0].value.value, str)
            ):
                node.body = body[1:] or [ast.Pass()]
    return ast.unparse(tree)


def match_region(path: Path) -> str:
    """The part of a shared file that belongs to the match layer.

    `tables.py` and the schema modules hold the whole application, and the rule
    is about the match tables only — `entity_resolutions` stores `EntityId`
    values and must. So a shared file is narrowed to the statements that name a
    match table, and a file that is wholly match-layer is returned entire.
    """
    source = executable(path.read_text(encoding="utf-8"))
    if "persistence/tables.py" not in path.as_posix():
        return source

    tree = ast.parse(source)
    kept = [rendered for node in tree.body if MATCH_TYPES.search(rendered := ast.unparse(node))]
    return "\n".join(kept)


# ------------------------------------------------------------ anti-vacuity


class TestTheSweepReachesEverySurface:
    """Every check below is an absence check over these files. If the file list
    is wrong, all of them pass and none of them mean anything."""

    def test_every_named_file_exists(self):
        missing = [path.as_posix() for path in ALL_FILES if not path.is_file()]

        assert missing == []
        assert len(ALL_FILES) >= 12

    @pytest.mark.parametrize("surface", sorted(SURFACES))
    def test_the_surface_is_not_empty(self, surface: str):
        assert SURFACES[surface], surface

    def test_the_sweep_discovers_every_match_table(self):
        """Named against the schema itself rather than a hand-written list, so
        a table added in a later increment is covered without an edit here."""
        declared = set(
            re.findall(
                r"^(match_\w+_table) = Table\(",
                (ROOT / "src" / "nqfin" / "persistence" / "tables.py").read_text(encoding="utf-8"),
                re.MULTILINE,
            )
        )
        region = match_region(ROOT / "src" / "nqfin" / "persistence" / "tables.py")

        assert len(declared) >= 8, declared
        assert {table for table in declared if table not in region} == set()

    def test_the_sweep_discovers_the_match_repository_and_reconstruction_path(self):
        stores = match_region(ROOT / "src" / "nqfin" / "persistence" / "match_store.py")

        assert "def load_match_records" in stores
        assert "insert(" in stores

    def test_the_sweep_discovers_the_ingestion_path(self):
        ingestion = match_region(ROOT / "src" / "nqfin" / "ingestion" / "observations.py")

        assert len(ingestion) > 500
        assert "SourceId" in ingestion or "source_id" in ingestion

    def test_the_sweep_discovers_both_match_migrations(self):
        names = {path.name for path in SURFACES["migrations"]}

        assert any("match_domain_persistence" in name for name in names)
        assert any("provider_observation_ingestion" in name for name in names)

    def test_the_match_read_surface_is_swept(self):
        """The forward guard, discharged.

        It read `test_there_is_still_no_match_read_surface` and existed to fail
        the day a match model reached the API, so that whoever added one had to
        register it. That day is M6.5: `api/routers/match.py` and
        `queries/wall.py` are now in `SURFACES["read_api"]`, so every rule in
        this file applies to them.
        """
        registered = {path.name for path in SURFACES["read_api"]}

        assert registered == {"match.py", "wall.py"}

    def test_the_shared_schema_modules_still_hold_no_match_type(self):
        """The read surface publishes its own models. A `FixtureId` in the
        shared customer or internal schemas would reach every caller of every
        other route, none of whom asked for the match domain."""
        named = {
            path.name: sorted(set(MATCH_TYPES.findall(executable(path.read_text("utf-8")))))
            for path in SCHEMA_MODULES
        }

        assert named == {"internal_schemas.py": [], "customer_schemas.py": []}, (
            "a match model reached the API schemas; add that module to SURFACES "
            "so the no-EntityId rule applies to it"
        )

    def test_the_match_type_pattern_does_not_catch_the_entity_layer(self):
        """`MatchType` and `MatchDecision` are entity resolution, not this
        layer. A looser pattern caught `match_type` on an entity search row and
        reported it as a match-layer violation."""
        assert not MATCH_TYPES.search("match_type: MatchType")
        assert not MATCH_TYPES.search("decision: MatchDecision")
        assert MATCH_TYPES.search("id: MatchObservationId")

    def test_the_stripper_removes_prose_and_keeps_code(self):
        """Tested directly, because every sweep inherits its blind spots and a
        stripper that deletes too much makes all of them pass."""
        stripped = executable('"""A docstring naming EntityId."""\nx: int = 1\n')

        assert "EntityId" not in stripped
        assert "x: int = 1" in stripped

    def test_narrowing_a_shared_file_keeps_the_match_half_and_drops_the_rest(self):
        """`tables.py` holds `entity_resolutions`, which stores `EntityId`
        values legitimately. If the narrowing dropped the match tables instead,
        every check below would pass over an empty string."""
        region = match_region(ROOT / "src" / "nqfin" / "persistence" / "tables.py")

        assert "match_observations_table" in region
        assert "entity_resolutions_table" not in region


# ----------------------------------------------------------------- the rule


class TestNoCanonicalEntityReachesTheMatchLayer:
    @pytest.mark.parametrize("path", ALL_FILES, ids=lambda p: f"{p.parent.name}/{p.name}")
    def test_no_entity_id_column_or_field(self, path: Path):
        """Catches `entity_id`, `team_entity_id`, `venue_entity_id` and any
        other spelling ending in the same word."""
        offenders = sorted(set(ENTITY_NAME.findall(match_region(path))) - EXEMPT)

        assert offenders == [], f"{path.name} names {offenders}"

    @pytest.mark.parametrize("path", ALL_FILES, ids=lambda p: f"{p.parent.name}/{p.name}")
    def test_no_entity_id_annotation(self, path: Path):
        offenders = [line for line in match_region(path).splitlines() if "EntityId" in line]

        assert offenders == [], f"{path.name}: {offenders[:2]}"

    @pytest.mark.parametrize("path", SURFACES["tables"] + SURFACES["migrations"])
    def test_no_foreign_key_into_the_canonical_entity_tables(self, path: Path):
        """A column can point at `entities.id` while being named something
        else entirely, so the name sweep above would miss it."""
        region = match_region(path)
        offenders = re.findall(r'ForeignKey\(\s*["\'](entities|entity_\w+)\.', region)

        assert offenders == [], f"{path.name} -> {offenders}"

    @pytest.mark.parametrize("path", SURFACES["stores"] + SURFACES["ingestion"])
    def test_reconstruction_does_not_resolve_an_identity_and_store_it(self, path: Path):
        """The subtle version: nothing here has an `entity_id` column, but a
        reconstruction that called `canonical_id` and wrote the answer back
        would have re-created the problem in a value rather than a schema."""
        region = match_region(path)

        for resolver in ("canonical_id", "resolution_in_force", "EntityRegistry"):
            assert resolver not in region, f"{path.name} calls {resolver}"

    @pytest.mark.parametrize("path", ALL_FILES, ids=lambda p: f"{p.parent.name}/{p.name}")
    def test_no_cast_from_a_mention_to_an_entity(self, path: Path):
        """One convenient conversion is how `ActorId` came to mean three
        things. There is no function anywhere that turns a mention into an
        entity id, and the match layer must not be where the first one lands."""
        region = match_region(path)

        for smell in ("EntityId(", "to_entity", "as_entity", "entity_for_mention"):
            assert smell not in region, f"{path.name} contains {smell}"

    def test_no_match_record_carries_both_a_mention_and_an_entity(self):
        """The shape that would look reasonable in review: keep the mention for
        provenance and cache the entity for speed. It is the same defect with a
        justification attached — the cached value still cannot be corrected
        without one append per row."""
        region = match_region(ROOT / "src" / "nqfin" / "persistence" / "tables.py")
        mentions = len(re.findall(r"mention_id", region))
        entities = len(ENTITY_NAME.findall(region))

        assert mentions > 0  # positive control: the match tables do use mentions
        assert entities == 0
