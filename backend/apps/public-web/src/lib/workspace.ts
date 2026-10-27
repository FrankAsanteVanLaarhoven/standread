/**
 * The context model. One active object, seen from several angles.
 *
 * NQ-FIN is not a media feed with intelligence attached. It is a connected
 * football-intelligence environment in which media, evidence, time, rights and
 * analysis become different views of the same active context. That sentence is
 * the whole design, and this module is where it becomes a type.
 *
 * Two structural commitments follow from it.
 *
 * **The context lives in the URL, never in component state.** A workspace whose
 * selection lived in React state would lose it on back, fail to restore it from
 * a shared link, and give two members looking at "the same" object different
 * screens. Putting it in the query string means the browser's own history is the
 * context history — back, forward, reload, deep link and "send this to a
 * colleague" all work because they are the same mechanism, not four features.
 *
 * **Every object has the same anatomy.** Identity, state, time, evidence,
 * confidence, warnings, relationships, actions — in that order, for a claim, a
 * provider connection, an entitlement and everything M6.5 adds. The presentation
 * differs by context; the grammar does not. A reader who has learned to read one
 * object has learned to read all of them, which is the property a fragmented
 * card vocabulary destroys.
 */

/** The kinds of thing a workspace can focus.
 *
 * Declared in full because the anatomy is meant to be stable across the
 * programme. Only the kinds with real data behind them are ever constructed —
 * see `FOOTBALL_KINDS` for the ones M6.5 turns on, and the fabrication rule in
 * `assertPopulatable`.
 */
export type ObjectKind =
  | "account"
  | "membership"
  | "provider"
  | "entitlement"
  | "rights_decision"
  | "session"
  | "claim"
  | "source"
  | "relationship"
  | "hypothesis"
  | "report"
  | "match"
  | "club"
  | "player";

/** Kinds that describe football itself, as opposed to a member's access to it.
 *
 * There is no match domain until M6.5. Constructing one of these now would put
 * invented football inside the product's own operational surface — the one place
 * a member has no way to tell a placeholder from a fact.
 */
export const FOOTBALL_KINDS: readonly ObjectKind[] = [
  "match",
  "club",
  "player",
] as const;

/** The domains a context can be viewed through — the context navigator's items.
 *
 * Not every object supports every domain. A navigator that showed all eight
 * permanently would be the "dense with permanent panels" failure the correction
 * names; `availableDomains` narrows it per object.
 */
export type Domain =
  | "overview"
  | "timeline"
  | "evidence"
  | "relationships"
  | "tactics"
  | "sources"
  | "reports"
  | "rights";

export const DOMAIN_LABELS: Readonly<Record<Domain, string>> = {
  overview: "Overview",
  timeline: "Timeline",
  evidence: "Evidence",
  relationships: "Relationships",
  tactics: "Tactics",
  sources: "Sources",
  reports: "Reports",
  rights: "Rights",
};

/** How sure the system is, and — always — on what basis.
 *
 * `basis` is not decoration. A confidence figure with no stated basis is a
 * number a reader will treat as measured when it was asserted, and this product
 * exists to refuse exactly that move.
 */
export interface Confidence {
  level: "established" | "corroborated" | "single_source" | "contested" | "unknown";
  basis: string;
}

/** Something the reader must not miss, whatever else is on screen.
 *
 * Warnings are persistent by contract: they survive context transitions, they
 * are never behind a hover, and they are never the only thing a colour says.
 */
export interface Warning {
  severity: "blocking" | "caution" | "informational";
  message: string;
}

/** What the reader may do next, and whether it is actually available.
 *
 * `available: false` with a `blockedBy` is more useful than omitting the action:
 * absence reads as "this product cannot do that", which is a different and
 * usually wrong message.
 */
export interface ObjectAction {
  id: string;
  label: string;
  available: boolean;
  blockedBy?: string;
  href?: string;
}

/** A link from this object to another, with the reason it exists. */
export interface Relationship {
  kind: "derives_from" | "supersedes" | "corroborates" | "contradicts" | "grants" | "governs";
  target: ObjectRef;
  note?: string;
}

export interface ObjectRef {
  kind: ObjectKind;
  id: string;
  label: string;
}

/** A point on the temporal rail.
 *
 * The rail is a continuous line, not a stack of history cards, so each entry
 * carries the instant it belongs at rather than a position in a list.
 */
export interface TemporalMark {
  at: string;
  label: string;
  kind: "asserted" | "confirmed" | "corrected" | "superseded" | "expires" | "observed";
}

/** A single piece of evidence, with its provenance intact.
 *
 * `originReachable: false` is the provenance-stub case (ADR-0021): a source that
 * was cited but could not be retrieved. Rendering it identically to a retrieved
 * source would launder an unverifiable citation into a verified one.
 */
export interface EvidenceItem {
  id: string;
  statement: string;
  originLabel: string;
  originReachable: boolean;
  corroborations: number;
  contradicts: boolean;
  recordedAt: string | null;
}

/** What is known and what is not, stated as a boundary rather than implied.
 *
 * An interface that shows only what it has teaches the reader that what it
 * shows is everything. Coverage says where the edge is.
 */
export interface Coverage {
  summary: string;
  knownGaps: readonly string[];
}

/**
 * The unified object anatomy. Eight parts, one order, every kind.
 *
 * The order is the reading order and it is deliberate: who this is, what state
 * it is in now, when that became true, what supports it, how sure we are, what
 * might mislead you, what it connects to, and only then what you can do about
 * it. Actions last, because a surface that leads with actions is a surface that
 * expects to be operated rather than understood.
 */
export interface IntelligenceObject {
  /** 1. Identity */
  kind: ObjectKind;
  id: string;
  label: string;
  qualifier?: string;

  /** 2. Current state */
  state: string;
  stateTone: Tone;

  /** 3. Time */
  marks: readonly TemporalMark[];

  /** 4. Evidence */
  evidence: readonly EvidenceItem[];

  /** 5. Confidence */
  confidence: Confidence;

  /** 6. Warnings */
  warnings: readonly Warning[];

  /** 7. Relationships */
  relationships: readonly Relationship[];

  /** 8. Available actions */
  actions: readonly ObjectAction[];

  /** Where this object's knowledge stops. */
  coverage?: Coverage;

  /** Facts worth showing as a compact technical block. Never recomputed here. */
  facts?: readonly { key: string; value: string; mono?: boolean }[];
}

/** Semantic tone. Named for meaning; the colour is a consequence, never the message.
 *
 * Every surface that uses a tone must also render a word. Colour alone fails
 * for the reader who cannot distinguish it and for the one reading a printout.
 */
export type Tone = "verified" | "caution" | "refused" | "planned" | "live" | "neutral";

/** The active context. This is the entire workspace state. */
export interface WorkspaceContext {
  kind: ObjectKind;
  id: string;
  domain: Domain;
  /** Position on the temporal rail, when the reader has scrubbed away from now. */
  at?: string;
  /** Whether the evidence rail is open. Closed by default — it appears when
   *  evidence is relevant, not permanently. */
  evidence?: boolean;
}

export const DEFAULT_DOMAIN: Domain = "overview";

const DOMAIN_SET = new Set<Domain>(Object.keys(DOMAIN_LABELS) as Domain[]);

/**
 * Read a context out of a query string.
 *
 * Total: anything unparseable yields `null` rather than a partially-populated
 * context, because a workspace that silently focused a different object than the
 * link named would be worse than one that focused nothing.
 */
export function contextFromParams(
  params: URLSearchParams | Record<string, string | string[] | undefined>,
): WorkspaceContext | null {
  const get = (key: string): string | undefined => {
    if (params instanceof URLSearchParams) return params.get(key) ?? undefined;
    const value = params[key];
    return Array.isArray(value) ? value[0] : value;
  };

  const ref = get("ctx");
  if (!ref) return null;
  const separator = ref.indexOf(":");
  if (separator <= 0 || separator === ref.length - 1) return null;

  const kind = ref.slice(0, separator) as ObjectKind;
  const id = ref.slice(separator + 1);
  const rawDomain = get("view");
  const domain = rawDomain && DOMAIN_SET.has(rawDomain as Domain) ? (rawDomain as Domain) : DEFAULT_DOMAIN;

  return {
    kind,
    id,
    domain,
    at: get("t"),
    evidence: get("ev") === "1",
  };
}

/** Write a context into a query string. The inverse of `contextFromParams`. */
export function contextToQuery(context: WorkspaceContext): string {
  const params = new URLSearchParams();
  params.set("ctx", `${context.kind}:${context.id}`);
  if (context.domain !== DEFAULT_DOMAIN) params.set("view", context.domain);
  if (context.at) params.set("t", context.at);
  if (context.evidence) params.set("ev", "1");
  return params.toString();
}

/**
 * Which domains this object actually has something to say about.
 *
 * Always includes `overview`. Everything else has to be earned by the object
 * carrying the corresponding content, so the navigator never offers a door into
 * an empty room.
 */
export function availableDomains(object: IntelligenceObject): readonly Domain[] {
  const domains: Domain[] = ["overview"];
  if (object.marks.length > 0) domains.push("timeline");
  if (object.evidence.length > 0) domains.push("evidence");
  if (object.relationships.length > 0) domains.push("relationships");
  if (object.kind === "rights_decision" || object.kind === "entitlement" || object.kind === "provider") {
    domains.push("rights");
  }
  return domains;
}

/**
 * Refuse to build a football object before the match domain exists.
 *
 * Called by every constructor. This is a runtime guard rather than a review
 * note because the failure it prevents — an invented fixture rendered
 * indistinguishably from a real one — is the single most damaging thing this
 * product could do, and "we remembered not to" is not a mechanism.
 */
export function assertPopulatable(kind: ObjectKind): void {
  if (FOOTBALL_KINDS.includes(kind)) {
    throw new Error(
      `${kind} objects cannot be constructed before the match domain (M6.5) exists; ` +
        "rendering an invented fixture, club or player would be indistinguishable from a real one",
    );
  }
}

/** The reading order of the anatomy, as data. Used by the conformance test that
 *  asserts every object surface presents the parts in the same order. */
export const ANATOMY_ORDER = [
  "identity",
  "state",
  "time",
  "evidence",
  "confidence",
  "warnings",
  "relationships",
  "actions",
] as const;
