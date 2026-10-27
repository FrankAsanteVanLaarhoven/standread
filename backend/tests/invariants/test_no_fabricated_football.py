"""No application invents a real club, competition or player.

`apps/public-web` has enforced this in its own vitest suite since M6.4. This
file states it once for **every** JavaScript application, because the rule is a
property of the product rather than of one app — and it was
`apps/intelligence-os`, vendored from a separate repository, that proved the
per-app version insufficient: it arrived naming Liverpool, Arsenal, Real Madrid,
the Premier League and Haaland, with invented scores and a hardcoded
`confidence: 0.54` attached to them.

**Why a fabricated name is worse here than in most products.** The whole claim
of this system is that what it shows is traceable to evidence. A screen
populated with a familiar name to make it look alive teaches a reader that the
rest of the screen is populated the same way, and a confidence figure beside it
is a number with nothing behind it — the exact artefact `confidence.py` exists
to refuse.

Synthetic data is fine and expected; the OS shell's repository facade already
labels it `SYNTHETIC_DEMO` in the envelope. What is not fine is synthetic data
wearing a real person's name. A synthetic Haaland is still a real footballer
with invented numbers attached to him.

Provider adapters are exempt and listed explicitly: an adapter that maps an
upstream API's league names is an integration detail, not a screen. Whether
those adapters may run at all is a separate question, answered by
`docs/data-sources.md` and enforced by the fail-closed switch in the OS shell's
provider config.
"""

from __future__ import annotations

import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
APPS = ROOT / "apps"

#: Names a reader would recognise. Deliberately a short, unambiguous list —
#: exhaustive detection is impossible, and the point is to catch the specific
#: move of reaching for a familiar name to make a screen look populated.
REAL_NAMES = (
    "Arsenal",
    "Chelsea",
    "Liverpool",
    "Tottenham",
    "Manchester United",
    "Manchester City",
    "Man Utd",
    "Man City",
    "Real Madrid",
    "Barcelona",
    "Bayern",
    "Juventus",
    "Napoli",
    "Sevilla",
    "Ajax",
    "Celtic",
    "Benfica",
    "Premier League",
    "Champions League",
    "La Liga",
    "LaLiga",
    "Serie A",
    "Bundesliga",
    "Ligue 1",
    "Eredivisie",
    "Haaland",
    "Mbappe",
    "Mbappé",
    "Messi",
    "Ronaldo",
    "Salah",
    "Bellingham",
)

#: Broadcasters with no agreement, no integration and no implementation.
#:
#: A placeholder named `sky` is eventually read as evidence that an integration
#: exists. There is none, and every one would need a signed agreement first.
UNSUPPORTED_BROADCASTERS = ("Sky Sports", "DAZN", "TNT Sports", "BT Sport", "YouTube TV")

#: Directories whose contents map an upstream API rather than render a screen.
#:
#: Narrow on purpose. Widening this is how the rule stops applying — an
#: exemption is a decision, so it is written here where it can be argued with.
ADAPTER_DIRS = ("lib/server/providers",)

#: Directories that never reach a user.
IGNORED = ("node_modules", ".next", "dist", "build", "coverage", "test-results")

#: Test sources, which name the forbidden strings in order to forbid them.
#:
#: `apps/public-web/tests/no-fabrication.test.ts` holds the same list as this
#: file. Sweeping it reports the guard as a violation of the rule it enforces —
#: a rule's own statement must neither satisfy it nor trip it. This repository
#: has hit that three times now: a comment disabling the route guard that
#: explained the route boundary, a docstring naming `TruthStatus` to say no
#: model carries one, and this.
TEST_SOURCES = re.compile(r"(^|/)(tests?|e2e|__tests__)/|\.(test|spec)\.tsx?$")


def javascript_apps() -> list[Path]:
    return sorted(p for p in APPS.iterdir() if (p / "package.json").is_file())


def rendering_sources(app: Path) -> list[Path]:
    """Every TypeScript file in an app that can put something on a screen."""
    found: list[Path] = []
    # `.ts` and `.tsx` exactly. `rglob("*.ts*")` also matches `.tsbuildinfo`
    # and any `.ts.bak`/`.ts.tmp` an editor or `sed -i` leaves behind — which
    # made the sweep read stale copies of files it had just been asked to
    # check, and a mutation that emptied every real source still passed.
    for path in sorted([*app.rglob("*.ts"), *app.rglob("*.tsx")]):
        posix = path.as_posix()
        if any(f"/{ignored}/" in posix for ignored in IGNORED):
            continue
        if any(f"/{adapter}/" in posix for adapter in ADAPTER_DIRS):
            continue
        if TEST_SOURCES.search(posix):
            continue
        found.append(path)
    return sorted(found)


ALL_SOURCES = [(app.name, path) for app in javascript_apps() for path in rendering_sources(app)]


class TestTheSweepReachesEveryApplication:
    """Every check below is an absence check. If the file list is wrong they
    all pass and none of them mean anything."""

    def test_it_found_every_application(self):
        names = {app.name for app in javascript_apps()}

        assert {"public-web", "intelligence-explorer", "intelligence-os"} <= names

    @pytest.mark.parametrize("app", javascript_apps(), ids=lambda p: p.name)
    def test_each_application_contributes_sources(self, app: Path):
        assert len(rendering_sources(app)) > 5, app.name

    def test_the_sweep_is_large_enough_to_be_meaningful(self):
        assert len(ALL_SOURCES) > 150

    def test_the_adapter_exemption_actually_excludes_something(self):
        """The exemption is only defensible if it is narrow. If it stopped
        matching, these files would be swept and the test would fail for a
        reason unrelated to the rule — so its scope is asserted, not assumed."""
        excluded = [
            path
            for app in javascript_apps()
            for path in app.rglob("*.ts")
            if any(f"/{adapter}/" in path.as_posix() for adapter in ADAPTER_DIRS)
            and "node_modules" not in path.as_posix()
        ]

        assert excluded, "the provider-adapter exemption matches nothing"
        assert all("intelligence-os" in path.as_posix() for path in excluded)


class TestNoFabricatedFootballObject:
    @pytest.mark.parametrize("name", REAL_NAMES)
    def test_no_application_names(self, name: str):
        pattern = re.compile(rf"\b{re.escape(name)}\b")
        offenders = sorted(
            f"{app}:{path.relative_to(APPS / app).as_posix()}"
            for app, path in ALL_SOURCES
            if pattern.search(path.read_text(encoding="utf-8", errors="ignore"))
        )

        assert offenders == []

    @pytest.mark.parametrize("broadcaster", UNSUPPORTED_BROADCASTERS)
    def test_no_application_implies_an_integration_with(self, broadcaster: str):
        """Scoped to the applications that have no rule of their own.

        `public-web` enforces this with a distinction this sweep cannot make: a
        broadcaster may be named in copy that *refuses* an integration — the
        rights page says "there is no field anywhere in NQ-FIN that accepts a
        Sky, TNT, DAZN or YouTube TV credential", which is the promise itself
        and must be renderable. Its own suite splits that from copy implying an
        integration exists. Duplicating the rule here without the distinction
        would forbid the sentence that states the guarantee, so this covers the
        apps that would otherwise have no check at all.
        """
        pattern = re.compile(rf"\b{re.escape(broadcaster)}\b")
        offenders = sorted(
            f"{app}:{path.name}"
            for app, path in ALL_SOURCES
            if app != "public-web"
            and pattern.search(path.read_text(encoding="utf-8", errors="ignore"))
        )

        assert offenders == []

    def test_public_web_still_owns_the_stricter_broadcaster_rule(self):
        """Anti-vacuity for the exemption above. If that suite stopped
        enforcing it, the exemption would silently become a hole."""
        own = (APPS / "public-web" / "tests" / "no-fabrication.test.ts").read_text(encoding="utf-8")

        assert "UNSUPPORTED_PROVIDERS" in own
        assert "DAZN" in own

    def test_the_invented_corpus_is_actually_there(self):
        """Positive control, and the one that matters most.

        Every check above passes against an application that renders nothing at
        all. This asserts the synthetic world exists under invented names — so
        a green result means "populated with invented data" rather than
        "populated with nothing"."""
        corpus = "\n".join(
            path.read_text(encoding="utf-8", errors="ignore")
            for app, path in ALL_SOURCES
            if app == "intelligence-os"
        )

        for invented in ("Northbridge Athletic", "Vale City", "Meridian United"):
            assert invented in corpus


class TestExternalProvidersFailClosed:
    """Two connectors shipped `defaultLive: true` — TheSportsDB fixtures and
    BBC/Guardian RSS — so booting the application made unlicensed requests to
    third parties with no credential and no decision.

    Whether NQ-FIN may retrieve, retain, derive from and redistribute another
    organisation's reporting is a legal determination recorded in
    `docs/data-sources.md`. "No key required" answers the technical question
    and none of the four rights questions, and this product redistributes to
    paying members.
    """

    CONFIG = APPS / "intelligence-os" / "lib" / "server" / "config.ts"

    def test_the_switch_exists_and_defaults_to_refusing(self):
        source = self.CONFIG.read_text(encoding="utf-8")

        assert "NQFIN_ALLOW_EXTERNAL_PROVIDERS" in source
        assert 'process.env.NQFIN_ALLOW_EXTERNAL_PROVIDERS === "1"' in source

    def test_default_live_cannot_reach_the_network_on_its_own(self):
        """The specific regression: `defaultLive: true` used to be sufficient.
        It must now be gated behind the same switch as a credential."""
        source = self.CONFIG.read_text(encoding="utf-8")
        gate = source[source.index("export function isLive") :]

        assert "if (!externalProvidersPermitted()) return false" in gate

    def test_the_providers_that_shipped_open_are_still_declared(self):
        """Anti-vacuity. If the two `defaultLive` entries were simply deleted,
        the checks above would pass while the question they encode went
        unrecorded — and the next person to add a connector would find no
        precedent saying it must fail closed."""
        source = self.CONFIG.read_text(encoding="utf-8")

        # `"defaultLive: true,"` with the trailing comma, because the prose
        # above it names the flag to explain the rule — and a count that reads
        # its own explanation is the trap this file already documents twice.
        assert source.count("defaultLive: true,") == 2
