import { ObjectView, StateBadge } from "@/components/workspace/anatomy";
import {
  LinkSandboxControl,
  ManageSandboxControls,
} from "@/components/workspace/ProviderControls";
import { api, attempt, currentCustomer } from "@/lib/client";
import { providerObject } from "@/lib/objects";

export const dynamic = "force-dynamic";

/**
 * Sources: the providers this account can link.
 *
 * Only providers the API returned appear, and the API returns only those with a
 * working integration. There is no greyed-out list of major broadcasters
 * "coming soon": a name like Sky or DAZN rendered here — even disabled — would
 * eventually be read as evidence that an integration exists or is imminent, and
 * each one requires a signed agreement that does not exist.
 *
 * The single security property, restated on every provider: NQ-FIN has no field
 * anywhere that accepts a broadcaster credential. A member authenticates at the
 * provider and returns with a delegated grant the provider issued and can
 * revoke.
 */

export default async function SourcesContext() {
  const customer = await currentCustomer();
  if (!customer) return null;

  const providers = await attempt(() => api.providers());
  const list = providers.ok ? providers.value : [];

  return (
    <>
      <div className="ws-headline">
        <p className="kindline">Sources</p>
        <h1>Providers you can link</h1>
        <p className="qualifier">
          You sign in with the provider, never with NQ-FIN. We never ask for, receive, or store a
          broadcaster password.
        </p>
      </div>

      {!customer.verified ? (
        <div className="warn-list">
          <p className="warn blocking">
            <span className="tagword">Blocking</span>
            <span>
              Verify your email address before linking a provider. This is enforced by the API, not
              by hiding the control.
            </span>
          </p>
        </div>
      ) : null}

      {!providers.ok ? (
        <section className="obj">
          <div className="obj-band">
            <p className="empty">{providers.error.userFacing}</p>
          </div>
        </section>
      ) : list.length === 0 ? (
        <section className="obj" aria-label="Providers">
          <div className="obj-band obj-ident">
            <div className="row-item">
              <span className="lead">
                <span className="name">Providers</span>
              </span>
              <StateBadge tone="neutral" label="None available" />
            </div>
          </div>
          <div className="obj-band">
            <p className="empty">
              No provider catalogue is available right now. A broadcaster absent from this list has
              no agreement with NQ-FIN.
            </p>
          </div>
        </section>
      ) : (
        list.map((provider) => {
          const linked = provider.connection_state === "entitlement_verified";
          return (
            <div key={provider.provider_id}>
              <ObjectView object={providerObject(provider)} />
              {/* The controls live beside the object rather than inside the
                  anatomy: ObjectView presents an object, and threading
                  provider-specific behaviour through it would put it in front
                  of every object kind that will never have any. */}
              {provider.implemented ? (
                <div className="obj-band" style={{ borderTop: 0, paddingTop: "var(--s-2)" }}>
                  {linked ? (
                    <ManageSandboxControls csrf={customer.csrf_token} />
                  ) : customer.verified ? (
                    <LinkSandboxControl csrf={customer.csrf_token} />
                  ) : (
                    <p className="empty">
                      Verify your email address before linking a provider. This is enforced by
                      the API, not by hiding the control.
                    </p>
                  )}
                </div>
              ) : null}
            </div>
          );
        })
      )}
    </>
  );
}
