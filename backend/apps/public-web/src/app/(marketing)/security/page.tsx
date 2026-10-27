export const dynamic = "force-static";

/**
 * Security.
 *
 * Written to be checkable. Every statement here corresponds to something a
 * reader could verify from behaviour — a cookie flag, a missing form field, an
 * error response — rather than to an assurance about internal practice.
 */

const PROPERTIES: readonly { title: string; detail: string }[] = [
  {
    title: "No broadcaster credential ever reaches NQ-FIN",
    detail:
      "There is no request model, form field or schema anywhere that accepts a provider password. A structural test walks the source and fails the build if one appears.",
  },
  {
    title: "Passwords are salted and never reversible",
    detail:
      "Account passwords are hashed with scrypt at per-hash salts, with the cost parameters stored alongside so they can be raised without locking anyone out. Length is the only composition rule — character-class requirements push people toward predictable substitutions.",
  },
  {
    title: "Sessions are stored as digests",
    detail:
      "What the database holds is a hash, not a usable token. A leaked backup does not hand somebody a live session.",
  },
  {
    title: "The browser holds one HttpOnly cookie",
    detail:
      "No API key, no editorial credential, no broadcaster refresh token is ever readable by JavaScript in this application. Delegated provider tokens are encrypted at rest server-side and never sent to a browser.",
  },
  {
    title: "Delegated authorisation is defended on all three axes",
    detail:
      "State, nonce and single use — the last enforced by a primary-key insert in the same transaction that creates the connection, so a replayed callback loses at the storage tier rather than through a check two concurrent requests can both pass.",
  },
  {
    title: "Return paths are an allow-list",
    detail:
      "The destination after linking is a value this application chose, never one a caller supplied. Every 'is this URL safe' check ever written has been beaten by a URL somebody had not considered.",
  },
  {
    title: "Authorisation is server-side, always",
    detail:
      "Navigation is never treated as a permission boundary. Hiding a control changes nothing about what the API will allow.",
  },
];

export default function Security() {
  return (
    <section className="band" style={{ paddingTop: "calc(var(--s-9) + var(--s-7))" }}>
      <div className="wrap">
        <p className="eyebrow">Security</p>
        <h2>The properties, and how you could check them.</h2>
        <p className="sub">
          A security page that lists intentions is not evidence of anything. Each item below
          describes behaviour that is observable from outside the system.
        </p>
        <div className="claimlines">
          {PROPERTIES.map((item) => (
            <div className="claimline" key={item.title}>
              <div>
                <h3>{item.title}</h3>
                <p>{item.detail}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
