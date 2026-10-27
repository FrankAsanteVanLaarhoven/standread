#!/usr/bin/env bash
# Authoritative authorship enforcement over Git history.
#
# Local hooks can be bypassed: `--no-verify`, a fresh clone that never ran
# `git config core.hooksPath`, or a push from another machine. This runs in CI
# over every ref and is therefore the enforcement boundary that actually holds.
#
# It fails on either violation:
#
#   1. any commit whose author OR committer is not the approved identity;
#   2. any commit message carrying a prohibited attribution trailer.
#
# **Both fields, every ref.** This repository's actual incident was five
# commits with correct authorship and a mismatched committer, plus three
# authored and committed by another identity — two of those reachable only from
# a stale branch. `git log --format='%an <%ae>'` on the checked-out branch, the
# command the contract used to recommend, would have shown none of the first
# five and neither of the last two. GitHub attributes a contributor from any
# commit reachable through any ref, so the audit has to match.
set -euo pipefail

EXPECTED_NAME="${EXPECTED_NAME:-Frank Asante Van Laarhoven}"
EXPECTED_EMAIL="${EXPECTED_EMAIL:-frankleroyvan@gmail.com}"
EXPECTED="${EXPECTED_NAME} <${EXPECTED_EMAIL}>"

# Attribution grammar, not vocabulary. A commit message may name a provider —
# "add the Opta adapter" is an ordinary subject line. What it may not do is
# credit one.
TRAILER_PATTERN='co-authored-by:[[:space:]]*[^[:space:]]|generated-by:[[:space:]]*[^[:space:]]|assisted-by:[[:space:]]*[^[:space:]]|\b(generated|authored|written) (by|with) (an? )?(ai|llm)\b'

# AUTHORSHIP_SINCE lets a repository that inherits history it cannot rewrite
# enforce from a cutoff forward. Unset means every ref we author, which is the
# intended configuration here: NQ-FIN's history was rewritten and is clean.
SINCE="${AUTHORSHIP_SINCE:-}"

# Which refs count as ours.
#
# NOT `--all`. On a `pull_request` event `actions/checkout` fetches
# `refs/pull/N/merge` — a merge preview GitHub synthesises, authored by the web
# identity and committed by `GitHub <noreply@github.com>`. It is not in our
# history, cannot be pushed to, contributes no contributor on the forge, and
# disappears when the pull request closes. Auditing it means auditing GitHub's
# tooling, and it made every pull request permanently red for a commit nobody
# can fix.
#
# Selected positively — branches, remote branches, tags — rather than by
# excluding a pattern. An exclusion list is where the real violation eventually
# hides: `--all` minus today's known synthetic namespace still admits tomorrow's.
# Anything under `refs/pull/`, `refs/stash`, `refs/notes` or a future
# forge-generated namespace is simply never selected, and adding a namespace
# here is a visible edit.
select_refs() {
  git for-each-ref --format='%(refname)' refs/heads refs/remotes/origin refs/tags
}

if [ -n "$SINCE" ]; then
  RANGE_ARGS=("$SINCE..HEAD")
  RANGE_LABEL="$SINCE..HEAD"
else
  # `while read` rather than `mapfile`: the latter is a bash 4 builtin and
  # macOS ships bash 3.2, so the pre-push hook would fail on the machine most
  # commits are written on while passing in CI.
  RANGE_ARGS=()
  while IFS= read -r ref; do
    [ -n "$ref" ] && RANGE_ARGS+=("$ref")
  done < <(select_refs)
  RANGE_LABEL="${#RANGE_ARGS[@]} authored refs"

  # Anti-vacuity. A filter bug, a bare checkout or a rename of the remote would
  # leave this empty, and `git log` with no revisions audits nothing and exits
  # zero — a clean report over an empty set, which is the shape of every silent
  # failure in this repository so far.
  if [ "${#RANGE_ARGS[@]}" -eq 0 ]; then
    echo "No authored refs found (refs/heads, refs/remotes/origin, refs/tags)." >&2
    echo "Refusing to report a pass over an empty ref set." >&2
    exit 1
  fi

  # A shallow clone has refs and almost no history. `git clone --depth 1` here
  # audits one commit and reports "history check passed", which is a stronger
  # claim than a truncated fetch can support and is indistinguishable from a
  # real pass. The default `actions/checkout` is shallow, so this is the
  # configuration a new workflow gets by accident.
  #
  # Refused rather than warned: a warning in a green job is read by nobody.
  if [ "$(git rev-parse --is-shallow-repository 2>/dev/null)" = "true" ]; then
    echo "This is a shallow clone, so most commits are not present." >&2
    echo "Refusing to report a full-history pass over a truncated history." >&2
    echo "Fetch the whole history first (actions/checkout: fetch-depth: 0)." >&2
    exit 1
  fi
fi

status=0

# ---- 1. author and committer identity --------------------------------------

identity_offenders="$(
  git log "${RANGE_ARGS[@]}" --format='%H%x1f%an <%ae>%x1f%cn <%ce>' |
  while IFS=$'\x1f' read -r sha author committer; do
    if [ "$author" != "$EXPECTED" ] || [ "$committer" != "$EXPECTED" ]; then
      printf '%s\n  author:    %s\n  committer: %s\n' "$sha" "$author" "$committer"
    fi
  done
)"

if [ -n "$identity_offenders" ]; then
  echo "Commits with an unapproved author or committer identity ($RANGE_LABEL)." >&2
  echo "Expected: $EXPECTED" >&2
  echo "$identity_offenders" >&2
  status=1
fi

# ---- 2. attribution trailers -----------------------------------------------
#
# Deliberately NOT `git log ... | grep -q`. Under `set -o pipefail`, grep -q
# exits on the first match, git log takes SIGPIPE, and the pipeline reports
# 141 — so the `if` evaluates false and a violation passes silently. The bug
# only bites when the offending commit is near the *tip*, because a match late
# in the stream lets git log finish first. That is the worst possible failure
# mode for this check: it would pass on exactly the commit just pushed.
#
# Capturing the output makes grep consume the whole stream, so there is no
# SIGPIPE and no race. Carried across from a repository where this was found
# the hard way, rather than rediscovered here.

trailer_hits="$(
  git log "${RANGE_ARGS[@]}" --format='%H%n%B%n---END---' |
    grep -Ein "$TRAILER_PATTERN" || true
)"

if [ -n "$trailer_hits" ]; then
  echo "Prohibited attribution trailer found in Git history ($RANGE_LABEL)." >&2
  echo "$trailer_hits" >&2
  status=1
fi

if [ "$status" -ne 0 ]; then
  exit "$status"
fi

commits="$(git log "${RANGE_ARGS[@]}" --format='%H' | wc -l | tr -d ' ')"
echo "Sole-authorship history check passed ($RANGE_LABEL, $commits commits)."
echo "  every author and committer: $EXPECTED"
echo "  prohibited attribution trailers: none"
