"""Every check, against every registered adapter."""

from __future__ import annotations

import pytest

from tests.conformance.cases import CONFORMANCE_CHECKS
from tests.conformance.registry import REGISTRY


@pytest.mark.parametrize("under_test", REGISTRY, ids=[entry.name for entry in REGISTRY])
@pytest.mark.parametrize(
    "check", CONFORMANCE_CHECKS, ids=[c.__name__.removeprefix("check_") for c in CONFORMANCE_CHECKS]
)
def test_adapter_conformance(check, under_test):  # type: ignore[no-untyped-def]
    check(under_test.adapter, under_test.raw)


def test_every_adapter_is_registered():
    """A new adapter that nobody registered is a new adapter nobody tested."""
    import inspect

    from nqfin.ingestion import adapters as adapters_module

    defined = {
        name
        for name, obj in inspect.getmembers(adapters_module, inspect.isclass)
        if obj.__module__ == adapters_module.__name__ and name.endswith("Adapter")
    }
    registered = {type(entry.adapter).__name__ for entry in REGISTRY}
    assert defined == registered, (
        f"adapters defined but not under conformance test: {sorted(defined - registered)}"
    )
