import Link from "next/link";

import { ObjectView, StateBadge } from "@/components/workspace/anatomy";
import { TemporalRail } from "@/components/workspace/TemporalRail";
import { api, attempt, currentCustomer } from "@/lib/client";
import { entitlementObject } from "@/lib/objects";
import {
  FACTORS,
  JURISDICTIONS,
  PLATFORM_CAPABILITIES,
  REASON_FACTOR,
  SCENARIOS,
  VIEWING_ACTIONS,
  humanCode,
  outcomeTone,
  outcomeWord,
  primaryReason,
  type ScenarioId,
} from "@/lib/rights";
import type { RightsDecision, SessionRow } from "@/lib/types";

export const dynamic = "force-dynamic";

/**
 * The rights inspector.
 *
 * One aligned matrix, one backend response per row, and nothing computed here.
 * Six separate calls rather than one is deliberate: the engine answers about a
 * *requested action*, so six answers is what six questions produce. Asking once
 * and spreading the permissions map across the rows would put an inference in
 * the interface — that the map for LIVE_VIEW describes RECORD too — and the
 * entire point of this surface is that those are independent.
 *
 * **Every selection lives in the URL.** Reload, back, forward, and a link sent
 * to a colleague all work because they are the same mechanism, not four
 * features. The controls are plain GET forms and the row selector is an anchor,
 * so the inspector needs no JavaScript and holds no state in component memory.
 *
 * Two vocabularies, never merged. Viewing actions are decided by the rights
 * engine; platform capabilities are what the tier buys. A provider can grant
 * content while the tier still blocks a tool, and collapsing them would leave a
 * member unable to tell whether upgrading would help.
 */

const FIXTURE = "fix_not_a_real_fixture";

interface Params {
  jurisdiction?: string;
  scenario?: string;
  device?: string;
  action?: string;
}

function pick<T extends { id: string }>(options: readonly T[], value: string | undefined): T {
  return options.find((option) => option.id === value) ?? options[0]!;
}

export default async function RightsInspector({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = await searchParams;
  const params: Params = {
    jurisdiction: typeof raw.jurisdiction === "string" ? raw.jurisdiction : undefined,
    scenario: typeof raw.scenario === "string" ? raw.scenario : undefined,
    device: typeof raw.device === "string" ? raw.device : undefined,
    action: typeof raw.action === "string" ? raw.action : undefined,
  };

  const customer = await currentCustomer();
  if (!customer) return null;

  const jurisdiction = pick(JURISDICTIONS, params.jurisdiction);
  const scenario = pick(SCENARIOS, params.scenario as ScenarioId | undefined);

  const [entitlements, sessions] = await Promise.all([
    attempt(() => api.entitlements()),
    attempt(() => api.sessions()),
  ]);
  const devices: SessionRow[] = sessions.ok ? sessions.value.filter((s) => !s.revoked_at) : [];
  const device = devices.find((d) => d.session_id === params.device) ?? devices[0];

  // One request per action. Each row is one backend answer.
  const rows = await Promise.all(
    VIEWING_ACTIONS.map(async (action) => ({
      action,
      result: await attempt(() =>
        api.decideRights({
          fixture_id: FIXTURE,
          competition_id: scenario.competition_id,
          jurisdiction: jurisdiction.id,
          requested_action: action.id,
          device_id: device?.session_id,
        }),
      ),
    })),
  );

  const selectedId = params.action ?? null;

  const held = entitlements.ok ? entitlements.value : [];
  const objects = held.map((entitlement, index) => entitlementObject(entitlement, index));

  /** Preserve every other selection when one changes. */
  const linkFor = (next: Partial<Params>) => {
    const query = new URLSearchParams();
    const merged = { ...params, ...next };
    if (merged.jurisdiction) query.set("jurisdiction", merged.jurisdiction);
    if (merged.scenario) query.set("scenario", merged.scenario);
    if (merged.device) query.set("device", merged.device);
    if (merged.action) query.set("action", merged.action);
    const search = query.toString();
    return `/portal/rights${search ? `?${search}` : ""}`;
  };

  return (
    <>
      <div className="ws-headline">
        <p className="kindline">Rights</p>
        <h1>What you may do, and exactly why</h1>
        <p className="qualifier">
          Every outcome below was decided by the rights service. Nothing on this page computes a
          permission — a second rights implementation in the browser would be revised on a
          different schedule from the first.
        </p>
      </div>

      {/* --- inputs. Plain GET, so the URL is the state. ------------------ */}
      <section className="obj" aria-label="Scenario">
        <div className="obj-band obj-ident">
          <div className="row-item">
            <span className="lead">
              <span className="name">Evaluate a scenario</span>
              <span className="sub"> · synthetic content, until the match domain lands</span>
            </span>
            <StateBadge tone="planned" label="Sandbox only" />
          </div>
        </div>
        <div className="obj-band">
          <form method="get" className="inline" style={{ gap: "var(--s-4)", alignItems: "end" }}>
            <span className="field" style={{ marginBottom: 0 }}>
              <label htmlFor="scenario">Content scenario</label>
              <select id="scenario" name="scenario" defaultValue={scenario.id}>
                {SCENARIOS.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </span>
            <span className="field" style={{ marginBottom: 0 }}>
              <label htmlFor="jurisdiction">Jurisdiction</label>
              <select id="jurisdiction" name="jurisdiction" defaultValue={jurisdiction.id}>
                {JURISDICTIONS.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </span>
            <span className="field" style={{ marginBottom: 0 }}>
              <label htmlFor="device">Device</label>
              <select id="device" name="device" defaultValue={device?.session_id ?? ""}>
                {devices.length === 0 ? (
                  <option value="">No active device</option>
                ) : (
                  devices.map((option) => (
                    <option key={option.session_id} value={option.session_id}>
                      {option.device_label || "Unlabelled device"}
                      {option.current_session ? " (this one)" : ""}
                    </option>
                  ))
                )}
              </select>
            </span>
            {/* Keep the open explanation when the scenario changes. */}
            {selectedId ? <input type="hidden" name="action" value={selectedId} /> : null}
            <button className="btn" type="submit">
              Evaluate
            </button>
          </form>
          <p className="empty">{scenario.note}</p>
        </div>
      </section>

      {/* --- the matrix. One row, one backend response. ------------------- */}
      <section className="obj" aria-label="Decision matrix">
        <div className="obj-band obj-ident">
          <div className="row-item">
            <span className="lead">
              <span className="name">Viewing actions</span>
              <span className="sub"> · decided by the rights service</span>
            </span>
            <span className="meta">{VIEWING_ACTIONS.length} independent decisions</span>
          </div>
        </div>

        <div className="obj-band">
          <div className="pm" role="table" aria-label="Viewing action decisions">
            <div className="pm-row" style={{ cursor: "default" }} aria-hidden="true">
              <span className="action">Action</span>
              <span className="action">Decision · Mode · Primary reason</span>
            </div>
            {rows.map(({ action, result }) => {
              const open = action.id === selectedId;
              if (!result.ok) {
                return (
                  <div className="pm-row" key={action.id} style={{ cursor: "default" }}>
                    <span className="action">{action.label}</span>
                    <span className="state refused">{result.error.userFacing}</span>
                  </div>
                );
              }
              const decision = result.value;
              const granted = decision.permissions[action.id.toLowerCase()] === true;
              const reason = primaryReason(decision);
              return (
                <div key={action.id}>
                  <Link
                    href={linkFor({ action: open ? undefined : action.id })}
                    className="pm-row"
                    aria-expanded={open}
                    scroll={false}
                  >
                    <span className="action">{action.label}</span>
                    <span className="inline" style={{ gap: "var(--s-3)", justifyContent: "end" }}>
                      <span className={`state ${outcomeTone(decision, granted)}`}>
                        {outcomeWord(decision, granted)}
                      </span>
                      <span className="meta">{granted ? decision.mode : "—"}</span>
                      <span className="meta">{reason ? humanCode(reason) : "—"}</span>
                    </span>
                  </Link>

                  {open ? <Explanation decision={decision} granted={granted} /> : null}
                </div>
              );
            })}
          </div>
          <p className="empty">
            Select an action to see which factor decided it. Each row is a separate question and a
            separate answer — one granted action never implies another.
          </p>
        </div>
      </section>

      {/* --- the other dimension, kept apart. ----------------------------- */}
      <section className="obj" aria-label="Platform capabilities">
        <div className="obj-band obj-ident">
          <div className="row-item">
            <span className="lead">
              <span className="name">Platform capabilities</span>
              <span className="sub"> · what your membership includes, not what you may watch</span>
            </span>
            <StateBadge tone="neutral" label={customer.membership_tier.replace(/_/g, " ")} />
          </div>
        </div>
        <div className="obj-band">
          <div className="rows">
            {PLATFORM_CAPABILITIES.map((capability) => {
              const included = customer.capabilities.includes(capability.id);
              return (
                <div className="row-item" key={capability.id}>
                  <span className="lead">{capability.label}</span>
                  <StateBadge
                    tone={included ? "verified" : "neutral"}
                    label={included ? "Included" : "Not in this tier"}
                  />
                </div>
              );
            })}
          </div>
          <p className="empty">
            These are decided by your membership, never by a broadcaster. A provider can grant
            content rights while a tier still withholds a tool, which is why the two are shown
            separately.
          </p>
        </div>
      </section>

      {objects.length === 0 ? (
        <section className="obj" aria-label="Entitlements held">
          <div className="obj-band obj-ident">
            <div className="row-item">
              <span className="lead">
                <span className="name">Entitlements held</span>
              </span>
              <StateBadge tone="neutral" label="None recorded" />
            </div>
          </div>
          <div className="obj-band">
            <p className="empty">
              No entitlement is recorded against this account. That is a statement about this
              record, not about what you may hold with a broadcaster directly.
            </p>
          </div>
        </section>
      ) : (
        objects.map((object) => <ObjectView key={object.id} object={object} />)
      )}

      <TemporalRail
        marks={objects.flatMap((object) => object.marks)}
        label="When these entitlements were verified and when they lapse"
      />
    </>
  );
}

/**
 * Why one action was decided the way it was.
 *
 * Every factor is listed, including the ones that raised no objection — an
 * absent factor reads as "not considered", and the member's question is which
 * of the six is in their way.
 */
function Explanation({ decision, granted }: { decision: RightsDecision; granted: boolean }) {
  const stated = new Set(decision.reason_codes.map((code) => REASON_FACTOR[code]).filter(Boolean));
  const unattributed = decision.reason_codes.filter((code) => !REASON_FACTOR[code]);

  return (
    <div className="pm-why">
      <dl style={{ margin: 0, display: "grid", gap: "6px" }}>
        {FACTORS.map(([id, label]) => {
          const codes = decision.reason_codes.filter((code) => REASON_FACTOR[code] === id);
          return (
            <div className="factor" key={id}>
              <dt>{label}</dt>
              <dd>
                {codes.length > 0
                  ? codes.map(humanCode).join("; ")
                  : stated.size === 0 && granted
                    ? "not blocking"
                    : "no stated objection"}
              </dd>
            </div>
          );
        })}
        {unattributed.length > 0 ? (
          <div className="factor">
            <dt>Other</dt>
            <dd>{unattributed.join("; ")}</dd>
          </div>
        ) : null}
        <div className="factor">
          <dt>Provider</dt>
          <dd>{decision.provider ?? "none applied"}</dd>
        </div>
        <div className="factor">
          <dt>Decision expiry</dt>
          <dd>{decision.expires_at ?? "no stated expiry"}</dd>
        </div>
        <div className="factor">
          <dt>Evaluated at</dt>
          <dd>{decision.evaluated_at}</dd>
        </div>
        <div className="factor">
          <dt>Recorded as</dt>
          <dd>{decision.decision_id}</dd>
        </div>
      </dl>
      {decision.notes.length > 0 ? (
        <p className="empty">{decision.notes.join(" ")}</p>
      ) : null}
      <p className="empty">
        Decided by the rights service · mode {decision.mode}. This decision is recorded, so it can
        be quoted back later.
      </p>
    </div>
  );
}
