"""The wall's read of the match domain. One route, and deliberately one.

This is not a fixtures API. It is the read side of one member surface: the live
wall needs to name the matches it can offer, and every field it publishes is one
the match domain can prove a source asserted.

**Nothing here reconciles.** Two providers who filed different team sheets, or
who disagree about whether a match has kicked off, produce an unnamed side and a
withheld state rather than a chosen answer. Choosing is M6.5-D, which has not
argued its policy yet, and a route that chose anyway would publish one
provider's account wearing the authority of a decided one.

**No identifier crosses the boundary the match domain draws.** A participant is
published as a *mention* and a surface form, never as an `EntityId`: a fixture
filed twenty minutes before kickoff routinely names a club the entity layer has
not resolved, and an entity field here would invite a caller to fabricate one.
`tests/invariants/test_match_identity_boundary.py` sweeps this module for
exactly that, which is why it is registered there.

**The competition identifier is not a licence key.** `competition_id` below is a
match-domain `CompetitionId` — `cmp_` followed by a uuid — and the
`competition_id` that `/v1/rights/decide` matches against
`NqfinContentEntitlement.competitions` is a licence term from a rights holder.
The two namespaces look alike and are not, so this publishes the match one under
a name that says so. A tile passing it to the rights engine gets
`COMPETITION_NOT_COVERED` and metadata-only, which is the correct fail-closed
answer until somebody maps a competition to a licence.
"""

from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict

from nqfin.api.routers.customers import CustomerDep, StateDep, _engine
from nqfin.persistence.match_store import MatchLineageError, load_match_records
from nqfin.queries.wall import FixtureContext, wall_contexts

router = APIRouter(prefix="/v1/wall", tags=["Live wall"])


class WallParticipant(BaseModel):
    """One side of a fixture, as filed."""

    model_config = ConfigDict(extra="forbid")

    mention_id: str
    """A mention, never an entity. The match domain refuses that conversion and
    a sweep asserts there is no function anywhere that performs it."""

    asserted_name: str | None
    """`None` when no team sheet has been filed, or when sources filed
    different names. Named `asserted_name` rather than `name` because it is
    what one or more sources said, which is a weaker claim than a fact."""

    contested: bool


class WallFixtureRow(BaseModel):
    """One fixture the wall may offer. Every field provable, or absent."""

    model_config = ConfigDict(extra="forbid")

    fixture_id: str
    home: WallParticipant
    away: WallParticipant
    scheduled_kickoff: datetime | None
    competition_id: str | None
    """Match-domain identifier. **Not** the licence key `/v1/rights/decide`
    matches entitlements against — see the module docstring."""

    competition_name: str | None
    asserted_state: str | None
    """The state every source that spoke agrees on. `None` means nobody has
    asserted one, or sources disagree; the two fields below separate those. A
    client treating `None` as "scheduled" would be inventing the most common
    answer."""

    state_contested: bool
    sources_asserting_state: int


class WallFixturesOut(BaseModel):
    """The wall's fixtures, and what this answer does not cover.

    `known_gaps` travels with the rows rather than being documented elsewhere,
    because what a wall is *not* showing is the part a member cannot infer from
    what it is showing.
    """

    model_config = ConfigDict(extra="forbid")

    rows: tuple[WallFixtureRow, ...]
    total: int
    as_of: datetime
    known_gaps: tuple[str, ...]


#: Stated on every response. Facts about this answer's limits, not prose.
_KNOWN_GAPS: tuple[str, ...] = (
    "only fixture revisions nothing supersedes are shown",
    "no reconciliation across providers: a disputed name or state is withheld, not chosen",
    "no score, no odds and no prediction — this domain derives none of them",
    "a fixture appearing here says nothing about whether it may be streamed",
)


def _row(context: FixtureContext) -> WallFixtureRow:
    return WallFixtureRow(
        fixture_id=context.fixture_id,
        home=WallParticipant(
            mention_id=context.home.mention_id,
            asserted_name=context.home.asserted_name,
            contested=context.home.contested,
        ),
        away=WallParticipant(
            mention_id=context.away.mention_id,
            asserted_name=context.away.asserted_name,
            contested=context.away.contested,
        ),
        scheduled_kickoff=context.scheduled_kickoff,
        competition_id=context.competition_id,
        competition_name=context.competition_name,
        asserted_state=context.asserted_state.value if context.asserted_state else None,
        state_contested=context.state_contested,
        sources_asserting_state=context.sources_asserting_state,
    )


@router.get("/fixtures", response_model=WallFixturesOut)
def wall_fixtures(customer: CustomerDep, state: StateDep) -> WallFixturesOut:
    """Every fixture in force, oldest kickoff first.

    Authenticated because the wall is a member surface, and unfiltered by member
    because a fixture is not held by anybody: what a member may *watch* is the
    rights engine's answer and is asked separately. Conflating the two here
    would make "this match exists" and "you may stream it" one query, and the
    first would start being withheld for the second's reasons.

    A broken revision lineage returns no rows rather than a partial list.
    `load_match_records` refuses the whole read when a chain forks, and a wall
    that quietly dropped the unreadable fixtures would show a shorter list with
    nothing indicating it was short.
    """
    engine = _engine(state)
    now = state.clock()
    try:
        with engine.connect() as conn:
            contexts = wall_contexts(load_match_records(conn))
    except MatchLineageError as error:
        return WallFixturesOut(
            rows=(),
            total=0,
            as_of=now,
            known_gaps=(*_KNOWN_GAPS, f"no fixtures could be read: {error.code.value}"),
        )

    rows = tuple(_row(context) for context in contexts)
    return WallFixturesOut(rows=rows, total=len(rows), as_of=now, known_gaps=_KNOWN_GAPS)


#: Every path this router publishes, for the structural sweeps.
PUBLISHED_PATHS: tuple[str, ...] = ("/v1/wall/fixtures",)

__all__ = [
    "PUBLISHED_PATHS",
    "WallFixtureRow",
    "WallFixturesOut",
    "WallParticipant",
    "router",
]
