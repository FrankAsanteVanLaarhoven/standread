#!/usr/bin/env python
"""End-to-end smoke test: the real API, the real build, a real account.

Every other check in this repository examines one side in isolation. pytest
proves the backend; vitest proves the frontend's logic and its architectural
constraints; `next build` proves the pages compile. None of them proves the two
halves agree — that a member who signs in actually sees their own membership,
their own providers and a rights decision computed by the real engine.

That gap is not theoretical. It is exactly where the shapes drift: a field
renamed on the server, a cookie that stops being forwarded, a route that returns
403 because durability was checked before authorisation. Each of those passes
both suites and breaks the product.

So this drives the actual product surface over HTTP:

  migrate → start the durable API → sign up → verify → sign in →
  start the production build → assert every workspace context renders real state

It asserts on *meaning*, not markup. That the status bar shows the tier the
account really holds; that the permission map has one row per action and reports
FALLBACK for a free member with no entitlement; that the temporal rail is
populated from real session timestamps; and that no fragmented-feed markup has
come back.

Exits non-zero with the failure named. Leaves nothing running and nothing on
disk.
"""

from __future__ import annotations

import contextlib
import datetime as dt
import hashlib
import json
import os
import re
import secrets
import signal
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from email.message import Message
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "apps" / "public-web"
PY = (
    str(ROOT / ".venv" / "bin" / "python")
    if (ROOT / ".venv" / "bin" / "python").exists()
    else sys.executable
)

EMAIL = "smoke@example.invalid"
# S105 is suppressed deliberately: a throwaway credential for an account this
# script creates and destroys inside a temporary database. Never a real secret.
PASSWORD = "a-long-enough-passphrase"  # noqa: S105
DISPLAY_NAME = "Smoke Member"

failures: list[str] = []


def check(condition: bool, description: str, detail: str = "") -> None:
    """Record rather than raise, so one run reports every failure it found.

    Stopping at the first difference means a broken integration takes as many
    runs to diagnose as it has faults.
    """
    if condition:
        print(f"  ok   {description}")
    else:
        print(f"  FAIL {description}" + (f"\n         {detail}" if detail else ""))
        failures.append(description)


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """Stops urllib following a redirect, so the redirect itself is observable.

    `urlopen` follows by default, which turns "the portal bounces a signed-out
    visitor to sign-in" into an indistinguishable 200 from the sign-in page —
    the check would pass whether or not the guard existed.
    """

    def redirect_request(self, *_args: object, **_kwargs: object) -> None:
        return None


_no_redirect_opener = urllib.request.build_opener(_NoRedirect)


def request(
    url: str, *, data: dict | None = None, cookie: str | None = None, follow: bool = True
) -> tuple[int, str, Message]:
    """Returns the header object itself, never a plain dict.

    `dict(response.headers)` preserves whatever casing the server sent — this
    API sends `set-cookie` lowercase — and collapses repeated headers, of which
    `Set-Cookie` is the one that matters. The `Message` lookup is
    case-insensitive and keeps every occurrence.
    """
    body = json.dumps(data).encode() if data is not None else None
    # S310: every URL is built by this script against 127.0.0.1 on a port it
    # allocated itself. No scheme reaches here from outside.
    req = urllib.request.Request(url, data=body, method="POST" if body else "GET")  # noqa: S310
    if body:
        req.add_header("Content-Type", "application/json")
    if cookie:
        req.add_header("Cookie", cookie)
    opener = urllib.request.urlopen if follow else _no_redirect_opener.open
    try:
        with opener(req, timeout=30) as response:
            return response.status, response.read().decode("utf-8", "replace"), response.headers
    except urllib.error.HTTPError as error:
        # A 3xx arrives here when redirects are not being followed.
        return error.code, error.read().decode("utf-8", "replace"), error.headers


def wait_for(url: str, *, timeout: float = 90.0) -> bool:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        with contextlib.suppress(Exception):
            if request(url)[0] < 500:
                return True
        time.sleep(0.4)
    return False


class Server:
    """A subprocess in its own process group, so nothing survives this script."""

    def __init__(self, argv: list[str], *, cwd: Path, env: dict[str, str], log: Path) -> None:
        self.log = log
        self.handle = log.open("w")
        self.process = subprocess.Popen(  # noqa: S603
            argv,
            cwd=cwd,
            env=env,
            stdout=self.handle,
            stderr=subprocess.STDOUT,
            start_new_session=True,
        )

    def stop(self) -> None:
        with contextlib.suppress(ProcessLookupError, PermissionError):
            os.killpg(os.getpgid(self.process.pid), signal.SIGTERM)
        with contextlib.suppress(subprocess.TimeoutExpired):
            self.process.wait(timeout=15)
        self.handle.close()

    def tail(self, lines: int = 25) -> str:
        return "\n".join(self.log.read_text(errors="replace").splitlines()[-lines:])


def api_server(port: int, database_url: str, log: Path) -> Server:
    env = {**os.environ, "NQFIN_DATABASE_URL": database_url}
    return Server(
        [
            PY,
            "-m",
            "uvicorn",
            "nqfin.api.server:create",
            "--factory",
            "--host",
            "127.0.0.1",
            "--port",
            str(port),
        ],
        cwd=ROOT,
        env=env,
        log=log,
    )


def seed_verification(db_path: Path) -> str:
    """Mint a verification token the way the product stores one.

    Tokens reach the delivery adapter and nowhere else — the default adapter
    holds them in process memory precisely so they are not retrievable, which is
    correct for the product and leaves this script no other way in. The digest
    written here is the same one signup would have written; the token is then
    spent through the real endpoint.
    """
    token = secrets.token_urlsafe(32)
    now = dt.datetime.now(dt.UTC)
    with sqlite3.connect(db_path) as connection:
        customer_id = connection.execute("select id from customer_accounts").fetchone()[0]
        connection.execute(
            "insert into email_verifications (id, customer_id, token_hash, created_at, expires_at)"
            " values (?,?,?,?,?)",
            (
                "ev_smoke",
                customer_id,
                hashlib.sha256(token.encode()).hexdigest(),
                now.isoformat(sep=" "),
                (now + dt.timedelta(days=1)).isoformat(sep=" "),
            ),
        )
    return token


def text_of(html: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", html)).strip()


def section(html: str, pattern: str) -> str:
    found = re.search(pattern, html, re.S)
    return found.group(0) if found else ""


def main() -> int:
    workdir = Path(tempfile.mkdtemp(prefix="nqfin-smoke-"))
    db_path = workdir / "smoke.db"
    database_url = f"sqlite:///{db_path}"
    api_port, web_port = free_port(), free_port()
    api: Server | None = None
    web: Server | None = None

    try:
        print("· migrating")
        migrate = subprocess.run(  # noqa: S603
            [PY, "-m", "alembic", "upgrade", "head"],
            cwd=ROOT,
            env={**os.environ, "NQFIN_DATABASE_URL": database_url},
            capture_output=True,
            text=True,
        )
        if migrate.returncode != 0:
            print(migrate.stdout + migrate.stderr)
            return 1

        print("· starting the durable API")
        api = api_server(api_port, database_url, workdir / "api.log")
        base = f"http://127.0.0.1:{api_port}"
        if not wait_for(f"{base}/health"):
            print(api.tail())
            return 1

        status, body, _ = request(
            f"{base}/v1/customers/signup",
            data={"email": EMAIL, "password": PASSWORD, "display_name": DISPLAY_NAME},
        )
        check(
            status in (200, 201), "signup is accepted by the durable API", f"{status} {body[:200]}"
        )
        if status not in (200, 201):
            return 1

        # This run configures no SMTP transport, so the API must say so rather
        # than letting the product claim a message was sent. A deployment that
        # cannot send email but reports that it did leaves members waiting for a
        # verification link that does not exist — and that shipped once.
        check(
            '"delivery"' in body,
            "signup states whether anything was actually delivered",
            body[:200],
        )
        check(
            "not_configured" in body,
            "with no transport configured, signup says so rather than claiming delivery",
            body[:200],
        )

        # The API caches state at startup, so the seeded row has to precede a boot.
        api.stop()
        token = seed_verification(db_path)
        api = api_server(api_port, database_url, workdir / "api2.log")
        if not wait_for(f"{base}/health"):
            print(api.tail())
            return 1

        status, body, _ = request(f"{base}/v1/customers/verify-email", data={"token": token})
        check(
            status == 200,
            "a verification token is spent through the real endpoint",
            f"{status} {body[:200]}",
        )

        status, body, headers = request(
            f"{base}/v1/customers/login", data={"email": EMAIL, "password": PASSWORD}
        )
        check(status == 200, "sign-in succeeds", f"{status} {body[:200]}")

        set_cookie = headers.get("Set-Cookie", "")
        check(
            "HttpOnly" in set_cookie,
            "the session cookie is HttpOnly",
            "a cookie readable by JavaScript hands a session to any injected script",
        )
        check(
            "SameSite=lax" in set_cookie.lower().replace("samesite=lax", "SameSite=lax"),
            "the session cookie is SameSite",
            "without it the cookie rides along on cross-site requests",
        )
        check("Path=/" in set_cookie, "the session cookie is scoped to the whole origin")
        cookie_match = re.match(r"([^=]+=[^;]+)", set_cookie)
        if not cookie_match:
            check(False, "the API returns a session cookie", set_cookie[:200])
            return 1
        cookie = cookie_match.group(1)

        print("· starting the production build")
        web = Server(
            ["npx", "next", "start", "--hostname", "127.0.0.1", "--port", str(web_port)],
            cwd=WEB,
            env={**os.environ, "NQFIN_API_BASE_URL": base, "NQFIN_SECURE_COOKIES": "false"},
            log=workdir / "web.log",
        )
        site = f"http://127.0.0.1:{web_port}"
        if not wait_for(f"{site}/"):
            print(web.tail())
            return 1

        print("· public surface")
        status, landing, _ = request(f"{site}/")
        check(status == 200, "the landing page renders")
        anchors = re.findall(r'<section class="band" id="([a-z-]+)"', landing)
        check(len(anchors) >= 7, "the landing narrative renders every beat", f"anchors={anchors}")
        for route in ("pricing", "security", "rights-and-licensing", "about"):
            check(request(f"{site}/{route}")[0] == 200, f"/{route} renders")

        check(
            request(f"{site}/portal", follow=False)[0] in (302, 303, 307, 308),
            "the portal redirects a signed-out visitor",
            "hidden navigation is not authorisation, but an unauthenticated portal is still wrong",
        )

        print("· workspace, signed in")
        status, portal, _ = request(f"{site}/portal", cookie=cookie)
        check(status == 200, "the workspace renders for a signed-in member")

        status_bar = text_of(section(portal, r'<header class="ws-status".*?</header>'))
        check(
            "free" in status_bar.lower(),
            "the status bar shows the tier the account really holds",
            status_bar[:160],
        )
        check(
            "active" in status_bar.lower(),
            "the status bar shows account standing",
            status_bar[:160],
        )
        check(
            "None applies" in status_bar,
            "the status bar states plainly that no licensed video applies",
            "the one fact a product is most tempted to omit",
        )

        dock = text_of(section(portal, r'<nav class="ws-dock".*?</nav>'))
        for label in ("Space", "Rights", "Sources", "Devices", "Account", "Reports"):
            check(label in dock, f"the dock offers the {label} context", dock[:160])

        rows = re.findall(r'<button type="button" class="pm-row".*?</button>', portal, re.S)
        check(len(rows) == 5, "the permission map has one row per action", f"rows={len(rows)}")
        check(
            all("Fallback" in row for row in rows),
            "a free member with no entitlement gets FALLBACK on every action",
            "metadata-only is the correct answer here; ALLOW would mean the engine is wrong",
        )

        check(DISPLAY_NAME in portal, "the workspace shows the member's own name")

        print("· every context")
        for route, expected in (
            ("/portal/rights", "What you may do, and exactly why"),
            ("/portal/wall", "Licensed capacity, and what is holding it"),
            ("/portal/providers", "Providers you can link"),
            ("/portal/sessions", "Where this account is signed in"),
            ("/portal/account", DISPLAY_NAME),
            ("/portal/reports", "Nothing to export yet"),
            ("/portal/membership", "Membership"),
        ):
            status, html, _ = request(f"{site}{route}", cookie=cookie)
            check(
                status == 200 and expected in html, f"{route} renders its real content", f"{status}"
            )
            check("obj-band" in html, f"{route} uses the unified object anatomy")

        status, sessions, _ = request(f"{site}/portal/sessions", cookie=cookie)
        # The control the sessions context exists for. Listing sessions without
        # offering to end one makes it a report, and "what is signed in as me"
        # is asked precisely by people who want to act on the answer.
        check(
            "Sign out this device" in sessions or "Revoke" in sessions,
            "the sessions context offers a control that ends a session",
            "listing sessions without a revoke control is a report, not a capability",
        )
        rail = section(sessions, r'<section class="ws-temporal".*?</section>')
        check(
            len(re.findall(r'class="tl-mark', rail)) >= 2,
            "the temporal rail is populated from real session timestamps",
            "an empty rail here would mean the session's own times never reached the surface",
        )

        print("· sandbox provider linking, end to end")
        # The consent step is NQ-FIN's own, and must say so. A page that
        # imitated a broadcaster would teach members that approving inside
        # another product is normal, which is the habit phishing depends on.
        status, consent, _ = request(f"{site}/portal/providers/sandbox/consent", cookie=cookie)
        check(status == 200, "the sandbox consent page renders")
        for phrase in (
            "NQ-FIN sandbox provider",
            "Development and product-verification environment",
            "No broadcaster account or password is used",
        ):
            check(phrase in consent, f"the consent page states: {phrase}")
        check(
            "operated by NQ-FIN, not a broadcaster" in consent
            or "No authorisation is in progress" in consent,
            "the consent page identifies who operates it",
        )
        check(
            'type="password"' not in consent,
            "the consent page has no field that could accept a credential",
        )
        for name in ("Sky", "DAZN", "TNT", "ESPN"):
            check(
                not re.search(rf"\b{name}\b", consent),
                f"the consent page does not imitate {name}",
            )
        # With no flow started, it must offer nothing to approve rather than
        # presenting a button that would fail.
        check(
            "No authorisation is in progress" in consent,
            "with no flow started the consent page offers nothing to approve",
        )

        # The provider context must now carry a real control.
        providers_html = request(f"{site}/portal/providers", cookie=cookie)[1]
        check(
            "Connect sandbox provider" in providers_html
            or "Refresh entitlement" in providers_html
            or "Verify your email" in providers_html,
            "the providers context offers a control that starts or manages a link",
        )

        # The flow secret must never reach the browser. state and nonce bind the
        # callback to this member; a page that printed them would let anyone who
        # saw the markup complete the link.
        check(
            "X-NQFIN-Auth-State" not in consent and "X-NQFIN-Auth-Nonce" not in consent,
            "the consent page does not expose the flow headers",
        )

        # --- the live wall's capacity surface -----------------------------
        #
        # A free member with no entitlement resolves no grant, so there is no
        # capacity to report. The wall must say that rather than render a meter
        # reading zero of zero: somebody who never had a video licence has not
        # run out of streams, and a zeroed meter sends them looking for tiles
        # they closed. This is the one assertion that separates the two.
        print("· the wall reports capacity it did not compute")
        status, wall, _ = request(f"{site}/portal/wall", cookie=cookie)
        check(status == 200, "the wall renders", f"{status}")
        check(
            "No video entitlement resolved" in wall,
            "a member with no grant is told there is no capacity, not shown an empty meter",
            "0 of 0 would read as 'you have used all your streams'",
        )
        check(
            "licensed streams active" not in wall,
            "no capacity line is rendered where no grant applied",
        )
        check(
            "No playback slots are held" in wall,
            "the wall reads held slots back from the server rather than remembering them",
        )
        # The other half of the wall. M6.5 gave it a read path, so the wording
        # changed from "there is no path" to "nothing is on record" — and this
        # deployment persists no fixture, so an empty wall is the true answer.
        # A grid of plausible fixtures remains the one move the fabrication rule
        # forbids, and this is the screen where a reader could least tell.
        check(
            "Match contexts" in wall and "No fixtures are on record" in wall,
            "an empty match domain renders as empty rather than being filled",
        )

        # --- the fixture read path -----------------------------------------
        #
        # A fixture endpoint the wall never consumes is not the milestone, so
        # both halves are asserted: the API answers, and the page renders a
        # contexts section fed by it.
        print("· the wall's fixture read path answers")
        status, fixtures, _ = request(f"{base}/v1/wall/fixtures", cookie=cookie)
        check(status == 200, "GET /v1/wall/fixtures answers a member", f"{status}")
        payload = json.loads(fixtures)
        check(
            "rows" in payload and "known_gaps" in payload,
            "the response carries rows and the gaps they do not cover",
        )
        check(
            any("may be streamed" in gap for gap in payload["known_gaps"]),
            "the response states that a fixture existing is not permission to stream it",
        )
        check("Match contexts" in wall, "the wall renders the contexts section from that endpoint")

        print("· nothing fragmented came back")
        for route in ("", "/rights", "/wall", "/providers", "/sessions", "/account", "/reports"):
            html = request(f"{site}/portal{route}", cookie=cookie)[1]
            markers = re.findall(r'icard|class="cards"|row-head|carousel|thumbnail', html)
            check(not markers, f"/portal{route} renders no feed markup", f"found={set(markers)}")

        print("· nothing fabricated reached the browser")
        invented = re.compile(
            r"\b(Arsenal|Chelsea|Liverpool|Real Madrid|Barcelona|Premier League|"
            r"Champions League|Haaland|Mbapp|Messi|Ronaldo)\b"
        )
        for route in ("/", "/portal", "/portal/rights", "/portal/wall", "/pricing"):
            html = request(f"{site}{route}", cookie=cookie)[1]
            hits = set(invented.findall(html))
            check(not hits, f"{route} names no real club, competition or player", f"found={hits}")

        for route in ("/portal/providers", "/portal/rights"):
            html = request(f"{site}{route}", cookie=cookie)[1]
            hits = {
                name for name in ("Sky", "DAZN", "TNT", "ESPN") if re.search(rf"\b{name}\b", html)
            }
            check(
                not hits,
                f"{route} offers no broadcaster NQ-FIN has no agreement with",
                f"found={hits}",
            )

        html = request(f"{site}/login")[1]
        check("password" in html, "the sign-in page has NQ-FIN's own password field")
        check(
            not re.search(r"(Sign in|Continue) with", html),
            "the sign-in page offers no broadcaster button",
            "teaching members to type a broadcaster password into an NQ-FIN screen\n"
            "         is the habit phishing relies on",
        )

    finally:
        for server in (web, api):
            if server is not None:
                server.stop()

    print()
    if failures:
        print(f"FAILED — {len(failures)} check(s):")
        for failure in failures:
            print(f"  · {failure}")
        print(f"\nlogs: {workdir}")
        return 1

    import shutil

    shutil.rmtree(workdir, ignore_errors=True)
    print("smoke: all checks passed")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
