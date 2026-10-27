import type {
  Confidence,
  Coverage,
  EvidenceItem,
  IntelligenceObject,
  ObjectAction,
  Relationship,
  Tone,
  Warning,
} from "@/lib/workspace";

/**
 * The unified object anatomy, rendered.
 *
 * One component for every kind of intelligence object. Not a convenience — a
 * contract. A member who has learned to read a provider connection has thereby
 * learned to read a claim, a rights decision and everything the match domain
 * adds in M6.5, because the parts appear in the same order with the same
 * meanings every time.
 *
 * This replaces a set of five near-identical card components that each invented
 * their own arrangement of the same information. That is the fragmentation this
 * design is a correction to: five shapes for one idea, so nothing transfers
 * between them and every new object type needs a sixth.
 *
 * Bands with nothing to say are omitted rather than rendered empty. An empty
 * "Evidence" heading reads as "there is no evidence", which is a claim, and
 * usually a false one — the truthful statement is that this object does not
 * carry evidence, which is what silence says.
 */

const TONE_WORD: Record<Tone, string> = {
  verified: "Verified",
  caution: "Attention",
  refused: "Refused",
  planned: "Planned",
  live: "Live",
  neutral: "Recorded",
};

/**
 * State, as a word plus a redundant colour.
 *
 * The word is the message. Colour repeats it for readers who benefit from the
 * repetition and is never the sole carrier, because a status only a
 * colour-sighted reader can perceive is a status that will eventually be missed
 * by somebody making a licensing decision.
 */
export function StateBadge({ tone, label }: { tone: Tone; label?: string }) {
  return <span className={`state ${tone}`}>{label ?? TONE_WORD[tone]}</span>;
}

const CONFIDENCE_SEGMENTS: Record<Confidence["level"], number> = {
  established: 4,
  corroborated: 3,
  single_source: 2,
  contested: 1,
  unknown: 0,
};

const CONFIDENCE_WORD: Record<Confidence["level"], string> = {
  established: "Established",
  corroborated: "Corroborated",
  single_source: "Single source",
  contested: "Contested",
  unknown: "Not established",
};

/**
 * Confidence, always with the basis that produced it.
 *
 * The bar is a secondary cue. The level and its basis are text, because a bar
 * on its own invites a reader to treat a judgement as a measurement.
 */
export function ConfidenceIndicator({ confidence }: { confidence: Confidence }) {
  const filled = CONFIDENCE_SEGMENTS[confidence.level];
  return (
    <div className={`conf ${confidence.level}`}>
      <span className="state" style={{ color: "inherit" }}>
        {CONFIDENCE_WORD[confidence.level]}
      </span>
      <div className="conf-bar" aria-hidden="true">
        {[0, 1, 2, 3].map((index) => (
          <span key={index} className={`conf-seg${index < filled ? " on" : ""}`} />
        ))}
      </div>
      <span className="basis">{confidence.basis}</span>
    </div>
  );
}

/**
 * Where this object's knowledge stops.
 *
 * An interface that shows only what it holds teaches its reader that what it
 * shows is everything. Stating the edge is the difference between "no
 * entitlement exists" and "no entitlement is recorded here".
 */
export function CoverageBoundary({ coverage }: { coverage: Coverage }) {
  return (
    <div className="cov">
      <span>{coverage.summary}</span>
      {coverage.knownGaps.length > 0 ? (
        <ul>
          {coverage.knownGaps.map((gap) => (
            <li key={gap}>{gap}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

const SEVERITY_WORD: Record<Warning["severity"], string> = {
  blocking: "Blocking",
  caution: "Caution",
  informational: "Note",
};

/** Warnings. Persistent, never hover-revealed, never colour-only. */
export function Warnings({ warnings }: { warnings: readonly Warning[] }) {
  return (
    <div className="warn-list">
      {warnings.map((warning) => (
        <p key={warning.message} className={`warn ${warning.severity}`}>
          <span className="tagword">{SEVERITY_WORD[warning.severity]}</span>
          <span>{warning.message}</span>
        </p>
      ))}
    </div>
  );
}

const RELATION_WORD: Record<Relationship["kind"], string> = {
  derives_from: "derives from",
  supersedes: "supersedes",
  corroborates: "corroborates",
  contradicts: "contradicts",
  grants: "grants",
  governs: "governs",
};

/**
 * Relationships, with direction.
 *
 * "A relates to B" and "A derives from B" are different facts and only the
 * second is useful, so the verb and the arrow both carry the direction.
 */
export function RelationshipTrace({ relationships }: { relationships: readonly Relationship[] }) {
  return (
    <div className="trace">
      {relationships.map((relationship) => (
        <div
          key={`${relationship.kind}-${relationship.target.kind}-${relationship.target.id}`}
          className={`trace-item ${relationship.kind}`}
        >
          <span className="rel">{RELATION_WORD[relationship.kind]}</span>
          <span className="arrow" aria-hidden="true">
            →
          </span>
          <span>
            {relationship.target.label}
            {relationship.note ? <span className="empty"> — {relationship.note}</span> : null}
          </span>
        </div>
      ))}
    </div>
  );
}

/** A single piece of evidence with its provenance intact. */
export function EvidenceEntry({ item }: { item: EvidenceItem }) {
  const classes = [
    "ev-item",
    item.originReachable ? "" : "unreachable",
    item.contradicts ? "contradicts" : "",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <article className={classes}>
      <p className="statement">{item.statement}</p>
      <p className="origin">{item.originLabel}</p>
      {/* A cited-but-unretrievable origin is shown as exactly that. Rendering it
          identically to a retrieved source would launder an unverifiable
          citation into a verified one (ADR-0021). */}
      {!item.originReachable ? (
        <p className="origin">
          <StateBadge tone="caution" label="Origin not retrievable" />
        </p>
      ) : null}
      {item.contradicts ? (
        <p className="origin">
          <StateBadge tone="refused" label="Contradicts the current state" />
        </p>
      ) : null}
      <p className="origin">
        {item.corroborations === 0
          ? "No independent corroboration"
          : `${item.corroborations} independent ${item.corroborations === 1 ? "corroboration" : "corroborations"}`}
        {item.recordedAt ? ` · recorded ${item.recordedAt}` : ""}
      </p>
    </article>
  );
}

/** Actions, including the ones that are unavailable and why.
 *
 * An action omitted because it is blocked reads as an action the product cannot
 * perform. Showing it with its blocker is both more honest and more useful:
 * it tells the member what would have to change.
 */
export function ActionSet({ actions }: { actions: readonly ObjectAction[] }) {
  return (
    <div className="eph">
      {actions.map((action, index) => (
        <span key={action.id} style={{ display: "contents" }}>
          {index > 0 ? <span className="div" aria-hidden="true" /> : null}
          {action.available && action.href ? (
            <a href={action.href}>{action.label}</a>
          ) : (
            <button
              type="button"
              aria-disabled={!action.available}
              disabled={!action.available}
              title={action.blockedBy}
            >
              {action.label}
              {action.blockedBy ? (
                <span className="empty"> · {action.blockedBy}</span>
              ) : null}
            </button>
          )}
        </span>
      ))}
    </div>
  );
}

/**
 * One object, eight bands, always the same order.
 *
 * The order is the reading order: who this is, what state it is in, when that
 * became true, what supports it, how sure we are, what might mislead you, what
 * it connects to, and only then what you can do. Actions come last because a
 * surface that leads with actions expects to be operated rather than
 * understood, and this product is for understanding.
 */
export function ObjectView({ object }: { object: IntelligenceObject }) {
  return (
    <section className="obj" aria-label={object.label}>
      {/* 1. Identity + 2. Current state */}
      <div className="obj-band obj-ident">
        <div className="row-item">
          <span className="lead">
            <span className="name">{object.label}</span>
            {object.qualifier ? <span className="sub"> · {object.qualifier}</span> : null}
          </span>
          <StateBadge tone={object.stateTone} label={object.state} />
        </div>
      </div>

      {object.facts && object.facts.length > 0 ? (
        <div className="obj-band">
          <div className="rows">
            {object.facts.map((fact) => (
              <div className="row-item" key={fact.key}>
                <span className="lead">{fact.key}</span>
                <span className={fact.mono === false ? "" : "meta"}>{fact.value}</span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* 3. Time — the marks live on the temporal rail; this band states the
          span so the object is readable on its own. */}
      {object.marks.length > 0 ? (
        <div className="obj-band">
          <h3>Time</h3>
          <div className="rows">
            {object.marks.map((mark) => (
              <div className="row-item" key={`${mark.kind}-${mark.at}`}>
                <span className="lead">{mark.label}</span>
                <span className="meta">{mark.at}</span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* 4. Evidence */}
      {object.evidence.length > 0 ? (
        <div className="obj-band">
          <h3>Evidence</h3>
          {object.evidence.map((item) => (
            <EvidenceEntry key={item.id} item={item} />
          ))}
        </div>
      ) : null}

      {/* 5. Confidence */}
      <div className="obj-band">
        <h3>Confidence</h3>
        <ConfidenceIndicator confidence={object.confidence} />
      </div>

      {/* 6. Warnings */}
      {object.warnings.length > 0 ? (
        <div className="obj-band">
          <h3>Warnings</h3>
          <Warnings warnings={object.warnings} />
        </div>
      ) : null}

      {/* 7. Relationships */}
      {object.relationships.length > 0 ? (
        <div className="obj-band">
          <h3>Relationships</h3>
          <RelationshipTrace relationships={object.relationships} />
        </div>
      ) : null}

      {object.coverage ? (
        <div className="obj-band">
          <h3>Coverage</h3>
          <CoverageBoundary coverage={object.coverage} />
        </div>
      ) : null}

      {/* 8. Available actions */}
      {object.actions.length > 0 ? (
        <div className="obj-band">
          <h3>Actions</h3>
          <ActionSet actions={object.actions} />
        </div>
      ) : null}
    </section>
  );
}
