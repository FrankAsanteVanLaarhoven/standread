"""Classification of legacy ``Claim.subject_actor_ids`` values.

`subject_actor_ids` is reachable from `POST /claims`, typed `tuple[str, ...]`
with no value validation, and passed straight through. Any deployment that has
served traffic holds whatever callers sent. `new_actor_id()` has never been
called and no `act_` identifier exists anywhere in the tree, so there is no
legacy actor form to preserve — migration code treating `act_` as observed
production data would be speculative.

**This module classifies. It does not migrate.** Nothing here writes, and the
migration that eventually does is gated on an approved report produced from a
real deployment. Blind conversion to `EntityId` would manufacture exactly the
false binding M5.1.1 exists to prevent: a claim silently declared to be about a
footballer it was never about.

Classification is a pure function of ``(value, known entity ids)``. It reads no
clock, consults no mutable table, and returns the same answer however many times
it is asked — asserted, because a classifier that drifts turns an approval
artefact into a snapshot of one lucky run.
"""

from __future__ import annotations

import hashlib
import json
import re
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from enum import StrEnum, unique
from typing import Any

from sqlalchemy import select
from sqlalchemy.engine import Connection

from nqfin.domain.errors import NQFinError
from nqfin.persistence.tables import claims_table, entities_table

#: How many distinct examples to keep per class in a report. Enough for a
#: reviewer to recognise a pattern; few enough that the artefact stays readable
#: and does not become a bulk export of production strings.
EXAMPLES_PER_CLASS = 5

#: Shape minted by ``new_entity_id``: ``ent_`` plus 24 hex characters.
_ENTITY_ID = re.compile(r"^ent_[0-9a-f]{24}$")

#: Anything starting ``ent_`` that is not a well-formed id.
_ENTITY_ISH = re.compile(r"^ent_")

#: Principal schemes this system actually mints.
_PRINCIPAL = re.compile(r"^(svc|oidc):.+")

#: ``scheme:rest`` in some scheme nothing here issues.
_SCHEME_ISH = re.compile(r"^[A-Za-z][A-Za-z0-9_-]*:.+")


@unique
class SubjectClass(StrEnum):
    """What a stored subject value turned out to be.

    Total and mutually exclusive: every value lands in exactly one, asserted by
    test. A classifier with a gap silently drops rows, and dropped rows in this
    column are claims quietly detached from their subject.
    """

    VALID_ENTITY_ID = "valid_entity_id"
    """``ent_…`` and the entity exists. The only bindable class."""

    DANGLING_ENTITY_REF = "dangling_entity_ref"
    """``ent_…``, well formed, and no such entity.

    Split out from ambiguity deliberately. A well-formed reference to an entity
    that does not exist is not caller sloppiness — it is a data-loss signal, and
    it is the one class where halting and investigating matters more than
    triaging. Grouped with free text it would hide inside the noisiest bucket.
    """

    VALID_PRINCIPAL_ID = "valid_principal_id"
    """``svc:…`` or ``oidc:…`` — the conflation ADR-0020 describes, materialised
    as data. A security identity recorded as the subject of a football claim."""

    AMBIGUOUS = "ambiguous"
    """Shaped like an identifier this system cannot confirm: an ``ent_`` prefix
    with a malformed body, or a scheme nothing here issues. Distinct from free
    text because someone plainly intended an identifier."""

    LEGACY_FREE_TEXT = "legacy_free_text"
    """Readable content in no identifier shape at all — typically a name."""

    UNBINDABLE = "unbindable"
    """Empty, whitespace-only, or carrying control characters."""


#: The only class a migration may convert. Everything else is preserved and
#: never becomes a structured proposition endpoint.
BINDABLE: frozenset[SubjectClass] = frozenset({SubjectClass.VALID_ENTITY_ID})


class MigrationNotApprovedError(NQFinError):
    """Raised when a destructive migration is attempted without a matching approval.

    The gate exists so that converting this column is a decision somebody took
    against a report they read, rather than tribal knowledge about which values
    are "probably fine".
    """


@dataclass(frozen=True, slots=True)
class Classification:
    """One value, its class, and why."""

    value: str
    subject_class: SubjectClass
    reason: str

    @property
    def bindable(self) -> bool:
        return self.subject_class in BINDABLE


def classify(value: str, known_entity_ids: frozenset[str]) -> Classification:
    """Place one stored value in exactly one class.

    Pure. ``known_entity_ids`` is passed in rather than looked up so the
    function cannot acquire a hidden dependency on connection state, which is
    the usual way a "pure" classifier stops being idempotent.
    """
    if not value or not value.strip():
        return Classification(value, SubjectClass.UNBINDABLE, "empty or whitespace only")
    if any(ord(character) < 32 or ord(character) == 127 for character in value):
        return Classification(value, SubjectClass.UNBINDABLE, "contains control characters")

    if _ENTITY_ID.match(value):
        if value in known_entity_ids:
            return Classification(
                value, SubjectClass.VALID_ENTITY_ID, "well-formed entity id, entity exists"
            )
        return Classification(
            value,
            SubjectClass.DANGLING_ENTITY_REF,
            "well-formed entity id, no such entity — investigate before migrating",
        )

    if _PRINCIPAL.match(value):
        scheme = value.split(":", 1)[0]
        return Classification(
            value,
            SubjectClass.VALID_PRINCIPAL_ID,
            f"security principal ({scheme}:) recorded as a claim subject",
        )

    if _ENTITY_ISH.match(value):
        return Classification(
            value, SubjectClass.AMBIGUOUS, "entity-like prefix with a malformed body"
        )
    if _SCHEME_ISH.match(value):
        return Classification(
            value, SubjectClass.AMBIGUOUS, "identifier in a scheme this system does not issue"
        )

    return Classification(value, SubjectClass.LEGACY_FREE_TEXT, "no identifier shape")


def classify_all(
    values: Iterable[str], known_entity_ids: frozenset[str]
) -> tuple[Classification, ...]:
    return tuple(classify(value, known_entity_ids) for value in values)


@dataclass(frozen=True, slots=True)
class DryRunReport:
    """A read-only census of the column, and the artefact an approval names.

    Carries no rows — only counts and a bounded sample per class — so it can be
    attached to a review without exporting production data wholesale.
    """

    rows: int
    """Total subject values seen, counting repeats: a value appearing on twenty
    claims is twenty rows to migrate."""

    distinct: int
    counts: Mapping[str, int]
    examples: Mapping[str, tuple[str, ...]]
    destructive_writes: int = 0
    """Always zero. Present so the artefact states it rather than leaving a
    reader to infer it from the absence of a warning."""

    def to_json(self) -> str:
        return json.dumps(
            {
                "rows": self.rows,
                "distinct": self.distinct,
                "counts": {c.value: self.counts.get(c.value, 0) for c in SubjectClass},
                "examples": {c.value: list(self.examples.get(c.value, ())) for c in SubjectClass},
                "destructive_writes": self.destructive_writes,
            },
            sort_keys=True,
            indent=2,
        )

    @property
    def checksum(self) -> str:
        """Identifies the census this report describes.

        An approval names a checksum. If the column changes afterwards the
        recomputed checksum no longer matches and the gate refuses, so an
        approval cannot silently cover rows nobody reviewed.
        """
        return hashlib.sha256(self.to_json().encode("utf-8")).hexdigest()

    @property
    def unbindable_rows(self) -> int:
        return self.rows - self.counts.get(SubjectClass.VALID_ENTITY_ID.value, 0)


def _stored_subject_values(conn: Connection) -> list[str]:
    values: list[str] = []
    for row in conn.execute(select(claims_table.c.subject_actor_ids)).mappings():
        stored: Any = row["subject_actor_ids"]
        if isinstance(stored, list):
            values.extend(str(value) for value in stored)
    return values


def known_entity_ids(conn: Connection) -> frozenset[str]:
    return frozenset(str(row[0]) for row in conn.execute(select(entities_table.c.id)))


def dry_run(conn: Connection) -> DryRunReport:
    """Classify every stored subject value. Reads only; writes nothing."""
    values = _stored_subject_values(conn)
    classifications = classify_all(values, known_entity_ids(conn))

    counts: dict[str, int] = {c.value: 0 for c in SubjectClass}
    examples: dict[str, list[str]] = {c.value: [] for c in SubjectClass}
    for classification in classifications:
        key = classification.subject_class.value
        counts[key] += 1
        if classification.value not in examples[key] and len(examples[key]) < EXAMPLES_PER_CLASS:
            examples[key].append(classification.value)

    return DryRunReport(
        rows=len(values),
        distinct=len(set(values)),
        counts=counts,
        # Sorted so two runs over the same data produce the same bytes, and
        # therefore the same checksum.
        examples={key: tuple(sorted(sample)) for key, sample in examples.items()},
    )


@dataclass(frozen=True, slots=True)
class MigrationApproval:
    """A named person's decision, against a specific census."""

    report_checksum: str
    approved_by: str
    acknowledged_unbindable: bool = False
    """True when the approver has read that non-bindable values exist and
    accepts that they will be preserved rather than converted. Separate from the
    checksum so that approving a clean column and approving a lossy one are
    different acts."""


def require_approval(conn: Connection, approval: MigrationApproval | None) -> DryRunReport:
    """Refuse to proceed unless an approval matches the column as it stands now.

    Called by the migration before it touches anything. Three ways to fail, and
    each corresponds to a real way this goes wrong:

    * no approval — the migration was run from muscle memory
    * stale approval — rows arrived after the report was read
    * unacknowledged non-bindable rows — the approver saw a clean census, and
      the column is not clean
    """
    report = dry_run(conn)
    if approval is None:
        raise MigrationNotApprovedError(
            "no migration approval supplied; run the dry-run report and have it reviewed"
        )
    if not approval.approved_by.strip():
        raise MigrationNotApprovedError("a migration approval must name who approved it")
    if approval.report_checksum != report.checksum:
        raise MigrationNotApprovedError(
            f"approval is for census {approval.report_checksum[:12]} but the column now "
            f"hashes to {report.checksum[:12]}; re-run the dry run and re-approve"
        )
    if report.unbindable_rows and not approval.acknowledged_unbindable:
        raise MigrationNotApprovedError(
            f"{report.unbindable_rows} value(s) are not bindable and the approval does not "
            "acknowledge them; they will be preserved, never converted"
        )
    return report


def offending_values(conn: Connection) -> tuple[Classification, ...]:
    """Every non-bindable value, named, for the reviewer who has to act on them.

    Deliberately returns values rather than a count. "Thirty unbindable rows" is
    not something anyone can investigate.
    """
    values = sorted(set(_stored_subject_values(conn)))
    return tuple(c for c in classify_all(values, known_entity_ids(conn)) if not c.bindable)


def render_report(conn: Connection) -> str:
    """The read-only dry-run command's output."""
    return dry_run(conn).to_json()


def main(argv: Sequence[str] | None = None) -> int:  # pragma: no cover - thin CLI shell
    import sys

    from sqlalchemy import create_engine

    args = list(sys.argv[1:] if argv is None else argv)
    if len(args) != 1:
        print("usage: python -m nqfin.persistence.legacy_subjects <database-url>", file=sys.stderr)
        return 2
    engine = create_engine(args[0])
    with engine.connect() as conn:
        print(render_report(conn))
    return 0


if __name__ == "__main__":  # pragma: no cover - entry point
    raise SystemExit(main())
