"""What a membership tier may see of the intelligence graph.

Scope, never truth. A tier decides how much of a record a member is shown and
how many rows they may pull; it never changes what the record says. A claim that
is `CONTESTED` is contested for a Free member and for an Enterprise one, and a
protected source is protected for both. Anything else would make the tier a
second opinion about the evidence, which is the one thing this product cannot
sell.

Two consequences follow and are enforced by tests:

* **Redaction is not a tier feature.** No tier unlocks a protected source's
  identity. Paying more must never buy the thing a source was promised.
* **Warnings and coverage survive every tier.** Reducing detail is legitimate;
  removing the statement that detail is missing is not, because a member with a
  narrower view needs *more* warning about the edges of it, not less.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import StrEnum, unique

from nqfin.customers.models import MembershipTier


@unique
class IntelligenceCapability(StrEnum):
    """What a tier may ask the facade for.

    Named for the reader's question rather than for a route, so a route can be
    split or renamed without the policy changing meaning.
    """

    #: Find entities, claims and sources by name.
    SEARCH = "SEARCH"
    #: Open an entity and read its current state.
    ENTITY_OVERVIEW = "ENTITY_OVERVIEW"
    #: The relationships currently in force.
    RELATIONSHIP_SUMMARY = "RELATIONSHIP_SUMMARY"
    #: How a relationship changed over time.
    RELATIONSHIP_HISTORY = "RELATIONSHIP_HISTORY"
    #: The claims attached to an entity.
    CLAIMS = "CLAIMS"
    #: Who first asserted a claim, and through how many lineages.
    PROVENANCE = "PROVENANCE"
    #: Which independent lineages corroborate it.
    CORROBORATION = "CORROBORATION"
    #: What contradicts it.
    CONTRADICTIONS = "CONTRADICTIONS"
    #: What replaced it, and when.
    SUPERSESSION = "SUPERSESSION"
    #: A source's publication and correction history, customer-safe.
    SOURCE_HISTORY = "SOURCE_HISTORY"


@dataclass(frozen=True, slots=True)
class IntelligenceScope:
    """What one tier may do, and how much of it at a time."""

    capabilities: frozenset[IntelligenceCapability]
    page_limit: int
    #: How many categories of a global search return rows. Free members get a
    #: narrower sweep rather than a truncated one, so what they do see is whole.
    search_categories: frozenset[str]

    def allows(self, capability: IntelligenceCapability) -> bool:
        return capability in self.capabilities


_FREE = frozenset(
    {
        IntelligenceCapability.SEARCH,
        IntelligenceCapability.ENTITY_OVERVIEW,
        IntelligenceCapability.RELATIONSHIP_SUMMARY,
        IntelligenceCapability.CLAIMS,
    }
)

_FAN_PREMIUM = _FREE | {
    IntelligenceCapability.PROVENANCE,
    IntelligenceCapability.SOURCE_HISTORY,
    IntelligenceCapability.RELATIONSHIP_HISTORY,
}

_PROFESSIONAL = _FAN_PREMIUM | {
    IntelligenceCapability.CORROBORATION,
    IntelligenceCapability.CONTRADICTIONS,
    IntelligenceCapability.SUPERSESSION,
}

#: Absence is denial. A capability missing from a tier's set is refused rather
#: than defaulted on, so a new capability added tomorrow is invisible to every
#: tier until somebody decides which ones get it.
INTELLIGENCE_SCOPE: dict[MembershipTier, IntelligenceScope] = {
    MembershipTier.FREE: IntelligenceScope(
        capabilities=_FREE,
        page_limit=10,
        search_categories=frozenset({"entities"}),
    ),
    MembershipTier.FAN_PREMIUM: IntelligenceScope(
        capabilities=_FAN_PREMIUM,
        page_limit=25,
        search_categories=frozenset({"entities", "claims"}),
    ),
    MembershipTier.PROFESSIONAL: IntelligenceScope(
        capabilities=_PROFESSIONAL,
        page_limit=100,
        search_categories=frozenset({"entities", "claims", "sources", "relationships"}),
    ),
    MembershipTier.ENTERPRISE: IntelligenceScope(
        capabilities=_PROFESSIONAL,
        page_limit=250,
        search_categories=frozenset({"entities", "claims", "sources", "relationships"}),
    ),
}


def scope_for(tier: MembershipTier) -> IntelligenceScope:
    """The scope for a tier. Unknown tiers get the narrowest, never the widest."""
    return INTELLIGENCE_SCOPE.get(tier, INTELLIGENCE_SCOPE[MembershipTier.FREE])


def effective_limit(tier: MembershipTier, requested: int | None) -> int:
    """The page size actually used.

    Clamped server-side, always. A limit the client chooses is a limit the
    client can raise, and the whole point of a tiered page size is that it is
    not negotiable from the browser.
    """
    ceiling = scope_for(tier).page_limit
    if requested is None:
        return ceiling
    return max(1, min(requested, ceiling))


#: Stated on every response, so a member can tell a narrow answer from an empty
#: one. "You are seeing this much because of your tier" is a different fact from
#: "there is nothing here", and conflating them makes the product look emptier
#: than the graph is.
REDACTION_POLICY = "customer-safe-v1"


__all__ = [
    "INTELLIGENCE_SCOPE",
    "REDACTION_POLICY",
    "IntelligenceCapability",
    "IntelligenceScope",
    "effective_limit",
    "scope_for",
]
