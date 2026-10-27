"""Customer accounts, membership and content entitlement.

A separate identity domain from :mod:`nqfin.auth`, and the separation is the
first decision of M6.4. The existing principals are service credentials and
editorial staff: they carry scopes, they can confirm facts, and one of them is a
bootstrap administrator. A subscriber is none of those things, and modelling a
subscriber as a principal would put every public sign-up one policy edit away
from editorial authority.
"""
