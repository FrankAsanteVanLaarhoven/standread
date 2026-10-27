"""Scope, role and policy tests.

The property that matters most here: an ingestion credential can add evidence
all day and can never confirm a fact.
"""

from __future__ import annotations

import pytest
from hypothesis import given
from hypothesis import strategies as st

from nqfin.auth.policy import (
    EDITORIAL_STATUSES,
    AuthorizationError,
    Operation,
    authorize,
    required_scopes,
)
from nqfin.auth.principal import Principal, PrincipalKind
from nqfin.auth.scopes import ROLE_SCOPES, Role, Scope, parse_roles, scopes_for
from nqfin.domain.enums import TruthStatus
from nqfin.domain.ids import PrincipalId


def principal(*roles: Role) -> Principal:
    return Principal(
        actor_id=PrincipalId("actor:test"),
        kind=PrincipalKind.SERVICE,
        display_name="test",
        roles=frozenset(roles),
        credential_id="cred",
    )


class TestRoleScopes:
    def test_every_role_is_mapped(self):
        assert set(ROLE_SCOPES) == set(Role)

    def test_an_ingestor_can_assert_but_never_transition(self):
        """The single most important authorisation property in the system."""
        scopes = ROLE_SCOPES[Role.INGESTOR]
        assert Scope.ASSERT in scopes
        assert Scope.TRANSITION not in scopes
        assert Scope.EDITOR not in scopes

    def test_a_reporter_can_transition_but_is_not_an_editor(self):
        scopes = ROLE_SCOPES[Role.REPORTER]
        assert Scope.TRANSITION in scopes
        assert Scope.EDITOR not in scopes

    def test_administration_is_not_editorial_authority(self):
        """An admin can grant themselves editor, and that grant is auditable.
        What they must not have is silent editorial power."""
        scopes = ROLE_SCOPES[Role.ADMIN]
        assert Scope.ADMIN in scopes
        assert Scope.EDITOR not in scopes
        assert Scope.ASSERT not in scopes
        assert Scope.TRANSITION not in scopes

    def test_reader_holds_read_alone(self):
        assert ROLE_SCOPES[Role.READER] == frozenset({Scope.READ})

    @given(roles=st.sets(st.sampled_from(list(Role)), max_size=5))
    def test_scopes_are_the_union_of_roles(self, roles: set[Role]):
        expected: set[Scope] = set()
        for role in roles:
            expected |= ROLE_SCOPES[role]
        assert scopes_for(frozenset(roles)) == expected

    @given(roles=st.sets(st.sampled_from(list(Role)), max_size=5))
    def test_adding_a_role_never_removes_a_scope(self, roles: set[Role]):
        base = scopes_for(frozenset(roles))
        for extra in Role:
            assert base <= scopes_for(frozenset(roles | {extra}))


class TestParseRoles:
    def test_unknown_roles_are_ignored_not_rejected(self):
        """An IdP carrying roles for several applications must not fail auth
        here. Ignoring is safe: an unknown role grants nothing."""
        assert parse_roles(["editor", "billing-admin", "nonsense"]) == {Role.EDITOR}

    def test_case_and_whitespace_are_normalised(self):
        assert parse_roles([" EDITOR ", "Reporter"]) == {Role.EDITOR, Role.REPORTER}

    @given(value=st.one_of(st.none(), st.text(), st.integers(), st.booleans()))
    def test_non_sequence_claims_yield_no_roles(self, value: object):
        assert parse_roles(value) == frozenset()

    def test_non_string_members_are_skipped(self):
        assert parse_roles(["editor", 7, None, {"a": 1}]) == {Role.EDITOR}


class TestPolicyGrading:
    def test_ordinary_transitions_need_only_transition_scope(self):
        assert required_scopes(
            Operation.TRANSITION_CLAIM, TruthStatus.SINGLE_SOURCE_REPORT
        ) == frozenset({Scope.TRANSITION})

    @given(target=st.sampled_from(sorted(EDITORIAL_STATUSES)))
    def test_editorial_statuses_additionally_require_editor(self, target: TruthStatus):
        assert required_scopes(Operation.TRANSITION_CLAIM, target) == {
            Scope.TRANSITION,
            Scope.EDITOR,
        }

    def test_retraction_and_reexamination_are_editorial(self):
        assert required_scopes(Operation.RETRACT_EVIDENCE) == {Scope.EDITOR}
        assert required_scopes(Operation.REEXAMINE_DEPENDENCY) == {Scope.EDITOR}

    def test_every_operation_has_a_requirement(self):
        for operation in Operation:
            assert required_scopes(operation)


class TestAuthorize:
    def test_an_ingestor_cannot_confirm_a_fact(self):
        with pytest.raises(AuthorizationError) as exc:
            authorize(
                principal(Role.INGESTOR),
                Operation.TRANSITION_CLAIM,
                TruthStatus.CONFIRMED_FACT,
            )
        assert Scope.TRANSITION in exc.value.missing
        assert Scope.EDITOR in exc.value.missing

    def test_a_reporter_cannot_confirm_a_fact(self):
        with pytest.raises(AuthorizationError) as exc:
            authorize(
                principal(Role.REPORTER),
                Operation.TRANSITION_CLAIM,
                TruthStatus.CONFIRMED_FACT,
            )
        assert exc.value.missing == frozenset({Scope.EDITOR})

    def test_a_reporter_can_make_an_ordinary_transition(self):
        authorize(
            principal(Role.REPORTER),
            Operation.TRANSITION_CLAIM,
            TruthStatus.INDEPENDENTLY_CORROBORATED,
        )

    def test_an_editor_can_confirm(self):
        authorize(principal(Role.EDITOR), Operation.TRANSITION_CLAIM, TruthStatus.CONFIRMED_FACT)

    def test_refusal_names_the_missing_scopes(self):
        with pytest.raises(AuthorizationError) as exc:
            authorize(principal(Role.READER), Operation.CREATE_EVIDENCE)
        assert exc.value.reasons == ("requires scope 'assert'",)

    def test_a_principal_with_no_roles_can_do_nothing(self):
        bare = principal()
        for operation in Operation:
            with pytest.raises(AuthorizationError):
                authorize(bare, operation)
