"""Where a verification or reset link goes.

An adapter, because a raw token is the one value in this domain that must reach
exactly one place — the address it was issued for — and nowhere else. Not a log
line, not an audit row, not an API response. An audit entry containing a live
reset token is a password reset for whoever reads the audit log.

The default implementation records deliveries in memory. That is right for a
test and explicitly wrong for a deployment, which is why it says so and why the
sending method is the seam a real transport replaces.
"""

from __future__ import annotations

import logging
import smtplib
import ssl
from dataclasses import dataclass, field
from email.message import EmailMessage
from typing import Protocol

logger = logging.getLogger(__name__)


class EmailDelivery(Protocol):
    """The only thing that may be handed a raw token."""

    def send_verification(self, email: str, token: str) -> None: ...

    def send_password_reset(self, email: str, token: str) -> None: ...

    @property
    def reaches_a_real_inbox(self) -> bool:
        """Whether a member will actually receive what this sends.

        Exists so the product can stop telling people to check an inbox nothing
        was sent to. A recording adapter answers ``False`` and the signup and
        reset surfaces say what really happened instead; only a configured
        transport answers ``True``.

        Without this the two are indistinguishable from the outside, and the
        failure is silent in the worst possible place — a member waiting for a
        message that was never sent, unable to finish creating their account.
        """
        ...


@dataclass(frozen=True, slots=True)
class Delivery:
    """One message that would have been sent."""

    kind: str
    email: str
    token: str


@dataclass
class RecordingDelivery:
    """Keeps deliveries in memory so a test can read the token it needs.

    **Not a deployment transport.** It holds live tokens in process memory,
    which is exactly what a real one must not do, and it is the default only so
    that a misconfigured deployment fails by sending nothing rather than by
    sending somewhere unintended.
    """

    sent: list[Delivery] = field(default_factory=list)

    def send_verification(self, email: str, token: str) -> None:
        self.sent.append(Delivery("verification", email, token))

    def send_password_reset(self, email: str, token: str) -> None:
        self.sent.append(Delivery("password_reset", email, token))

    def latest(self, kind: str, email: str) -> str | None:
        for delivery in reversed(self.sent):
            if delivery.kind == kind and delivery.email == email:
                return delivery.token
        return None

    @property
    def reaches_a_real_inbox(self) -> bool:
        """Never. Nothing here leaves the process."""
        return False


@dataclass(frozen=True, slots=True)
class SmtpSettings:
    """What a real transport needs. All of it, or none of it."""

    host: str
    port: int
    sender: str
    base_url: str
    """Where a member follows the link back to. The link is built here rather
    than by the caller so that no other module has to hold a raw token long
    enough to format it into a string."""

    username: str | None = None
    password: str | None = None
    start_tls: bool = True


@dataclass(frozen=True, slots=True)
class SmtpDelivery:
    """Sends verification and reset links over SMTP.

    Deliberately built on the standard library. A transactional-email SDK would
    be one more dependency, one more credential, and one more third party
    holding addresses and live tokens; SMTP is what every provider already
    speaks, so this works against a real service, a relay, or a local capture
    server without the code knowing which.

    **A failed send raises.** The alternative — logging and continuing — returns
    success to a member whose account can never be verified, which is exactly
    the failure this class exists to remove. The caller decides what a failed
    send means for the request.

    Nothing here logs the token. An error report containing a live reset link is
    a password reset for whoever reads the error report.
    """

    settings: SmtpSettings

    @property
    def reaches_a_real_inbox(self) -> bool:
        return True

    def send_verification(self, email: str, token: str) -> None:
        self._send(
            email,
            subject="Verify your NQ-FIN account",
            lede="Confirm this address to finish creating your NQ-FIN account.",
            link=f"{self.settings.base_url.rstrip('/')}/verify-email?token={token}",
            action="Verify this address",
            footer=(
                "If you did not create an NQ-FIN account, ignore this message and "
                "nothing further will happen."
            ),
        )

    def send_password_reset(self, email: str, token: str) -> None:
        self._send(
            email,
            subject="Reset your NQ-FIN password",
            lede="Use the link below to choose a new NQ-FIN password.",
            link=f"{self.settings.base_url.rstrip('/')}/reset-password?token={token}",
            action="Choose a new password",
            footer=(
                "If you did not ask to reset your password, ignore this message. "
                "The link can be used once and expires shortly."
            ),
        )

    def _send(
        self,
        email: str,
        *,
        subject: str,
        lede: str,
        link: str,
        action: str,
        footer: str,
    ) -> None:
        message = EmailMessage()
        message["Subject"] = subject
        message["From"] = self.settings.sender
        message["To"] = email
        message.set_content(f"{lede}\n\n{action}:\n{link}\n\n{footer}\n")

        try:
            with smtplib.SMTP(self.settings.host, self.settings.port, timeout=15) as server:
                if self.settings.start_tls:
                    server.starttls(context=ssl.create_default_context())
                if self.settings.username and self.settings.password:
                    server.login(self.settings.username, self.settings.password)
                server.send_message(message)
        except (smtplib.SMTPException, OSError) as error:
            # The address is not logged either. Pairing "delivery failed" with a
            # member's email address in a log turns an outage report into a list
            # of who signed up and when.
            logger.error("email delivery failed: %s", type(error).__name__)
            raise


__all__ = [
    "Delivery",
    "EmailDelivery",
    "RecordingDelivery",
    "SmtpDelivery",
    "SmtpSettings",
]
