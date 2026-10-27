import { StateBadge } from "@/components/workspace/anatomy";
import { ReleaseStreamControl, ReserveFixtureControl } from "@/components/workspace/StreamControls";
import { api, attempt, currentCustomer } from "@/lib/client";
import { JURISDICTIONS, SCENARIOS } from "@/lib/rights";
import type { Reservation, SessionRow, WallFixture } from "@/lib/types";
import {
  capacityLine,
  capacityOf,
  competitionLine,
  kickoffLine,
  leaseLine,
  refusalLine,
  remainingLine,
  stateLine,
  tileTitle,
} from "@/lib/wall";

/** One formatter for the whole render, so two kickoffs cannot be formatted
 *  against two different locales or zones within one page. */
const KICKOFF = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

export const dynamic = "force-dynamic";

/**
 * The live wall's capacity surface.
 *
 * **What this page is, exactly.** It shows how much licensed concurrent-stream
 * capacity a member holds, which of it is in use, and lets them give a slot
 * back. All three come from the rights service, which counts stored leases.
 *
 * **The contexts come from the match domain, and only from it.** M6.5 wired
 * `GET /v1/wall/fixtures`, so a tile names a fixture persisted through the
 * canonical appenders. Where the backend withheld a value — an unnamed side, an
 * unfiled kickoff, a status no source asserted — the tile renders the absence
 * and says which kind it is. It never fills the gap: a fabricated fixture looks
 * exactly like a real one, and this is the screen where a reader would have no
 * way to tell.
 *
 * **A fixture appearing here says nothing about streaming it.** Discovery and
 * capacity are separate questions asked of separate services, and the tile's
 * competition identifier is the match domain's, not a rights holder's licence
 * term. Where no mapping between them exists the rights service refuses with
 * `COMPETITION_NOT_COVERED` and the tile degrades to metadata — the fail-closed
 * answer, whose alternative would be this page inventing a licence key.
 *
 * **Nothing here counts anything.** `stream_capacity`, `streams_in_use` and
 * `streams_available` are read from the decision, never derived. A tally kept
 * in the interface goes wrong the moment a second tab opens, a client crashes
 * or a lease lapses — and it goes wrong in the direction that offers a member a
 * slot they do not have.
 */

/** The instant every lease on this render is measured against.
 *
 *  One clock for the whole page, taken once. Reading `new Date()` per row would
 *  let two leases be compared against two different moments, so a list could
 *  show a slot as live above another it had already called lapsed. */
function renderedAt(): Date {
  return new Date();
}

export default async function LiveWall() {
  const customer = await currentCustomer();
  if (!customer) return null;

  const [sessions, held, fixtures] = await Promise.all([
    attempt(() => api.sessions()),
    attempt(() => api.reservations()),
    attempt(() => api.wallFixtures()),
  ]);
  const devices: SessionRow[] = sessions.ok ? sessions.value.filter((s) => !s.revoked_at) : [];
  const device = devices.find((d) => d.current_session) ?? devices[0];

  // One decision, asked the way a tile would ask it. The scenario and territory
  // are the sandbox vocabulary the rights inspector already uses — explicitly
  // not-real identifiers, so asking about capacity depicts no fixture.
  const probe = SCENARIOS[0];
  const decision = await attempt(() =>
    api.decideRights({
      fixture_id: "fix_not_a_real_fixture",
      competition_id: probe.competition_id,
      jurisdiction: JURISDICTIONS[0].id,
      requested_action: "LIVE_VIEW",
      device_id: device?.session_id,
    }),
  );

  const capacity = decision.ok ? capacityOf(decision.value) : null;
  const refusal = decision.ok ? refusalLine(decision.value.reason_codes) : null;
  const reservations: Reservation[] = held.ok ? held.value : [];
  const contexts: WallFixture[] = fixtures.ok ? fixtures.value.rows : [];
  const gaps: string[] = fixtures.ok ? fixtures.value.known_gaps : [];
  const now = renderedAt();

  return (
    <>
      <div className="ws-headline">
        <p className="kindline">Live wall</p>
        <h1>Licensed capacity, and what is holding it</h1>
        <p className="qualifier">
          Every number below was counted by the rights service from stored playback leases. This
          page counts nothing — a tally kept in the browser is wrong as soon as a second tab opens,
          and wrong in the direction that offers you a slot you do not have.
        </p>
      </div>

      {/* --- capacity. Read from the decision, never derived. ------------- */}
      <section className="obj" aria-label="Licensed capacity">
        <div className="obj-band obj-ident">
          <div className="row-item">
            <span className="lead">
              <span className="name">Concurrent streams</span>
              <span className="sub"> · counted from stored leases</span>
            </span>
            {capacity?.full ? (
              <StateBadge tone="caution" label="At capacity" />
            ) : capacity?.granted ? (
              <StateBadge tone="verified" label="Capacity available" />
            ) : (
              <StateBadge tone="planned" label="No video licence" />
            )}
          </div>
        </div>

        <div className="obj-band">
          {capacity && capacity.granted ? (
            <div className="rows">
              <div className="row-item">
                <span className="lead">Active</span>
                <span className="meta">{capacityLine(capacity)}</span>
              </div>
              <div className="row-item">
                <span className="lead">Remaining</span>
                <span className="meta">{remainingLine(capacity)}</span>
              </div>
            </div>
          ) : (
            <p className="empty">
              No video entitlement resolved for this territory and competition, so there is no
              stream capacity to report. That is the product working wherever the video right sits
              with somebody who has not granted it — not a fault, and not an empty meter.
            </p>
          )}
          {refusal ? <p className="empty">{refusal}</p> : null}
        </div>
      </section>

      {/* --- what is holding it. Real rows, releasable. ------------------- */}
      <section className="obj" aria-label="Active streams">
        <div className="obj-band obj-ident">
          <div className="row-item">
            <span className="lead">
              <span className="name">Streams you are holding</span>
              <span className="sub"> · read back from the server, not remembered here</span>
            </span>
            <span className="meta">
              {reservations.length === 1 ? "1 slot" : `${reservations.length} slots`}
            </span>
          </div>
        </div>

        <div className="obj-band">
          {reservations.length === 0 ? (
            <p className="empty">
              No playback slots are held. A slot is a lease rather than a flag, so one stops
              consuming capacity when its lease lapses even if a client never released it — nothing
              has to notice a browser that was force-quit.
            </p>
          ) : (
            <div className="rows">
              {reservations.map((reservation) => (
                <div className="row-item" key={reservation.slot_id}>
                  <span className="lead">
                    <span className="name">{reservation.content_id}</span>
                    <span className="sub"> · {leaseLine(reservation, now)}</span>
                  </span>
                  <ReleaseStreamControl
                    slotId={reservation.slot_id}
                    csrf={customer.csrf_token}
                    label="Release"
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* --- the contexts, from the match domain. ------------------------ */}
      <section className="obj" aria-label="Match contexts">
        <div className="obj-band obj-ident">
          <div className="row-item">
            <span className="lead">
              <span className="name">Match contexts</span>
              <span className="sub"> · as sources filed them</span>
            </span>
            <span className="meta">
              {contexts.length === 1 ? "1 fixture" : `${contexts.length} fixtures`}
            </span>
          </div>
        </div>

        {contexts.length === 0 ? (
          <div className="obj-band">
            <p className="empty">
              No fixtures are on record. The wall shows what the match domain holds and invents
              nothing to fill itself — a fabricated fixture looks exactly like a real one, and this
              is the screen where you would have no way to tell.
            </p>
          </div>
        ) : (
          <div className="obj-band">
            <div className="rows">
              {contexts.map((context) => (
                <div className="row-item" key={context.fixture_id}>
                  <span className="lead">
                    <span className="name">{tileTitle(context)}</span>
                    <span className="sub">
                      {" · "}
                      {competitionLine(context)} · {kickoffLine(context, KICKOFF)} ·{" "}
                      {stateLine(context)}
                    </span>
                  </span>
                  <ReserveFixtureControl
                    fixtureId={context.fixture_id}
                    /* The match-domain competition, passed unchanged. It is not
                       a licence key, and inventing one here to make a stream
                       open would be this layer asserting a right nobody
                       granted. Where no mapping exists the rights service
                       refuses with COMPETITION_NOT_COVERED, which is correct. */
                    competitionId={context.competition_id ?? ""}
                    jurisdiction="GB"
                    csrf={customer.csrf_token}
                    deviceId={device?.session_id}
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        {gaps.length > 0 ? (
          <div className="obj-band">
            <p className="empty">This answer does not cover: {gaps.join("; ")}.</p>
          </div>
        ) : null}
      </section>
    </>
  );
}
