import { StateBadge } from "@/components/workspace/anatomy";
import { RequestAccessControl } from "@/components/workspace/MembershipControls";
import { api, attempt, currentCustomer } from "@/lib/client";
import {
  CAPABILITY_DEFINITIONS,
  entitlementOf,
  entitlementTone,
  implementationLabel,
  implementationTone,
} from "@/lib/capabilities";
import type { AccessRequest, CommercialState, Subscription } from "@/lib/types";

export const dynamic = "force-dynamic";

/**
 * Membership: what you hold, what is on offer, and what you have asked for.
 *
 * Everything is read from the backend. Capabilities come from the subscription's
 * own list rather than from the tier's name, so a change to what a tier includes
 * appears here without this file being edited — and cannot be contradicted by it.
 *
 * **There is no checkout, and nothing pretends otherwise.** Billing does not
 * exist. A member requests access and a human decides; submitting records a
 * request and moves no tier, which the API enforces by having no route that
 * writes a subscription at all.
 */

const COMMERCIAL_WORD: Record<CommercialState, string> = {
  CURRENT: "Your plan",
  AVAILABLE: "Available",
  REQUEST_SUBMITTED: "Request submitted",
  SALES_REVIEW_REQUIRED: "Contact sales",
  NOT_YET_PRICED: "Not yet priced",
  UNAVAILABLE: "Unavailable",
};

const COMMERCIAL_TONE: Record<CommercialState, "verified" | "caution" | "neutral" | "planned"> = {
  CURRENT: "verified",
  AVAILABLE: "neutral",
  REQUEST_SUBMITTED: "caution",
  SALES_REVIEW_REQUIRED: "planned",
  NOT_YET_PRICED: "planned",
  UNAVAILABLE: "neutral",
};

const STATUS_TONE: Record<string, "verified" | "caution" | "refused" | "neutral"> = {
  SUBMITTED: "caution",
  UNDER_REVIEW: "caution",
  APPROVED: "verified",
  DECLINED: "refused",
  WITHDRAWN: "neutral",
};

export default async function MembershipContext() {
  const customer = await currentCustomer();
  if (!customer) return null;

  const [membership, plans, requests] = await Promise.all([
    attempt(() => api.currentMembership()),
    attempt(() => api.plans()),
    attempt(() => api.accessRequests()),
  ]);

  const current: Subscription | null = membership.ok ? membership.value.current : null;
  const history: Subscription[] = membership.ok ? membership.value.history : [];
  const catalogue = plans.ok ? plans.value : [];
  const asked: AccessRequest[] = requests.ok ? requests.value : [];
  const granted = current?.capabilities ?? [];

  return (
    <>
      <div className="ws-headline">
        <p className="kindline">Membership</p>
        <h1>{current ? current.tier.replace(/_/g, " ") : "Your membership"}</h1>
        <p className="qualifier">
          Membership buys tools. It never buys content — the right to show a match is held by a
          broadcaster or licensed separately, and neither implies the other.
        </p>
      </div>

      {/* 1 — what you hold now */}
      <section className="obj" aria-label="Current membership">
        <div className="obj-band obj-ident">
          <div className="row-item">
            <span className="lead">
              <span className="name">
                {current ? current.tier.replace(/_/g, " ") : "Unavailable"}
              </span>
              <span className="sub"> · your current plan</span>
            </span>
            <StateBadge tone={current ? "verified" : "refused"} label={current ? "In force" : "Unknown"} />
          </div>
        </div>
        <div className="obj-band">
          {membership.ok ? (
            <div className="rows">
              <div className="row-item">
                <span className="lead">Effective from</span>
                <span className="meta">{current?.started_at ?? "since this account was created"}</span>
              </div>
              <div className="row-item">
                <span className="lead">Ends</span>
                <span className="meta">{current?.expires_at ?? "no stated end"}</span>
              </div>
              <div className="row-item">
                <span className="lead">Assigned by</span>
                <span className="meta">{current?.assigned_by ?? "default on sign-up"}</span>
              </div>
              <div className="row-item">
                <span className="lead">Billing</span>
                <span className="meta">not implemented — nothing is charged</span>
              </div>
            </div>
          ) : (
            <p className="empty">{membership.error.userFacing}</p>
          )}
        </div>
      </section>

      {/* 2 — capabilities: two questions, kept apart */}
      <section className="obj" aria-label="Platform capabilities">
        <div className="obj-band obj-ident">
          <div className="row-item">
            <span className="lead">
              <span className="name">Platform capabilities</span>
              <span className="sub"> · what your tier includes, and what exists yet</span>
            </span>
          </div>
        </div>
        <div className="obj-band">
          <div className="rows">
            {CAPABILITY_DEFINITIONS.map((capability) => {
              const entitlement = entitlementOf(capability.id, granted);
              return (
                <div className="row-item" key={capability.id}>
                  <span className="lead">{capability.label}</span>
                  <span className="inline" style={{ gap: "var(--s-3)" }}>
                    <StateBadge tone={entitlementTone(entitlement)} label={entitlement} />
                    <StateBadge
                      tone={implementationTone(capability.implementation)}
                      label={implementationLabel(capability.implementation)}
                    />
                  </span>
                </div>
              );
            })}
          </div>
          <p className="empty">
            Two separate facts. The first is whether your tier includes it; the second is whether
            NQ-FIN has built it. A capability your tier includes but the product has not built is
            not something you can use, and saying only one of those would misstate what you have.
          </p>
        </div>
      </section>

      {/* 3 — the catalogue */}
      <section className="obj" aria-label="Plans">
        <div className="obj-band obj-ident">
          <div className="row-item">
            <span className="lead">
              <span className="name">Plans</span>
              <span className="sub"> · nothing here has been priced</span>
            </span>
            <StateBadge tone="planned" label="No billing" />
          </div>
        </div>
        {catalogue.length === 0 ? (
          <div className="obj-band">
            <p className="empty">
              {plans.ok ? "No plan is configured." : plans.error.userFacing}
            </p>
          </div>
        ) : (
          catalogue.map((plan) => (
            <div className="obj-band" key={plan.plan_id}>
              <div className="row-item">
                <span className="lead">
                  <span className="name">{plan.name}</span>
                  <span className="sub"> · {plan.summary}</span>
                </span>
                <span className="inline" style={{ gap: "var(--s-3)" }}>
                  <span className="meta">{plan.price_display}</span>
                  <StateBadge
                    tone={COMMERCIAL_TONE[plan.commercial_state]}
                    label={COMMERCIAL_WORD[plan.commercial_state]}
                  />
                </span>
              </div>
              <p className="empty">
                Includes: {plan.capabilities.map((c) => c.replace(/_/g, " ").toLowerCase()).join(", ")}
              </p>
              {plan.commercial_state === "CURRENT" ? null : (
                <RequestAccessControl
                  planId={plan.plan_id.toUpperCase()}
                  planName={plan.name}
                  requestMode={plan.request_mode}
                  csrf={customer.csrf_token}
                />
              )}
            </div>
          ))
        )}
      </section>

      {/* 4 — what you have asked for */}
      <section className="obj" aria-label="Access requests">
        <div className="obj-band obj-ident">
          <div className="row-item">
            <span className="lead">
              <span className="name">Your requests</span>
              <span className="sub"> · a request records an ask; it moves no tier</span>
            </span>
            <StateBadge tone="neutral" label={`${asked.length} recorded`} />
          </div>
        </div>
        <div className="obj-band">
          {asked.length === 0 ? (
            <p className="empty">You have not asked for a different plan.</p>
          ) : (
            <div className="rows">
              {asked.map((request) => (
                <div className="row-item" key={request.request_id}>
                  <span className="lead">
                    {request.requested_tier.replace(/_/g, " ")}
                    <span className="empty"> — {request.request_type.replace(/_/g, " ").toLowerCase()}</span>
                    <span className="empty"> · {request.submitted_at}</span>
                  </span>
                  <span className="inline" style={{ gap: "var(--s-3)" }}>
                    <span className="meta">{request.request_id}</span>
                    <StateBadge
                      tone={STATUS_TONE[request.status] ?? "neutral"}
                      label={request.status.replace(/_/g, " ")}
                    />
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 5 — the whole chain, not just the previous link */}
      <section className="obj" aria-label="Subscription history">
        <div className="obj-band obj-ident">
          <div className="row-item">
            <span className="lead">
              <span className="name">Membership history</span>
              <span className="sub"> · append-only; a downgrade erases nothing</span>
            </span>
            <StateBadge tone="neutral" label={`${history.length} recorded`} />
          </div>
        </div>
        <div className="obj-band">
          {history.length === 0 ? (
            <p className="empty">
              No membership has been assigned to this account. Free is the default, and defaults
              are not recorded as assignments.
            </p>
          ) : (
            <div className="rows">
              {history.map((entry, index) => (
                <div className="row-item" key={`${entry.tier}-${entry.started_at}-${index}`}>
                  <span className="lead">
                    <span className="meta">{index}</span> {entry.tier.replace(/_/g, " ")}
                    <span className="empty"> · from {entry.started_at ?? "unknown"}</span>
                    {entry.assigned_by ? (
                      <span className="empty"> · by {entry.assigned_by}</span>
                    ) : null}
                  </span>
                  <StateBadge
                    tone={index === history.length - 1 ? "verified" : "neutral"}
                    label={index === history.length - 1 ? "Current" : "Superseded"}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 6 — what this means for what you may watch */}
      <section className="obj" aria-label="Rights implications">
        <div className="obj-band obj-ident">
          <div className="row-item">
            <span className="lead">
              <span className="name">What this means for viewing</span>
            </span>
          </div>
        </div>
        <div className="obj-band">
          <p className="empty">
            A tier decides which viewing actions you may even ask about. It never grants the
            content itself — that is held by a broadcaster or licensed separately. To see how the
            two combine for your account, open the rights inspector.
          </p>
          <div className="eph">
            <a href="/portal/rights">Inspect rights</a>
          </div>
        </div>
      </section>
    </>
  );
}
