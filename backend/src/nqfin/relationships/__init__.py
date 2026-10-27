"""Typed temporal relationships between entities.

Sits above :mod:`nqfin.domain` and :mod:`nqfin.entities` because a relationship
joins two resolved entities and is justified by an adjudicated claim, so it
needs both. Nothing in ``domain`` or ``entities`` imports from here.
"""

from __future__ import annotations
