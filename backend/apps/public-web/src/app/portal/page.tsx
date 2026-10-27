import Link from "next/link";

import {
  ClaimContext,
  EntityContext,
  IntelligenceContext as IntelligenceSearchContext,
  SourceContext,
} from "@/components/intelligence/contexts";
import { facadeCall } from "@/lib/facade";
import { isIntelligenceContext, type IntelligenceContext as ContextName } from "@/lib/intelligence";

import { ObjectView, StateBadge } from "@/components/workspace/anatomy";
import { PermissionMatrix } from "@/components/workspace/PermissionMatrix";
import { TemporalRail } from "@/components/workspace/TemporalRail";
import { EvidenceRail } from "@/components/workspace/shell";
import { api, attempt, currentCustomer } from "@/lib/client";
import { accountObject, decisionObject } from "@/lib/objects";

export const dynamic = "force-dynamic";

/**
 * My Football Intelligence Space.
 *
 * The operational home. Not a feed: there is no row of things to browse, no
 * recommendation, and nothing here that a member did not already have. Every
 * band is a view of this account's real state — what you are, what you may do,
 * what you have connected, and where the product's knowledge stops.
 *
 * Six rows of nineteen cards used to live here. They are gone. What replaced
 * them is one object rendered in the unified anatomy plus a permission map,
 * which says the same things in a shape a reader can compare across.
 *
 * **There is no football on this screen and that is deliberate.** The match
 * domain lands in M6.5. Until then a fixture, competition, scoreline or club
 * shown here would be invented, and this is the surface where a member has the
 * least ability to tell an invention from a fact.
 */

/**
 * The identifier used to exercise the rights engine.
 *
 * Deliberately not a competition. It is a probe against the live decision
 * service so a member can see how the engine answers for their account, and it
 * is named so that nobody could mistake it for a real competition. The
 * alternative — probing with a real competition identifier — would put a
 * plausible-looking football object on the screen for no gain.
 */
const PROBE_COMPETITION = "cmp_not_a_real_competition";
const PROBE_FIXTURE = "fix_not_a_real_fixture";

const PROBE_ACTIONS = ["live_view", "replay", "record", "export_clip", "multiview"] as const;

export default async function IntelligenceSpace({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const evidenceOpen = params.ev === "1";

  const customer = await currentCustomer();
  if (!customer) return null;

  // The URL owns which context is active. One route, several subjects — reload,
  // back, forward and a shared link all restore the same view because they are
  // the same mechanism rather than four features.
  const context = one(params.context);
  if (isIntelligenceContext(context)) {
    return renderIntelligenceContext(context, params);
  }

  const [providers, entitlements, probe] = await Promise.all([
    attempt(() => api.providers()),
    attempt(() => api.entitlements()),
    attempt(() =>
      api.decideRights({
        fixture_id: PROBE_FIXTURE,
        competition_id: PROBE_COMPETITION,
        jurisdiction: "GB",
        requested_action: "LIVE_VIEW",
      }),
    ),
  ]);

  const account = accountObject(customer);
  const providerList = providers.ok ? providers.value : [];
  const held = entitlements.ok ? entitlements.value : [];
  const linked = providerList.filter((p) => p.connection_state === "entitlement_verified");

  return (
    <>
      <div className="ws-headline">
        <p className="kindline">Account · {customer.customer_id}</p>
        <h1>My Football Intelligence Space</h1>
        <p className="qualifier">
          Everything here is read from your account on this request. Membership controls the tools
          NQ-FIN provides; content rights are held by broadcasters or licensed separately, and
          neither implies the other.
        </p>
      </div>

      {/* 1 — Current access state, in the unified anatomy. */}
      <ObjectView object={account} />

      {/* 2 — What you may do, as one map rather than six cards. */}
      <section className="obj" aria-label="Rights decisions">
        <div className="obj-band obj-ident">
          <div className="row-item">
            <span className="lead">
              <span className="name">What you may do</span>
              <span className="sub"> · decided by the rights service</span>
            </span>
            {probe.ok ? (
              <StateBadge
                tone={probe.value.decision === "ALLOW" ? "verified" : "caution"}
                label={probe.value.decision}
              />
            ) : (
              <StateBadge tone="refused" label="Unavailable" />
            )}
          </div>
        </div>
        <div className="obj-band">
          {probe.ok ? (
            <>
              <PermissionMatrix
                decision={probe.value}
                actions={PROBE_ACTIONS}
                label="Permissions for this account"
              />
              <p className="empty">
                Select a permission to see which factor decided it. This is a probe against the
                live rights service using a deliberately non-existent competition — it demonstrates
                how the engine answers for your account and depicts no actual match.
              </p>
            </>
          ) : (
            <p className="empty">{probe.error.userFacing}</p>
          )}
        </div>
      </section>

      {/* 3 — Connected sources. A count and a route, not a rail of cards. */}
      <section className="obj" aria-label="Connected sources">
        <div className="obj-band obj-ident">
          <div className="row-item">
            <span className="lead">
              <span className="name">Connected sources</span>
            </span>
            <StateBadge
              tone={linked.length > 0 ? "verified" : "neutral"}
              label={linked.length > 0 ? `${linked.length} verified` : "None linked"}
            />
          </div>
        </div>
        <div className="obj-band">
          <div className="rows">
            <div className="row-item">
              <span className="lead">Providers with a working integration</span>
              <span className="meta">{providerList.length}</span>
            </div>
            <div className="row-item">
              <span className="lead">Entitlements recorded for you</span>
              <span className="meta">{held.length}</span>
            </div>
          </div>
          <p className="empty">
            No provider entitlement recorded here is evidence that none exists elsewhere. NQ-FIN
            never asks for a provider password.
          </p>
          <div className="eph">
            <Link href="/portal/providers">Review sources</Link>
            <span className="div" aria-hidden="true" />
            <Link href="/portal/rights">Inspect rights</Link>
          </div>
        </div>
      </section>

      {/* 4 — Saved contexts and investigations. Genuinely empty, said plainly. */}
      <section className="obj" aria-label="Saved intelligence contexts">
        <div className="obj-band obj-ident">
          <div className="row-item">
            <span className="lead">
              <span className="name">Saved contexts and investigations</span>
            </span>
            <StateBadge tone="neutral" label="Nothing saved" />
          </div>
        </div>
        <div className="obj-band">
          <p className="empty">
            A context is saved when you pin an object you are working on. Nothing has been saved
            from this account. This list is empty because it is empty — not because the feature is
            unavailable.
          </p>
        </div>
      </section>

      {/* 5 — Capabilities, stated as implemented rather than as intended. */}
      <section className="obj" aria-label="System capabilities">
        <div className="obj-band obj-ident">
          <div className="row-item">
            <span className="lead">
              <span className="name">System capabilities</span>
              <span className="sub"> · shown as implemented, not as intended</span>
            </span>
          </div>
        </div>
        <div className="obj-band">
          <div className="rows">
            {CAPABILITIES.map((capability) => (
              <div className="row-item" key={capability.label}>
                <span className="lead">{capability.label}</span>
                <StateBadge tone={capability.tone} label={capability.state} />
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 6 — The match domain, isolated and labelled. */}
      <section className="obj" aria-label="Planned for M6.5">
        <div className="obj-band obj-ident">
          <div className="row-item">
            <span className="lead">
              <span className="name">The match domain</span>
              <span className="sub"> · no content exists behind these yet</span>
            </span>
            <StateBadge tone="planned" label="Planned · M6.5" />
          </div>
        </div>
        <div className="obj-band">
          <div className="rows">
            {M65.map((item) => (
              <div className="row-item" key={item.title}>
                <span className="lead">
                  {item.title}
                  <span className="empty"> — {item.body}</span>
                </span>
                <span className="meta">M6.5</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <TemporalRail marks={account.marks.length > 0 ? account.marks : []} />

      {evidenceOpen ? (
        <EvidenceRail
          items={probe.ok ? decisionObject(probe.value, "LIVE_VIEW", PROBE_COMPETITION).evidence : []}
          closeHref="/portal"
          coverageNote="Evidence here is the rights service's own stated reasons. It is not football evidence; there is none until M6.5."
        />
      ) : null}
    </>
  );
}

/** Implemented, in preview, or planned — stated as it is. */
const CAPABILITIES: readonly { label: string; state: string; tone: "verified" | "caution" | "planned" }[] = [
  { label: "Provider linking (sandbox)", state: "Available", tone: "verified" },
  { label: "Session and device management", state: "Available", tone: "verified" },
  { label: "Rights decisions", state: "Available", tone: "verified" },
  { label: "Intelligence explorer", state: "Internal preview", tone: "caution" },
  { label: "Report exports", state: "Planned · M8", tone: "planned" },
  { label: "Tactical video analysis", state: "Planned · M6.9", tone: "planned" },
  { label: "Live command centre", state: "Planned · M6.11", tone: "planned" },
  { label: "Real broadcaster integrations", state: "Each needs a signed agreement", tone: "planned" },
];

/** What the match domain will bring. Descriptions only — nothing behind them. */
const M65: readonly { title: string; body: string }[] = [
  { title: "Fixtures", body: "scheduled matches with venues and kick-off times" },
  { title: "Competitions", body: "leagues, cups and seasons" },
  { title: "Line-ups", body: "starting elevens, benches and late changes" },
  { title: "Live score state", body: "score and the official match clock" },
  { title: "Match events", body: "goals, cards, substitutions and VAR decisions" },
  { title: "Provider disagreement", body: "where two feeds time one event differently" },
];

/** A single query value, since a repeated parameter is not a selection. */
function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Render whichever intelligence context the URL names.
 *
 * Every call goes to `/v1/customer-intelligence/*` and never to the internal
 * family — the portal has no client method for the latter, so this is a
 * property of the code rather than a convention somebody maintains.
 */
async function renderIntelligenceContext(
  context: ContextName,
  params: Record<string, string | string[] | undefined>,
) {
  if (context === "intelligence") {
    const query = one(params.q) ?? "";
    const outcome = query
      ? await facadeCall(() => api.intelligenceSearch(query))
      : null;
    return <IntelligenceSearchContext query={query} outcome={outcome} />;
  }

  if (context === "entity") {
    const entityId = one(params.entity_id);
    if (!entityId) return <MissingIdentifier what="entity_id" />;
    const [relationships, claims] = await Promise.all([
      facadeCall(() => api.entityRelationships(entityId)),
      facadeCall(() => api.entityClaims(entityId)),
    ]);
    return <EntityContext entityId={entityId} relationships={relationships} claims={claims} />;
  }

  if (context === "claim") {
    const claimId = one(params.claim_id);
    if (!claimId) return <MissingIdentifier what="claim_id" />;
    // Fetched together so a tier refusal on one family does not hide the
    // families the member can see.
    const [provenance, corroboration, contradictions, revisions] = await Promise.all([
      facadeCall(() => api.claimProvenance(claimId)),
      facadeCall(() => api.claimCorroboration(claimId)),
      facadeCall(() => api.claimContradictions(claimId)),
      facadeCall(() => api.claimRevisions(claimId)),
    ]);
    return (
      <ClaimContext
        claimId={claimId}
        provenance={provenance}
        corroboration={corroboration}
        contradictions={contradictions}
        revisions={revisions}
      />
    );
  }

  const sourceId = one(params.source_id);
  if (!sourceId) return <MissingIdentifier what="source_id" />;
  const outcome = await facadeCall(() => api.sourceProfile(sourceId));
  return <SourceContext sourceId={sourceId} outcome={outcome} />;
}

function MissingIdentifier({ what }: { what: string }) {
  return (
    <>
      <div className="ws-headline">
        <p className="kindline">Intelligence</p>
        <h1>Nothing selected</h1>
      </div>
      <section className="obj">
        <div className="obj-band">
          <p className="empty">
            This context needs a <span className="mono">{what}</span> in the address. Open one from
            a search result rather than by hand.
          </p>
          <div className="eph">
            <Link href="/portal?context=intelligence">Search</Link>
          </div>
        </div>
      </section>
    </>
  );
}
