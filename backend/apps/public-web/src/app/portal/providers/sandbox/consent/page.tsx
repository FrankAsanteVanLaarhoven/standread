import { redirect } from "next/navigation";

import { approveSandboxLinkForm, cancelSandboxLinkForm } from "@/lib/actions";
import { readFlow, takeFlowError } from "@/lib/provider-flow";
import { currentCustomer } from "@/lib/client";

export const dynamic = "force-dynamic";

/**
 * The sandbox provider's consent step, hosted by NQ-FIN and saying so.
 *
 * A real integration sends the member to the broadcaster's own page. The
 * sandbox has none — its `authorization_url` points at a reserved domain that
 * never resolves — so this stands in for it, and the page states that plainly
 * rather than dressing itself up as a provider.
 *
 * That honesty is the point. A consent screen that imitated Sky or DAZN would
 * teach members that a page which *looks* like a broadcaster and asks for
 * approval inside another product is normal, which is the exact habit phishing
 * depends on. So: NQ-FIN's own name, NQ-FIN's own styling, no borrowed marks,
 * and no field that could accept a credential.
 *
 * Nothing here completes the authorisation. Both buttons post to server actions;
 * the callback is made server-to-server, and the delegated token never enters a
 * response the browser can read.
 */
export default async function SandboxConsent() {
  const customer = await currentCustomer();
  if (!customer) redirect("/login");

  const flow = await readFlow();
  const refusal = await takeFlowError();

  return (
    <>
      <div className="ws-headline">
        <p className="kindline">NQ-FIN sandbox provider</p>
        <h1>Authorise the sandbox provider</h1>
        <p className="qualifier">
          Development and product-verification environment. No broadcaster account or password
          is used.
        </p>
      </div>

      {refusal ? (
        <div className="warn-list">
          <p className="warn blocking">
            <span className="tagword">Refused</span>
            <span>{refusal}</span>
          </p>
        </div>
      ) : null}

      {flow === null ? (
        <section className="obj" aria-label="No authorisation in progress">
          <div className="obj-band obj-ident">
            <div className="row-item">
              <span className="lead">
                <span className="name">No authorisation is in progress</span>
              </span>
              <span className="state neutral">Nothing to approve</span>
            </div>
          </div>
          <div className="obj-band">
            <p className="empty">
              This flow has expired, was already used, or was never started from this browser.
              Authorisations are short-lived on purpose: one left open is one somebody can
              return to on a shared machine.
            </p>
            <div className="eph">
              <a href="/portal/providers">Back to sources</a>
            </div>
          </div>
        </section>
      ) : (
        <section className="obj" aria-label="Sandbox provider authorisation">
          <div className="obj-band obj-ident">
            <div className="row-item">
              <span className="lead">
                <span className="name">NQ-FIN Sandbox Provider</span>
                <span className="sub"> · operated by NQ-FIN, not a broadcaster</span>
              </span>
              <span className="state caution">Awaiting your approval</span>
            </div>
          </div>

          <div className="obj-band">
            <h3>What you are approving</h3>
            <div className="rows">
              <div className="row-item">
                <span className="lead">Grant NQ-FIN a delegated entitlement</span>
                <span className="meta">issued by the sandbox</span>
              </div>
              <div className="row-item">
                <span className="lead">Covering competition</span>
                <span className="meta">cmp_league</span>
              </div>
              <div className="row-item">
                <span className="lead">In territory</span>
                <span className="meta">GB</span>
              </div>
              <div className="row-item">
                <span className="lead">Signed in as</span>
                <span className="meta">{customer.email}</span>
              </div>
            </div>
          </div>

          <div className="obj-band">
            <h3>What is not happening</h3>
            <div className="warn-list">
              <p className="warn informational">
                <span className="tagword">Note</span>
                <span>
                  No broadcaster account is involved. Nothing on this page asks for, receives or
                  stores a password, and NQ-FIN has no field anywhere that could accept one.
                </span>
              </p>
              <p className="warn informational">
                <span className="tagword">Note</span>
                <span>
                  This is a synthetic provider used to verify the rights model end to end. It
                  grants no access to real football video, and no agreement with any broadcaster
                  is implied.
                </span>
              </p>
            </div>
          </div>

          <div className="obj-band">
            <h3>Decision</h3>
            <div className="inline" style={{ gap: "var(--s-3)" }}>
              {/* Two plain forms. The approval is a server action, so the state
                  and nonce never reach this page's markup and the callback is
                  never made from a browser. */}
              <form action={approveSandboxLinkForm}>
                <button className="btn primary" type="submit">
                  Approve and link
                </button>
              </form>
              <form action={cancelSandboxLinkForm}>
                <button className="btn" type="submit">
                  Cancel
                </button>
              </form>
            </div>
            <p className="empty">
              Approving creates a connection and an entitlement on your account. Cancelling
              creates nothing and discards the authorisation.
            </p>
          </div>
        </section>
      )}
    </>
  );
}
