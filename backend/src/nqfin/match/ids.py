"""Match-domain identifier types.

Distinct ``NewType`` aliases, like :mod:`nqfin.domain.ids`, so that passing a
fixture id where a venue id is expected is a type error rather than a runtime
mystery. **No conversion function to or from any other namespace, in either
direction** — that is the ADR-0020 discipline, and the reason `ActorId` came to
mean three things is that one conversion was once convenient.

These live here rather than in :mod:`nqfin.domain.ids` because nothing in
``domain/`` names one. ``MentionId`` sits in ``domain/ids.py`` precisely because
``Claim.proposition`` names it; a ``FixtureId`` has no such claim on the
provenance graph.
"""

from __future__ import annotations

import uuid
from typing import NewType

CompetitionId = NewType("CompetitionId", str)
"""A competition **as a match-domain record**, not as an entity.

`EntityKind` already has `competition`, and this is deliberately not that. The
entity is the thing sources are joined on across a decade; this is one source's
assertion about the competition a fixture belongs to, carrying its own
provenance. Reaching for the entity here would make a merge in the entity layer
require one append per fixture to correct (ADR-0001 has no `UPDATE` path), which
is an O(fixtures) correction nobody will ever run."""

SeasonId = NewType("SeasonId", str)
VenueId = NewType("VenueId", str)

MatchTeamId = NewType("MatchTeamId", str)
"""A club **as it took the field in one fixture**.

Named `MatchTeam` and never `Team`. "Team" reads equally as "the club" and "the
eleven that played that night", and licensing one name for two meanings is
exactly how an identifier acquires a second job."""

FixtureId = NewType("FixtureId", str)
MatchObservationId = NewType("MatchObservationId", str)
"""One source's assertion that something happened in a fixture.

Deliberately **not** `MatchEventId`. A "match event" distinct from an
observation names a *reconciled* thing — the output of deciding between
sources — and minting its identifier in M6.5-A would pre-commit the
reconciliation policy that M6.5-D exists to argue about."""


def _mint(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:24]}"


def new_competition_id() -> CompetitionId:
    return CompetitionId(_mint("cmp"))


def new_season_id() -> SeasonId:
    return SeasonId(_mint("ssn"))


def new_venue_id() -> VenueId:
    return VenueId(_mint("ven"))


def new_match_team_id() -> MatchTeamId:
    return MatchTeamId(_mint("mtm"))


def new_fixture_id() -> FixtureId:
    return FixtureId(_mint("fix"))


def new_match_observation_id() -> MatchObservationId:
    return MatchObservationId(_mint("obs"))


__all__ = [
    "CompetitionId",
    "FixtureId",
    "MatchObservationId",
    "MatchTeamId",
    "SeasonId",
    "VenueId",
    "new_competition_id",
    "new_fixture_id",
    "new_match_observation_id",
    "new_match_team_id",
    "new_season_id",
    "new_venue_id",
]
