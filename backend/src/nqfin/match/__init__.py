"""The match, fixture and live-event domain.

Domain only. No persistence, no provider ingestion, no reconciliation, no score
derivation — those are M6.5-B onwards, and keeping them out is what stops a
storage constraint deciding a domain semantic.

:mod:`nqfin.match.lineage` computes which revision is in force and what one
provider's fixture did. It lives here rather than beside the tables for the same
reason: head derivation is a domain rule, and a rule that lives in a store is a
rule the next store gets to reinterpret.

The rule the whole package is shaped by: **a provider event is a time-stamped
assertion with provenance, not a fact.** Two feeds timing one goal differently
is not an error to resolve at ingestion; it is two assertions, and the
disagreement is the signal that catches a mis-stamped feed (ADR-0022).

So nothing here decides between sources. There is no `canonical` flag, no
`provider_priority`, no score field and no truth status. Those absences are the
design: a field that exists gets filled in, and the increment that fills it in
is the increment that quietly acquires the authority to discard a source.
"""
