export const dynamic = "force-static";

/**
 * Rights and licensing.
 *
 * The commitments on this page are the ones NQ-FIN would be judged against, so
 * they are stated as rules rather than as aspirations, and the current state of
 * each is given plainly. A rights page that describes an intended future is
 * worse than none: it is read as a description of the present.
 */

const RULES: readonly { rule: string; detail: string }[] = [
  {
    rule: "Video only through licensed or explicitly authorised streams",
    detail:
      "NQ-FIN never sources match video from unauthorised rebroadcasts, and never circumvents access controls on a stream. Where no right applies, the fixture is covered without video.",
  },
  {
    rule: "We never ask for a broadcaster password",
    detail:
      "There is no field anywhere in NQ-FIN that accepts a Sky, TNT, DAZN, YouTube TV or any other provider credential. You authenticate with the provider; what returns is delegated authority they issued and can withdraw at any time.",
  },
  {
    rule: "Metadata-only is a correct outcome",
    detail:
      "Where the video right sits with somebody who has not granted it, the product says so and delivers score, clock, commentary and analysis. It does not fill the gap from another source.",
  },
  {
    rule: "Every entitlement is enforced server-side",
    detail:
      "Hiding a control is not authorisation. The API decides every permission regardless of what any interface renders, and no permission is ever computed in a browser.",
  },
  {
    rule: "No club marks, competition marks or player likenesses",
    detail:
      "All imagery on this site and in the product is original artwork produced for NQ-FIN. No broadcaster graphics, crests, league logos or photographs of players are used without recorded permission.",
  },
  {
    rule: "Annotations never alter the source",
    detail:
      "Tactical drawings are vector layers bound to a match clock and a source timecode, never burned into footage. When a licence ends, work resting on that footage is recorded as resting on a source that can no longer be reached.",
  },
];

export default function RightsAndLicensing() {
  return (
    <section className="band" style={{ paddingTop: "calc(var(--s-9) + var(--s-7))" }}>
      <div className="wrap">
        <p className="eyebrow">Rights and licensing</p>
        <h2>What NQ-FIN will and will not do with football video.</h2>
        <p className="sub">
          These are constraints on the product, not preferences. Each is enforced in code and
          covered by tests; where something is not yet built, that is stated rather than implied.
        </p>
        <div className="claimlines">
          {RULES.map((item) => (
            <div className="claimline" key={item.rule}>
              <div>
                <h3>{item.rule}</h3>
                <p>{item.detail}</p>
              </div>
            </div>
          ))}
        </div>
        <p className="note" style={{ marginTop: "var(--s-6)" }}>
          The only provider integration that exists today is a sandbox, named for what it is. No
          agreement with any real broadcaster is in place, and none is implied by this page.
        </p>
      </div>
    </section>
  );
}
