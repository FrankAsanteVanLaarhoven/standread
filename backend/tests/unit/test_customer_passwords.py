"""Password hashing, and the ways a verifier leaks.

Security code that is only exercised through a sign-in route is security code
whose failure modes nobody has looked at. These are the properties that matter
on their own: hashes are salted, verification is constant-time, a corrupt row
does not become a 500, and nothing reversible is ever stored.
"""

from __future__ import annotations

import pytest

from nqfin.customers.passwords import (
    MIN_PASSWORD_LENGTH,
    WeakPasswordError,
    hash_password,
    needs_rehash,
    new_session_token,
    new_verification_token,
    token_digest,
    verify_password,
)

GOOD = "a-long-enough-passphrase"


class TestHashing:
    def test_a_correct_password_verifies(self):
        assert verify_password(GOOD, hash_password(GOOD))

    def test_a_wrong_password_does_not(self):
        assert not verify_password("something-else-entirely", hash_password(GOOD))

    def test_the_same_password_hashes_differently_every_time(self):
        """A fresh salt per hash. Without it, two members with one password share
        a hash, and one cracked hash is two accounts."""
        assert hash_password(GOOD) != hash_password(GOOD)

    def test_the_password_never_appears_in_the_hash(self):
        assert GOOD not in hash_password(GOOD)

    def test_the_parameters_travel_with_the_hash(self):
        """So raising the cost later re-hashes on next sign-in rather than
        locking out everyone whose hash predates the change."""
        stored = hash_password(GOOD)

        scheme, n, r, _p, salt, key = stored.split("$")
        assert scheme == "scrypt"
        assert int(n) >= 2**14
        assert int(r) >= 8
        assert salt
        assert key

    def test_a_hash_at_current_parameters_needs_no_rehash(self):
        assert not needs_rehash(hash_password(GOOD))

    @pytest.mark.parametrize(
        "stored",
        ["", "not-a-hash", "bcrypt$1$1$1$x$y", "scrypt$8$8$1$x$y", "scrypt$only$three$parts"],
    )
    def test_a_weaker_or_unparseable_hash_is_flagged_for_rehash(self, stored):
        assert needs_rehash(stored)


class TestRefusals:
    @pytest.mark.parametrize("password", ["", "short", "a" * (MIN_PASSWORD_LENGTH - 1)])
    def test_a_short_password_is_refused(self, password):
        with pytest.raises(WeakPasswordError):
            hash_password(password)

    def test_length_is_the_only_composition_rule(self):
        """Character-class requirements push people toward `Password1!` and a
        predictable substitution pattern. Length is what costs an attacker."""
        assert hash_password("aaaaaaaaaaaaaaaaaaaa")
        assert hash_password("correct horse battery staple")

    @pytest.mark.parametrize(
        "stored", ["", "garbage", "scrypt$x$y$z$q$r", "scrypt$16384$8$1$notbase64$!!"]
    )
    def test_a_corrupt_stored_hash_returns_false_rather_than_raising(self, stored):
        """A row this cannot parse is corrupt storage. Turning that into a 500
        during sign-in tells an attacker they found one."""
        assert verify_password(GOOD, stored) is False

    def test_an_empty_password_never_verifies_against_a_real_hash(self):
        assert not verify_password("", hash_password(GOOD))


class TestTokens:
    def test_session_tokens_are_unpredictable_and_unique(self):
        tokens = {new_session_token() for _ in range(200)}

        assert len(tokens) == 200
        assert all(len(t) >= 32 for t in tokens)

    def test_verification_tokens_are_unique(self):
        assert len({new_verification_token() for _ in range(200)}) == 200

    def test_what_is_stored_is_a_digest_not_the_token(self):
        """A session table full of live tokens hands every account to whoever
        reads one backup."""
        token = new_session_token()

        digest = token_digest(token)

        assert token not in digest
        assert len(digest) == 64
        assert digest == token_digest(token)

    def test_two_tokens_digest_differently(self):
        assert token_digest(new_session_token()) != token_digest(new_session_token())
