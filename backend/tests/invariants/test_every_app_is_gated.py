"""Every application in `apps/` is covered by the gate.

`apps/intelligence-explorer` was not. It is a real application — the internal
research surface journalists read the intelligence API through — and it was in
neither `make check` nor CI. Nothing ran its lint, its types, its tests or its
build, and nothing looked at its dependencies. It sat three high-severity
advisories behind for exactly as long as that was true, and the hand-written
mirror of the internal API it renders was never compared against the contract.

That was not a decision anybody made. It is what happens when a second
application is added and the gate names the first one by path.

So this file asserts the property rather than the instance: whatever is in
`apps/` is in `JS_APPS`, and `JS_APPS` is what every web target runs over. A
third application is then a build failure until somebody wires it in, rather
than a surface that is quietly unexamined for a year.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[2]
APPS = ROOT / "apps"
MAKEFILE = (ROOT / "Makefile").read_text(encoding="utf-8")
WORKFLOW = yaml.safe_load((ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8"))


def javascript_apps() -> list[str]:
    """Every directory under `apps/` that is a JavaScript project."""
    return sorted(
        f"apps/{path.name}" for path in APPS.iterdir() if (path / "package.json").is_file()
    )


def _make_variable(name: str) -> list[str]:
    """The values of a simply-expanded Makefile variable, one level deep."""
    match = re.search(rf"^{name} :?= (.+)$", MAKEFILE, re.MULTILINE)
    assert match, f"the Makefile declares no {name}"
    resolved: list[str] = []
    for token in match.group(1).split():
        reference = re.fullmatch(r"\$\((\w+)\)", token)
        resolved.extend(_make_variable(reference.group(1)) if reference else [token])
    return resolved


class TestTheGateNamesEveryApplication:
    def test_the_repository_actually_holds_more_than_one(self):
        """Anti-vacuity. Every assertion below is a comparison against this
        list, and a discovery that returned nothing would satisfy all of them
        while the gate covered nothing at all."""
        found = javascript_apps()

        assert len(found) >= 2
        assert "apps/public-web" in found
        assert "apps/intelligence-explorer" in found

    def test_make_runs_over_every_one(self):
        assert sorted(_make_variable("JS_APPS")) == javascript_apps()

    @pytest.mark.parametrize("target", ["web-lint", "web-typecheck", "web-test", "web-build"])
    def test_each_web_target_iterates_rather_than_naming_one_app(self, target: str):
        """A target that names `$(WEB)` directly checks the public application
        and reports green for both."""
        body = re.search(rf"^{target}:.*?\n((?:\t.*\n|\n)*)", MAKEFILE, re.MULTILINE)
        assert body, f"the Makefile declares no {target}"

        assert "$(JS_APPS)" in body.group(1), target

    def test_ci_runs_over_every_one(self):
        matrix = WORKFLOW["jobs"]["web"]["strategy"]["matrix"]["app"]

        assert sorted(matrix) == javascript_apps()

    def test_ci_does_not_stop_at_the_first_failing_application(self):
        """`fail-fast` would hide the second application's failures behind the
        first's, which is how one app's breakage becomes the other's silence."""
        assert WORKFLOW["jobs"]["web"]["strategy"]["fail-fast"] is False


class TestEachApplicationCanActuallyBeGated:
    @pytest.mark.parametrize("app", javascript_apps())
    def test_it_declares_the_scripts_the_gate_calls(self, app: str):
        scripts = json.loads((ROOT / app / "package.json").read_text())["scripts"]

        for script in ("build", "test", "lint"):
            assert script in scripts, f"{app} has no `{script}` script"

    @pytest.mark.parametrize("app", javascript_apps())
    def test_it_has_a_lint_configuration_the_gate_can_use(self, app: str):
        """`eslint .` on a project with no flat config fails with "no files
        matching the pattern", which is not a lint pass — and was the state of
        the explorer, whose eslint predated flat config entirely."""
        assert (ROOT / app / "eslint.config.mjs").is_file(), app

    @pytest.mark.parametrize("app", javascript_apps())
    def test_it_forbids_any_in_its_own_source(self, app: str):
        """The rule that matters most for an application rendering an API
        response: `any` is how an untyped backend row becomes an untyped
        rendered value."""
        config = (ROOT / app / "eslint.config.mjs").read_text()

        assert '"@typescript-eslint/no-explicit-any": "error"' in config, app
