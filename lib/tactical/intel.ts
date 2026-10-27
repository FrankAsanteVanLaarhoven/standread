// -----------------------------------------------------------------------------
// Hypothesis Intelligence Desk
// -----------------------------------------------------------------------------
// A multi-lens tactical hypothesis desk. Any user — journalist, pundit, coach,
// researcher, governance officer, player, fan, gamer — can pose a hypothesis
// about the current board, framed through their own professional "lens", and
// receive a STRUCTURED reasoning brief.
//
// Honesty principle (matches the rest of the platform): this does NOT fabricate
// statistics or claim observed data. It produces a rigorous reasoning scaffold
// (claim → assumptions → evidence that would confirm/refute → counter-view →
// falsifiability) around the analyst's own hypothesis. Everything it emits is
// tagged HYPOTHESIS, never REAL_DATA. It is a thinking tool, not a data source.
// -----------------------------------------------------------------------------

export type LensId =
  | "journalist"
  | "pundit"
  | "coach"
  | "researcher"
  | "governance"
  | "player"
  | "fan"
  | "gamer"

export interface Lens {
  id: LensId
  label: string
  /** One-line description of the angle this lens takes. */
  angle: string
  /** Prompt starters tailored to this audience. */
  prompts: string[]
  /** How the brief frames its "claim" line for this lens. */
  framing: string
}

export const LENSES: Lens[] = [
  {
    id: "journalist",
    label: "Journalist",
    angle: "Story, angle, and the question that needs an on-record answer.",
    framing: "The story this shape tells",
    prompts: [
      "What is the headline this formation is trying to write?",
      "Which decision here is the one a reader would question?",
      "Who carries the risk if this plan fails?",
    ],
  },
  {
    id: "pundit",
    label: "Pundit",
    angle: "The bold take — stated strongly, then stress-tested.",
    framing: "The take",
    prompts: [
      "This shape wins the midfield battle — agree or disagree?",
      "Is the high line brave or reckless here?",
      "Who is being asked to do too much?",
    ],
  },
  {
    id: "coach",
    label: "Coach",
    angle: "An instruction you could actually give on the training ground.",
    framing: "The instruction",
    prompts: [
      "What is the first coaching point from this setup?",
      "Which trigger starts our press?",
      "What is the rest-defence if we lose the ball here?",
    ],
  },
  {
    id: "researcher",
    label: "Researcher",
    angle: "A falsifiable question and the metric that would answer it.",
    framing: "The research question",
    prompts: [
      "Does this width create more high-value chances?",
      "What metric would confirm this overload works?",
      "What is the null hypothesis here?",
    ],
  },
  {
    id: "governance",
    label: "Governance",
    angle: "Compliance, fairness, and integrity implications.",
    framing: "The integrity question",
    prompts: [
      "Does this scenario raise any regulatory concern?",
      "What must be disclosed for this to be fair comment?",
      "Is any protected data implied here?",
    ],
  },
  {
    id: "player",
    label: "Player",
    angle: "What this means for one player's job on the pitch.",
    framing: "My job in this shape",
    prompts: [
      "What is my first movement when we win it?",
      "Who is my reference when we defend?",
      "Where is my space if the wide man tucks in?",
    ],
  },
  {
    id: "fan",
    label: "Fan",
    angle: "The plain-language why, no jargon.",
    framing: "What this means for us",
    prompts: [
      "Why are we set up like this today?",
      "What should I watch for in the first ten minutes?",
      "Is this more attacking than usual?",
    ],
  },
  {
    id: "gamer",
    label: "Gamer",
    angle: "The meta, the counter, and how you'd play it in-game.",
    framing: "The meta read",
    prompts: [
      "What is the hard counter to this setup?",
      "Which instruction sliders recreate this?",
      "Where does this shape get punished on the break?",
    ],
  },
]

export function getLens(id: LensId): Lens {
  return LENSES.find((l) => l.id === id) ?? LENSES[0]
}

/** Snapshot of the board captured with a request (no invented data). */
export interface BoardContext {
  home: string
  away: string
  homeCount: number
  awayCount: number
  formationLabel?: string | null
  view: "2d" | "3d"
  annotations: number
}

export interface IntelBrief {
  claimLabel: string
  claim: string
  assumptions: string[]
  evidenceFor: string[]
  evidenceAgainst: string[]
  counterView: string
  falsifiable: string
  confidence: "low" | "moderate" | "exploratory"
}

export interface ModelReading {
  state: "MODEL_READING" | "UNAVAILABLE"
  model: string | null
  text: string
}

export interface IntelRequest {
  id: string
  createdAt: number
  lens: LensId
  hypothesis: string
  context: BoardContext
  brief: IntelBrief
  provenance: "HYPOTHESIS"
  /** A model reading of this packet. Absent when OpenRouter was not asked. */
  modelReading?: ModelReading
}

/**
 * Build a structured brief from a hypothesis. Deterministic and honest: it
 * reframes the user's own words into a reasoning scaffold and never asserts
 * observed facts. Numbers referenced are counts of tokens on the board, which
 * are real to the sandbox, not claimed match data.
 */
export function buildBrief(lensId: LensId, hypothesis: string, ctx: BoardContext): IntelBrief {
  const lens = getLens(lensId)
  const h = hypothesis.trim().replace(/\s+/g, " ")
  const subject = h.length > 0 ? h : lens.prompts[0]
  const shape = ctx.formationLabel ? `the ${ctx.formationLabel} shape` : "this shape"

  const base: Record<LensId, Partial<IntelBrief>> = {
    journalist: {
      counterView: "The opposite story: the same setup could be framed as pragmatic rather than risky — who is quoted decides the angle.",
      falsifiable: "Resolved on record by the decision-maker's stated intent, not by the diagram alone.",
    },
    pundit: {
      counterView: "The contrarian take: the 'obvious' weakness may be a deliberate invitation to press a trap.",
      falsifiable: "Testable against how the phase actually resolves over repeated possessions.",
    },
    coach: {
      counterView: "Risk: the instruction that fixes one phase can expose the transition behind it.",
      falsifiable: "Confirmed on the grass — does the trigger produce the intended turnover rate in a session?",
    },
    researcher: {
      counterView: "Null hypothesis: the arrangement has no measurable effect on chance quality versus the baseline.",
      falsifiable: "Requires a pre-registered metric and a control condition before any causal claim.",
    },
    governance: {
      counterView: "A fair-comment framing must separate opinion from any implied factual assertion about individuals.",
      falsifiable: "Resolved against the applicable disclosure and integrity rules, not against tactics.",
    },
    player: {
      counterView: "If the reference point moves, the individual job changes — the instruction is conditional, not fixed.",
      falsifiable: "Confirmed by whether the movement actually creates the intended passing lane in reps.",
    },
    fan: {
      counterView: "It might just be matchup-specific — not a permanent change in how the team plays.",
      falsifiable: "You'll see it early: watch the first ten minutes for whether the plan actually shows up.",
    },
    gamer: {
      counterView: "Every meta has a counter — the punish here is the fast vertical ball into the vacated space.",
      falsifiable: "Testable in-game: does the counter-setup reliably beat it over a set of matches?",
    },
  }

  const perLens = base[lensId]

  return {
    claimLabel: lens.framing,
    claim: `Framed as a hypothesis: ${subject} — evaluated on ${shape} (${ctx.home} ${ctx.homeCount} v ${ctx.awayCount} ${ctx.away}).`,
    assumptions: [
      "Positions on the board are a hypothesis, not observed tracking.",
      ctx.annotations > 0
        ? `${ctx.annotations} annotation${ctx.annotations === 1 ? "" : "s"} on the board are treated as intended movement, not fact.`
        : "No annotations are present, so movement intent is inferred from placement only.",
      "Opposition response is assumed static unless stated otherwise.",
    ],
    evidenceFor: [
      "What would support it: the described phase repeatedly resolves the way the hypothesis predicts.",
      "A clear mechanism links the placement to the claimed advantage.",
    ],
    evidenceAgainst: [
      "What would weaken it: the advantage disappears once the opposition adjusts.",
      "The mechanism relies on one player consistently winning a duel.",
    ],
    counterView: perLens.counterView!,
    falsifiable: perLens.falsifiable!,
    confidence: h.length > 40 ? "moderate" : "exploratory",
  }
}

// ---- persistence ------------------------------------------------------------

const KEY = "tactical:intel-requests:v1"

export function loadRequests(): IntelRequest[] {
  if (typeof window === "undefined") return []
  try {
    const raw = window.localStorage.getItem(KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as IntelRequest[]) : []
  } catch {
    return []
  }
}

export function saveRequests(reqs: IntelRequest[]): void {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(KEY, JSON.stringify(reqs.slice(0, 100)))
  } catch {
    /* quota — ignore */
  }
}

/** Plain-text export of a request, suitable for share/email/copy. */
export function requestToText(r: IntelRequest): string {
  const lens = getLens(r.lens)
  const when = new Date(r.createdAt).toLocaleString()
  const lines = [
    `HYPOTHESIS INTELLIGENCE BRIEF`,
    `Lens: ${lens.label} — ${lens.angle}`,
    `When: ${when}`,
    `Board: ${r.context.home} ${r.context.homeCount} v ${r.context.awayCount} ${r.context.away}` +
      (r.context.formationLabel ? ` · ${r.context.formationLabel}` : "") +
      ` · ${r.context.view.toUpperCase()} view`,
    ``,
    `Hypothesis: ${r.hypothesis || "(from prompt)"}`,
    ``,
    `${r.brief.claimLabel}: ${r.brief.claim}`,
    ``,
    `Assumptions:`,
    ...r.brief.assumptions.map((a) => `  - ${a}`),
    ``,
    `Would support it:`,
    ...r.brief.evidenceFor.map((a) => `  + ${a}`),
    ``,
    `Would weaken it:`,
    ...r.brief.evidenceAgainst.map((a) => `  - ${a}`),
    ``,
    `Counter-view: ${r.brief.counterView}`,
    `Falsifiable: ${r.brief.falsifiable}`,
    `Confidence: ${r.brief.confidence}`,
    ``,
    `Provenance: HYPOTHESIS — analyst-authored reasoning scaffold, not observed data.`,
  ]
  if (r.modelReading) {
    lines.push(
      ``,
      `Model reading (${r.modelReading.model ?? "unlinked"}) — not an observation:`,
      r.modelReading.text,
    )
  }
  return lines.join("\n")
}
