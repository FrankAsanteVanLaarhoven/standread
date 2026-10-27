"""Football name normalisation.

Names are the worst identifiers in football and the only ones most sources
provide. This module encodes the specific ways football names vary across
providers, each of which is a real failure observed in real feeds:

* **Ordering.** Structured feeds emit ``Dijk, Virgil van``; social posts emit
  ``Virgil van Dijk``.
* **Diacritics.** ``Özil`` appears as ``Ozil`` (stripped) and ``Oezil``
  (transliterated). These are different strings and neither is wrong, so both
  are generated as variants rather than one being picked as canonical.
* **Particles.** ``van``, ``de``, ``dos``, ``bin`` are capitalised
  inconsistently, sometimes dropped, and sometimes fused into the surname.
* **Mononyms.** ``Fred``, ``Casemiro``, ``Rodri``. Single-token names are
  extremely high-collision and are treated as such - see :func:`is_mononym`.
* **Suffixes.** ``Jr``, ``Júnior``, ``Filho``, ``Neto`` are part of the name in
  Brazilian usage and dropped inconsistently by feeds.

Nothing here decides identity. It produces comparable forms; the decision lives
in :mod:`nqfin.entities.matching`, where the consequences are explicit.
"""

from __future__ import annotations

import re
import unicodedata

#: Name particles. Retained in the full form but strippable for surname
#: comparison, because feeds disagree about whether they belong to the surname.
PARTICLES: frozenset[str] = frozenset(
    {
        "van",
        "von",
        "de",
        "del",
        "della",
        "der",
        "den",
        "dos",
        "das",
        "da",
        "di",
        "du",
        "la",
        "le",
        "el",
        "al",
        "bin",
        "ibn",
        "ter",
        "ten",
        "op",
        "af",
        "av",
        "mc",
        "mac",
    }
)

#: Generational suffixes, dropped inconsistently across providers.
SUFFIXES: frozenset[str] = frozenset(
    {"jr", "junior", "senior", "sr", "filho", "neto", "segundo", "ii", "iii"}
)

#: German and Nordic transliterations. Applied as an *alternative* form: both
#: "muller" and "mueller" are produced, because a provider may use either and
#: neither is more correct.
_TRANSLITERATIONS = (
    ("ä", "ae"),
    ("ö", "oe"),
    ("ü", "ue"),
    ("ß", "ss"),
    ("æ", "ae"),
    ("ø", "oe"),
    ("å", "aa"),
)

# Typographic apostrophes and accents appear verbatim in real names
# (N'Golo, O'Neill written with curly quotes) and in feed exports, so they
# are matched here
# deliberately rather than being a stray unicode confusable.
_PUNCTUATION = re.compile(r"[’'`´\-.]")  # noqa: RUF001
_NON_ALPHANUMERIC = re.compile(r"[^a-z0-9 ]")
_WHITESPACE = re.compile(r"\s+")


def _strip_diacritics(value: str) -> str:
    decomposed = unicodedata.normalize("NFKD", value)
    return "".join(ch for ch in decomposed if not unicodedata.combining(ch))


def _transliterate(value: str) -> str:
    for source, target in _TRANSLITERATIONS:
        value = value.replace(source, target)
    return value


def reorder_inverted(value: str) -> str:
    """Convert ``Surname, Forename`` to ``Forename Surname``.

    Only a single comma is treated as an inversion. Two or more commas usually
    means a feed has packed extra fields into the name, which is a payload we
    should not silently reinterpret.
    """
    if value.count(",") != 1:
        return value
    surname, _, forename = value.partition(",")
    surname, forename = surname.strip(), forename.strip()
    if not surname or not forename:
        return value.replace(",", " ")
    return f"{forename} {surname}"


def normalised(value: str) -> str:
    """The primary comparable form: lowercase, unaccented, unpunctuated."""
    reordered = reorder_inverted(value)
    folded = _strip_diacritics(reordered.casefold())
    without_punctuation = _PUNCTUATION.sub("", folded)
    alphanumeric = _NON_ALPHANUMERIC.sub(" ", without_punctuation)
    return _WHITESPACE.sub(" ", alphanumeric).strip()


def variants(value: str) -> frozenset[str]:
    """Every comparable form of a name.

    Two names match on their *variant sets intersecting*, not on one canonical
    string being equal, because there is no single correct romanisation of
    ``Özil`` and picking one would make the other a non-match forever.
    """
    reordered = reorder_inverted(value).casefold()
    forms = {
        normalised(value),
        normalised(_transliterate(reordered)),
    }
    stripped = drop_suffixes(normalised(value))
    if stripped:
        forms.add(stripped)
    return frozenset(f for f in forms if f)


def tokens(value: str) -> tuple[str, ...]:
    normal = normalised(value)
    return tuple(normal.split()) if normal else ()


def drop_suffixes(normal: str) -> str:
    """Remove trailing generational suffixes.

    ``Vinícius Júnior`` and ``Vinicius`` should be comparable, but the suffix
    must be dropped only from the *end*: ``Junior Firpo`` is a forename.
    """
    parts = list(normal.split())
    while len(parts) > 1 and parts[-1] in SUFFIXES:
        parts.pop()
    return " ".join(parts)


def surname_core(value: str) -> str:
    """The surname with particles removed.

    ``Virgil van Dijk``, ``Van Dijk`` and ``Dijk, Virgil van`` all reduce to
    ``dijk``, which is what lets a social mention join a feed record.
    """
    parts = list(tokens(drop_suffixes(normalised(value))))
    if not parts:
        return ""
    core = [t for t in parts if t not in PARTICLES]
    return core[-1] if core else parts[-1]


def is_mononym(value: str) -> bool:
    """Whether a name is a single token.

    Brazilian football is full of these - Fred, Casemiro, Rodri, Ederson - and
    they collide constantly, both with each other and with forenames. A mononym
    is never sufficient evidence of identity on its own; see ADR-0010.
    """
    return len(tokens(value)) == 1


def initials_compatible(left: str, right: str) -> bool:
    """Whether one name could be an initialised form of the other.

    ``C. Ronaldo`` against ``Cristiano Ronaldo``. Requires the surname cores to
    agree and every abbreviated forename to be a prefix of its counterpart, so
    ``C. Ronaldo`` does not match ``Bruno Ronaldo``.
    """
    left_tokens, right_tokens = tokens(left), tokens(right)
    if not left_tokens or not right_tokens:
        return False
    if surname_core(left) != surname_core(right):
        return False
    if len(left_tokens) != len(right_tokens):
        return False
    for a, b in zip(left_tokens, right_tokens, strict=True):
        if a == b:
            continue
        shorter, longer = (a, b) if len(a) < len(b) else (b, a)
        if not longer.startswith(shorter):
            return False
    return True


def token_overlap(left: str, right: str) -> float:
    """Jaccard overlap of name tokens, ignoring particles and suffixes.

    A blunt similarity signal, used only to raise a candidate for human review.
    It never merges anything on its own.
    """
    left_set = {t for t in tokens(drop_suffixes(normalised(left))) if t not in PARTICLES}
    right_set = {t for t in tokens(drop_suffixes(normalised(right))) if t not in PARTICLES}
    if not left_set or not right_set:
        return 0.0
    return len(left_set & right_set) / len(left_set | right_set)


def blocking_keys(value: str) -> frozenset[str]:
    """Cheap keys for narrowing candidate comparisons.

    Blocking is a performance device, not a correctness one: a missed block
    means a missed candidate, so keys are generated generously. The surname
    core and every full variant are included.
    """
    keys = set(variants(value))
    core = surname_core(value)
    if core:
        keys.add(f"core:{core}")
    return frozenset(keys)
