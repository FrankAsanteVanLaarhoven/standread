# Governance

## Ownership

This repository and all project outputs are owned and authored by Frank Asante
Van Laarhoven.

Development tools — including AI systems — are instruments. They are not
authors, co-authors, contributors, maintainers, copyright holders or owners of
any part of this project.

## Canonical identity

One spelling, everywhere:

```
Frank Asante Van Laarhoven <frankleroyvan@gmail.com>
```

Both fields, on both the author and the committer of every commit. The longer
form is canonical here because the entire published history already carries it;
a shorter variant would fragment the identity controls and the forge's
contributor attribution for no gain, and shortening it retroactively would mean
rewriting history to change a name that is already correct.

Enforced in seven places, because each catches what the others cannot:

| Where | Catches |
| --- | --- |
| `git config user.name` / `user.email` | the value a commit will carry |
| `.githooks/pre-commit` | staged branding, and the identity, before the object exists |
| `.githooks/commit-msg` | trailers a template, editor or amend introduced |
| `.githooks/pre-push` | the whole history, while it is still private |
| `.github/workflows/sole-authorship.yml` | everything, on the server, unskippable |
| `tests/regression/test_authorship_enforcement.py` | that the guards can still fail |
| this document | what the rule is, for a reader rather than a script |

## Why the audit reads both fields, over every ref

The documented check used to be:

```bash
git log --format='%an <%ae>' | sort -u
```

That reads authorship only, on the checked-out branch. This repository's actual
incident was eight commits by a second identity: five with **correct
authorship** and a mismatched committer, three authored and committed by the
other identity, two of those reachable only from a stale branch. The command
above printed one clean line throughout.

The audit is therefore:

```bash
git log --all --format='%an <%ae>%n%cn <%ce>' | sort -u   # must print one line
```

Both fields. Every ref — a forge attributes a contributor from any commit
reachable through any branch, not from the one you happen to have checked out.

The root cause was a global `user.email` that repo-local config happened to
override on most machines. Check `git config --global --get user.email` on every
machine used for this repository, not just the local value.

## What is prohibited

Attribution, in commit metadata, commit messages, source, documentation,
package metadata, CLI output, UI labels, badges, generated reports, fixtures,
branch names or release notes:

* co-authorship or generation trailers naming a tool or assistant;
* claims that something was generated, authored or written by a system;
* assistant or tool branding presented as provenance.

## What is permitted

**Provider and model names, wherever they are technically necessary.** In this
repository that is not an edge case — it is most of the ingestion layer:
`LICENSED_FEED_RECORD`, an `opta:` external reference, a provider adapter, a
provider namespace in an idempotency key, a row in the data-source matrix, an
environment variable, a licence attribution.

The guards match **attribution grammar** — a trailer key, or a claim of
generation — never a bare product name. This distinction is deliberate and is
what keeps the controls switched on: a guard that flagged `sportradar` in an
adapter would be disabled within a week, and a disabled guard enforces nothing.

`tests/regression/test_authorship_enforcement.py` asserts both directions: the
prohibited shapes are caught, and five real strings from this repository are
not.

## Enabling the hooks

Hooks are not installed by cloning. Once per clone:

```bash
git config core.hooksPath .githooks
```

The CI workflow is the authoritative boundary precisely because that command
can be forgotten, and because `--no-verify` exists. The hooks make a violation
cheap to catch; CI makes it impossible to merge.

## History

Never amend, rewrite or force-push published history without explicit approval
from Frank Asante Van Laarhoven. Before any rewritten-history push, read the
mirror-fetch warning in `docs/engineering-contract.md` under *Review protocol*:
a mirror clone's refspec silently overwrote rewritten local refs during a fetch,
and pushing at that moment would have republished the unrewritten history and
reported success.
