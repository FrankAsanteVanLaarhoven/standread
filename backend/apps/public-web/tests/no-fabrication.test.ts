import path from "node:path";
import { describe, expect, it } from "vitest";

import { SRC, frontendSources, read, renderedCopy } from "./source-text";

/**
 * Nothing in this product may invent football, and nothing may imply a
 * broadcaster relationship that does not exist.
 *
 * These are the two claims a reader has no way to check from inside the
 * interface. A fabricated fixture looks exactly like a real one; a greyed-out
 * "Sky — coming soon" looks exactly like an integration in progress. Both would
 * be read as facts about the world, and both would be false.
 *
 * The scan covers the whole application rather than the portal alone, because
 * the marketing surface is where the temptation is strongest.
 */


/** Every executable module, plus the stylesheet, scanned as one set. */
const SOURCES = [
  ...frontendSources(),
  path.join(SRC, "app", "globals.css"),
  path.join(SRC, "app", "tokens.css"),
];

/** Rendered text, with comments removed and wrapped phrases rejoined.
 *
 *  Shared with the other static guards rather than reimplemented. All three had
 *  the same stripper defect independently, and one of them was scanning 63% of
 *  a file while reporting green. */
function rendered(file: string): string {
  return renderedCopy(read(file));
}


/**
 * Clubs, competitions and players that would look real.
 *
 * Deliberately a small, unambiguous list. The point is not exhaustive detection
 * — that is impossible — but to catch the specific move of reaching for a
 * familiar name to make a screen look populated.
 */
const FOOTBALL_NAMES = [
  "Arsenal", "Chelsea", "Liverpool", "Manchester United", "Man Utd", "Man City",
  "Tottenham", "Real Madrid", "Barcelona", "Bayern", "Juventus", "PSG",
  "Premier League", "Champions League", "La Liga", "Serie A", "Bundesliga",
  "Haaland", "Mbappe", "Mbappé", "Messi", "Ronaldo", "Salah", "Bellingham",
];

/**
 * Broadcasters with no agreement, no integration and no implementation.
 *
 * A placeholder named `sky` in a codebase is eventually read as evidence that
 * an integration exists. There is none, and every one would need a signed
 * agreement first.
 */
const UNSUPPORTED_PROVIDERS = ["Sky", "DAZN", "TNT Sports", "ESPN", "BT Sport", "YouTube TV", "Amazon Prime"];

describe("no fabricated football object appears", () => {
  it.each(FOOTBALL_NAMES)("no rendered text mentions %s", (name) => {
    const pattern = new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`);
    const offenders = SOURCES.filter((file) => pattern.test(rendered(file)));

    expect(offenders.map((f) => path.basename(f))).toEqual([]);
  });

  it("the rights probe uses identifiers nobody could mistake for real ones", () => {
    /* The engine has to be exercised against something. Naming that something
       so it cannot read as a competition is the difference between
       demonstrating the engine and depicting a match. */
    const portal = rendered(path.join(SRC, "app", "portal", "page.tsx"));

    expect(portal).toContain("cmp_not_a_real_competition");
    expect(portal).toContain("fix_not_a_real_fixture");
  });

  it("no live indicator is fabricated", () => {
    /* Nothing is live. A "LIVE" badge on a surface with no match domain is the
       most compact possible lie about what this product currently does. */
    const live = /\b(LIVE NOW|Live now|watch live|Kick-?off in)\b/;
    const offenders = SOURCES.filter((file) => live.test(rendered(file)));

    expect(offenders.map((f) => path.basename(f))).toEqual([]);
  });

  it("no scoreline pattern is rendered anywhere", () => {
    /* A scoreline is the most compact possible fabrication: two digits and a
       dash, and a reader believes a match happened. */
    /* Anywhere in the copy, not only as a whole text node. An earlier version
       anchored on `>…<` and let "Result 3 - 1 final" through, which is the form
       a scoreline actually appears in. One or two digits a side, because that is
       what a football score is — a wider pattern would flag a year range. */
    const scoreline = /\b\d{1,2}\s*[-–—]\s*\d{1,2}\b/;
    const offenders = SOURCES.filter((file) => scoreline.test(rendered(file)));

    expect(offenders.map((f) => path.basename(f))).toEqual([]);
  });

  it("the portal states plainly that the match domain does not exist yet", () => {
    const portal = rendered(path.join(SRC, "app", "portal", "page.tsx"));

    expect(portal).toMatch(/M6\.5/);
    expect(portal).toMatch(/no content exists behind these yet/i);
  });
});

/**
 * A broadcaster's name may appear in exactly one circumstance: inside a
 * sentence that denies a relationship with them.
 *
 * An earlier version of this file banned the names outright and failed on the
 * security page, which states — naming Sky, TNT, DAZN and YouTube TV
 * explicitly — that no NQ-FIN field accepts their credentials. That assertion
 * was wrong rather than the page. A vague "we never ask for provider passwords"
 * is materially weaker security guidance: naming the brands is precisely what
 * lets a member recognise a phishing page that imitates one, and the project's
 * own constraint names those four.
 *
 * So the rule is split, and both halves are stricter than the blanket ban was.
 * In the application there is no exception at all. In marketing the name must
 * sit in a negation, which the blanket rule never checked for.
 */
const APPLICATION_SOURCES = SOURCES.filter(
  (file) =>
    file.includes(`${path.sep}portal${path.sep}`) ||
    file.includes(`${path.sep}components${path.sep}`) ||
    file.includes(`${path.sep}lib${path.sep}`),
);

const NEGATIONS = /\b(no|never|not|without|refuses?|unsupported)\b/i;

/**
 * The individual pieces of copy in a file: string literals and JSX text nodes.
 *
 * Splitting the raw source into "sentences" does not work — JSX has no sentence
 * boundaries, so a whole component body arrives as one chunk and a genuine
 * denial elsewhere on the page silently excuses a bare mention anywhere else in
 * it. That is how the first version of this guard passed a deliberately
 * introduced "NQ-FIN partners with Sky and DAZN". The unit has to be the piece
 * of text a reader actually reads.
 */
function copyUnits(text: string): string[] {
  const units: string[] = [];
  for (const match of text.matchAll(/"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'/g)) {
    units.push(match[1] ?? match[2] ?? "");
  }
  for (const match of text.matchAll(/>([^<>{}]+)</g)) {
    units.push(match[1]!);
  }
  return units.filter((unit) => unit.trim().length > 0);
}

describe("no unsupported provider appears", () => {
  it.each(UNSUPPORTED_PROVIDERS)("the application never mentions %s at all", (provider) => {
    /* Not in a card, not in a disabled button, not in a tooltip. A greyed-out
       broadcaster inside the product reads as an integration in progress, and
       every one of these would need a signed agreement that does not exist. */
    const pattern = new RegExp(`\\b${provider.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`);
    const offenders = APPLICATION_SOURCES.filter((file) => pattern.test(rendered(file)));

    expect(offenders.map((f) => path.basename(f))).toEqual([]);
  });

  it.each(UNSUPPORTED_PROVIDERS)("marketing names %s only to deny a relationship", (provider) => {
    const pattern = new RegExp(`\\b${provider.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`);
    const bare: string[] = [];

    for (const file of SOURCES) {
      for (const unit of copyUnits(rendered(file))) {
        if (pattern.test(unit) && !NEGATIONS.test(unit)) {
          bare.push(`${path.basename(file)}: ${unit.trim().slice(0, 90)}`);
        }
      }
    }

    expect(bare).toEqual([]);
  });

  it("the provider list is rendered from the API and never from a local catalogue", () => {
    /* A hardcoded provider array is how a placeholder becomes a promise. */
    const providers = rendered(path.join(SRC, "app", "portal", "providers", "page.tsx"));

    expect(providers).toContain("api.providers()");
    expect(providers).not.toMatch(/const\s+PROVIDERS\s*[:=]/);
  });
});

describe("nothing asks for a broadcaster credential", () => {
  it("no input anywhere could collect a provider password", () => {
    /* Structural, not a review note. Collecting a broadcaster password would
       make NQ-FIN a credential store for accounts it does not own and turn one
       database compromise into thousands of compromised broadcaster accounts. */
    const offenders = SOURCES.filter((file) =>
      /(provider|broadcaster)[_A-Za-z]*[Pp]assword/.test(rendered(file)),
    );

    expect(offenders.map((f) => path.basename(f))).toEqual([]);
  });

  it("the only password fields belong to NQ-FIN's own sign-in", () => {
    /* Markup only. An earlier version scanned CSS too and tripped over the
       `input[type="password"]` selector in the stylesheet, which is a rule about
       how a field looks rather than a field. */
    const withPasswordInputs = SOURCES.filter(
      (file) => /\.tsx$/.test(file) && /type="password"/.test(rendered(file)),
    );

    for (const file of withPasswordInputs) {
      expect(file).toContain(`${path.sep}(auth)${path.sep}`);
    }
  });

  it("the sign-in page offers no broadcaster button", () => {
    /* Putting provider buttons on a sign-in page teaches members that entering
       a broadcaster credential into an NQ-FIN screen is normal, which is the
       habit that makes phishing work. */
    const layout = rendered(path.join(SRC, "app", "(auth)", "layout.tsx"));

    expect(layout).not.toMatch(/Continue with|Sign in with/);
  });
});
