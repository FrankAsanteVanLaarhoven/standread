import { ObjectView } from "@/components/workspace/anatomy";
import { currentCustomer } from "@/lib/client";
import { accountObject, membershipObject } from "@/lib/objects";

export const dynamic = "force-dynamic";

/**
 * Account: who you are and what NQ-FIN provides you.
 *
 * Four routes — profile, membership, privacy, notifications — became one
 * context. They were four doors into a single subject, and giving each its own
 * destination was the same fragmentation as giving each object its own card
 * shape: it makes a member navigate to assemble something that should have
 * arrived assembled.
 */

export default async function AccountContext() {
  const customer = await currentCustomer();
  if (!customer) return null;

  return (
    <>
      <div className="ws-headline">
        <p className="kindline">Account</p>
        <h1>{customer.display_name || customer.email}</h1>
        <p className="qualifier">
          Membership is what NQ-FIN sells you. It is never what a broadcaster licensed — those are
          separate facts and the product will not let them imply each other.
        </p>
      </div>

      <ObjectView object={accountObject(customer)} />
      <ObjectView object={membershipObject(customer)} />

      <section className="obj" aria-label="Privacy and data">
        <div className="obj-band obj-ident">
          <div className="row-item">
            <span className="lead">
              <span className="name">Privacy and your data</span>
            </span>
          </div>
        </div>
        <div className="obj-band">
          <div className="rows">
            <div className="row-item">
              <span className="lead">What this application holds in your browser</span>
              <span className="meta">one HttpOnly session cookie</span>
            </div>
            <div className="row-item">
              <span className="lead">Broadcaster credentials</span>
              <span className="meta">never requested, never stored</span>
            </div>
            <div className="row-item">
              <span className="lead">Delegated provider tokens</span>
              <span className="meta">encrypted server-side, never sent to the browser</span>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
