# Architectural decision records

Numbered, append-only in spirit: a decision that turns out wrong is superseded by
a new ADR or corrected in place with the error recorded, never edited away. The
project's standard for corrections applies to its own decision log.

## Superseded and corrected decisions

Kept here because architectural provenance is the thing this platform exists to
provide for football intelligence, and a decision log that quietly rewrites
itself has none.

| Decision | Where it was made | What replaced it | Why |
| --- | --- | --- | --- |
| An edge is an independent assertion anyone can write | rejected in ADR-0012 | edges are projections of adjudicated claims | an edge asserts, a claim is contestable; independent edges create a laundering path |
| `valid_to` is an `UPDATE` on the edge row | rejected in ADR-0012 | append a claim, recompute the projection | ADR-0011 left the schema no `UPDATE` path |
| A claim carries *zero or more* propositions | ADR-0019, first version | **at most one**, never two | one status per claim, so three propositions adjudicate together — documentary evidence of a transfer would confirm the shirt number nobody documented |
| A claim carries *exactly one* proposition | ADR-0019, intermediate draft | **at most one**; zero is normal | exactly-one needs a predicate vocabulary total over football journalism, which does not exist; the escape hatch is a catch-all predicate that is free text in disguise |
| Proposition endpoints are `EntityId`, resolved at assertion time | ADR-0019 and ADR-0020, earlier drafts | endpoints are `MentionId`, resolved at build time | storing the entity freezes the mention → entity link, so a re-adjudicated resolution leaves the edge pointing at the player we decided it was *not* about — and it forces an adapter to resolve identity during ingestion, which ADR-0010 forbids |
| Claims preserve the original ingestion identity | earlier instruction | the **mention** preserves it; the proposition points at the mention | a genuine relocation of a stated guarantee, safe only because mentions are immutable, resolutions append-only, merges reversible and projections disposable |
| The `subject_actor_ids` migration is cheap because nothing populates the field | ADR-0020, earlier draft | it holds real unvalidated production data and needs triage | the field is reachable from `POST /claims` with no value validation |
| Persisting resolutions is a small durability task | ADR-0020, earlier draft | it is the bulk of M5.1.1 | only `REVIEW` decisions are recorded at all, and `evidence_id` is dropped in every case |
| A third `ActorEntityLink` model bridges actor to entity | proposed, rejected in ADR-0020 | retire `Actor`; `EntityMention` + `Resolution` are the bridge | it would bridge a live concept to a dead one — `Actor` is never constructed anywhere |

| Live-match programme numbered M6.4–M6.10 | ADR-0022, as written | M6.5–M6.11 | M6.4 was assigned to the membership portal; a numbering collision, not a change of decision |
| A multiview grant stating no stream capacity permits **zero** streams | `8a49c7c`, while nothing read the value | **one** — ADR-0023, decision 2 | zero denies the single stream the same grant licenses through `live_view`, so setting the multiview flag *removed* a member's video: a permission taking a capability away, which fails safe without being right |
| Concurrency is one `active_device_count` on the request | the rights engine as first written | a required per-grant `usage` mapping — ADR-0023, decision 3 | it defaulted to `0`, no production route ever supplied it, and `0 >= n` disabled every device and seat limit on every request the API served |

## Provenance note

ADR-0019 and the M5.1.1 milestone were authored on a branch that was never
pushed and could not be recovered from this repository — `origin/main` was
behind, the referenced bundle no longer existed, and the reflog showed every
commit here arrived by `git am` or was written locally. They were supplied as
files rather than patches and committed with their history reconstructed in this
table rather than as commits. That is a gap in provenance, recorded rather than
hidden.
