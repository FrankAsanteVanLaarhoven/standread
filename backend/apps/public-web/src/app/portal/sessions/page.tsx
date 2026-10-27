import { ObjectView } from "@/components/workspace/anatomy";
import { RevokeSessionControl } from "@/components/workspace/SessionControls";
import { TemporalRail } from "@/components/workspace/TemporalRail";
import { api, attempt, currentCustomer } from "@/lib/client";
import { sessionObject } from "@/lib/objects";

export const dynamic = "force-dynamic";

/**
 * Devices: every session this account has open.
 *
 * Devices and sessions were two routes and are one context, because they are one
 * thing seen twice — a device is where a session is, and a member reviewing
 * "what is signed in as me" is asking a single question.
 *
 * Sessions carry real timestamps, so this is the first context whose temporal
 * rail is populated from the record rather than left empty.
 */

export default async function DevicesContext() {
  const customer = await currentCustomer();
  if (!customer) return null;

  const sessions = await attempt(() => api.sessions());
  const rows = sessions.ok ? sessions.value : [];
  const objects = rows.map(sessionObject);

  return (
    <>
      <div className="ws-headline">
        <p className="kindline">Devices</p>
        <h1>Where this account is signed in</h1>
        <p className="qualifier">
          Concurrency limits are set by whoever licensed the content, not by NQ-FIN, and are
          enforced when a decision is made rather than when a session is created.
        </p>
      </div>

      {!sessions.ok ? (
        <section className="obj">
          <div className="obj-band">
            <p className="empty">{sessions.error.userFacing}</p>
          </div>
        </section>
      ) : objects.length === 0 ? (
        <section className="obj">
          <div className="obj-band">
            <p className="empty">No session is recorded for this account.</p>
          </div>
        </section>
      ) : (
        objects.map((object, index) => (
          <div key={object.id}>
            <ObjectView object={object} />
            {/* The control the context exists for. Rendered outside ObjectView
                because the anatomy is a presentation of an object, not a place
                to mount behaviour — a revoke button inside it would have to be
                threaded through every object kind that will never have one. */}
            {rows[index]!.revoked_at === null ? (
              <div className="obj-band" style={{ borderTop: 0, paddingTop: "var(--s-2)" }}>
                <RevokeSessionControl
                  sessionId={rows[index]!.session_id}
                  csrf={customer.csrf_token}
                  isCurrent={rows[index]!.current_session}
                  label={rows[index]!.device_label || "this device"}
                />
              </div>
            ) : null}
          </div>
        ))
      )}

      <TemporalRail
        marks={objects.flatMap((object) => object.marks)}
        label="When these sessions began and when they expire"
      />
    </>
  );
}
