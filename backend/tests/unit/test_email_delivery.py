"""Whether a member actually receives what the product says was sent.

The failure this guards is not an outage. It is a product that reports "check
your inbox for a verification link" to somebody no message was ever sent to,
who then waits, cannot verify, and cannot finish creating an account — with
nothing anywhere saying so. That state existed: the server configured no
transport, fell back to an in-memory recorder, and the signup surface reported
delivery regardless.

So the property under test is narrow and load-bearing: an adapter must be able
to say whether it reaches a real inbox, and the two kinds must never be
indistinguishable from outside.
"""

from __future__ import annotations

import smtplib
from dataclasses import replace
from email.message import EmailMessage

import pytest

from nqfin.customers.delivery import (
    RecordingDelivery,
    SmtpDelivery,
    SmtpSettings,
)

SETTINGS = SmtpSettings(
    host="smtp.example.invalid",
    port=587,
    sender="NQ-FIN <no-reply@example.invalid>",
    base_url="https://nqfin.example.invalid/",
)


class _Server:
    """A stand-in SMTP server that records instead of sending."""

    def __init__(self, fail: Exception | None = None) -> None:
        self.messages: list[EmailMessage] = []
        self.started_tls = False
        self.logged_in: tuple[str, str] | None = None
        self._fail = fail

    def __enter__(self) -> _Server:
        return self

    def __exit__(self, *_exc: object) -> None:
        return None

    def starttls(self, context: object = None) -> None:
        self.started_tls = True

    def login(self, username: str, password: str) -> None:
        self.logged_in = (username, password)

    def send_message(self, message: EmailMessage) -> None:
        if self._fail is not None:
            raise self._fail
        self.messages.append(message)


@pytest.fixture
def server(monkeypatch: pytest.MonkeyPatch) -> _Server:
    captured = _Server()
    monkeypatch.setattr(smtplib, "SMTP", lambda *a, **k: captured)
    return captured


class TestAnAdapterSaysWhetherItReachesAnybody:
    def test_the_recorder_admits_it_reaches_nobody(self):
        """The whole point. A recorder that claimed otherwise would let the
        product keep telling people to check an empty inbox."""
        assert RecordingDelivery().reaches_a_real_inbox is False

    def test_a_configured_transport_says_it_does(self):
        assert SmtpDelivery(SETTINGS).reaches_a_real_inbox is True


class TestWhatIsActuallySent:
    def test_a_verification_message_carries_a_usable_link(self, server: _Server):
        SmtpDelivery(SETTINGS).send_verification("member@example.invalid", "tok-123")

        sent = server.messages[0]
        assert sent["To"] == "member@example.invalid"
        assert sent["From"] == SETTINGS.sender
        body = sent.get_content()
        # The link must be one a member can follow, against the public base URL
        # rather than whatever host the API happens to answer on.
        assert "https://nqfin.example.invalid/verify-email?token=tok-123" in body

    def test_a_reset_message_points_at_the_reset_page(self, server: _Server):
        SmtpDelivery(SETTINGS).send_password_reset("member@example.invalid", "tok-456")

        body = server.messages[0].get_content()
        assert "https://nqfin.example.invalid/reset-password?token=tok-456" in body
        assert "used once" in body

    def test_the_base_url_is_not_doubled_when_it_ends_in_a_slash(self, server: _Server):
        """`.../` plus `/verify-email` is a 404 nobody would think to test."""
        SmtpDelivery(SETTINGS).send_verification("m@example.invalid", "t")

        assert "invalid//verify-email" not in server.messages[0].get_content()

    def test_a_verification_message_tells_a_stranger_to_ignore_it(self, server: _Server):
        """Somebody whose address was entered by mistake — or deliberately — must
        be told that doing nothing is safe."""
        SmtpDelivery(SETTINGS).send_verification("m@example.invalid", "t")

        assert "ignore this message" in server.messages[0].get_content()


class TestTransportSecurity:
    def test_tls_is_started_before_anything_is_sent(self, server: _Server):
        SmtpDelivery(SETTINGS).send_verification("m@example.invalid", "t")

        assert server.started_tls is True

    def test_credentials_are_sent_only_when_configured(self, server: _Server):
        SmtpDelivery(SETTINGS).send_verification("m@example.invalid", "t")
        assert server.logged_in is None

        SmtpDelivery(
            replace(SETTINGS, username="u", password="p")  # noqa: S106 — stand-in, never sent anywhere
        ).send_verification("m@example.invalid", "t")
        assert server.logged_in == ("u", "p")

    def test_tls_can_be_disabled_only_explicitly(self, server: _Server):
        """For a local capture server. The default is on, because a default-off
        transport is one somebody ships."""
        SmtpDelivery(replace(SETTINGS, start_tls=False)).send_verification("m@example.invalid", "t")

        assert server.started_tls is False


class TestFailureIsNotSwallowed:
    @pytest.mark.parametrize(
        "error", [smtplib.SMTPException("refused"), OSError("connection reset")]
    )
    def test_a_failed_send_raises_rather_than_reporting_success(
        self, monkeypatch: pytest.MonkeyPatch, error: Exception
    ):
        """Logging and continuing would return success to a member whose account
        can never be verified — the exact failure this class exists to remove."""
        monkeypatch.setattr(smtplib, "SMTP", lambda *a, **k: _Server(fail=error))

        with pytest.raises((smtplib.SMTPException, OSError)):
            SmtpDelivery(SETTINGS).send_verification("m@example.invalid", "t")

    def test_the_token_never_reaches_the_log(
        self, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
    ):
        """An error report containing a live reset link is a password reset for
        whoever reads the error report."""
        monkeypatch.setattr(smtplib, "SMTP", lambda *a, **k: _Server(fail=OSError("down")))

        with caplog.at_level("ERROR"), pytest.raises(OSError, match="down"):
            SmtpDelivery(SETTINGS).send_password_reset("member@example.invalid", "secret-token")

        assert "secret-token" not in caplog.text
        # Nor the address: pairing "delivery failed" with an address turns an
        # outage report into a list of who signed up and when.
        assert "member@example.invalid" not in caplog.text
