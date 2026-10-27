import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";

import { pythonExecutable } from "./python";

import { corpus, databasePath, restartApi } from "./api-process";
import { assignTier, customerIdOf, signInAsVerifiedMember } from "./harness";

/** A seeded identifier, or a failure naming which one is missing. */
function seeded(key: string): string {
  const value = corpus()[key];
  if (!value) throw new Error(`the fixture did not seed ${key}`);
  return value;
}

/**
 * The four intelligence contexts, driven the way somebody drives them who
 * cannot use a pointer, or cannot see a colour.
 *
 * One property carries this file: **nothing load-bearing is expressed by a mode
 * of perception alone.** Ambiguity, redaction and tier scope are the three facts
 * a member is most likely to act wrongly on, and each is exactly the kind of
 * fact an interface is tempted to render as a tint on a badge. A caution colour
 * that says "choose explicitly" to a sighted reader says nothing at all to a
 * screen reader, and that reader then opens a complete, well-provenanced page
 * about the wrong person with nothing anywhere able to detect it — the failure
 * the whole search family exists to refuse. So each of the three is asserted as
 * text in the accessibility tree, reachable by keyboard, and still present with
 * animation switched off.
 *
 * These tests seed the graph, which is unusual enough to explain. The e2e API
 * starts from a freshly migrated store holding no entities, claims or sources,
 * so without seeding, search returns nothing and three of the four contexts
 * have nothing to open. An empty context still renders coverage and scope, so
 * it would satisfy a weaker reading of these assertions while proving nothing
 * about a populated one.
 */

const ROOT = path.resolve(__dirname, "..", "..", "..");

/* Identifiers are pinned so the seed is idempotent, and prefixed so they cannot
   collide with another spec's fixture in the shared store. Every name is
   visibly synthetic: this graph is written into the same database the rest of
   the suite reads, and a plausible footballer's name in it would be an invented
   fact about a real person sitting in a store nobody re-checks. */
const ENTITY_SOLO = "ent_a11y_solitary";
const ENTITY_TWIN_ONE = "ent_a11y_twinned_one";
const ENTITY_TWIN_TWO = "ent_a11y_twinned_two";
const CLAIM = "clm_a11y_original";
const PROTECTED_SOURCE = "src_a11y_protected";

/** A name recorded against two entities, so the resolver refuses to choose. */
const AMBIGUOUS_NAME = "Sandbox Twinned Subject";
/** A name recorded against exactly one, so the resolver does not have to. */
const SOLITARY_NAME = "Sandbox Solitary Subject";

const SEARCH_URL = `/portal?context=intelligence&q=${encodeURIComponent(AMBIGUOUS_NAME)}`;
const ENTITY_URL = `/portal?context=entity&entity_id=${ENTITY_TWIN_ONE}`;
const CLAIM_URL = `/portal?context=claim&claim_id=${CLAIM}`;
const SOURCE_URL = `/portal?context=source&source_id=${PROTECTED_SOURCE}`;

/**
 * The fixture graph, built through the domain and persisted the way the product
 * persists one.
 *
 * Deliberately not raw SQL. `ProvenanceGraph` and `EntityRegistry` are what
 * decide that two entities recorded under one name are ambiguous, and that a
 * source marked protected reaches a member with no reference at all; a fixture
 * that wrote rows directly would be a second implementation of those rules, and
 * these tests would keep passing while the real ones changed underneath.
 *
 * There is no HTTP path here for the same reason there is no test-only
 * endpoint: structured ingestion requires a `Principal`, which a customer
 * session cannot produce, and adding a door for a test would be adding a door.
 */
function seedScript(): string {
  const literal = (value: string): string => JSON.stringify(value);
  return `
import datetime as dt

from sqlalchemy import create_engine, event

from nqfin.domain.enums import (
    EvidenceKind,
    PublicationPermission,
    SourceDirectness,
    Stance,
    TruthStatus,
)
from nqfin.domain.graph import ProvenanceGraph
from nqfin.domain.ids import ClaimId, EvidenceId, SourceId
from nqfin.domain.models import Assertion, Claim, Evidence, Source
from nqfin.entities.models import Entity, EntityId, EntityKind
from nqfin.entities.registry import EntityRegistry
from nqfin.persistence.entity_store import dump_registry
from nqfin.persistence.store import dump_graph

T0 = dt.datetime(2026, 3, 1, 9, 0, tzinfo=dt.UTC)

graph = ProvenanceGraph()
wire = graph.add_source(
    Source(
        id=SourceId("src_a11y_open"),
        display_name="Sandbox wire desk",
        directness=SourceDirectness.INDIRECT,
        created_at=T0,
    )
)
# Protected, so the source context has a redaction to announce. The display
# name never leaves the graph: the customer projection replaces it wholesale
# rather than copying the profile and remembering to omit a field.
protected = graph.add_source(
    Source(
        id=SourceId(${literal(PROTECTED_SOURCE)}),
        display_name="a confidential sandbox contact",
        directness=SourceDirectness.DIRECT,
        protected=True,
        created_at=T0,
    )
)

reported = graph.add_evidence(
    Evidence(
        id=EvidenceId("evd_a11y_reported"),
        kind=EvidenceKind.PUBLISHED_REPORT,
        source_id=wire.id,
        summary="sandbox wire report",
        permission=PublicationPermission.PUBLISHABLE,
        obtained_at=T0,
        created_at=T0,
    )
)
briefed = graph.add_evidence(
    Evidence(
        id=EvidenceId("evd_a11y_briefed"),
        kind=EvidenceKind.BACKGROUND_BRIEFING,
        source_id=protected.id,
        summary="sandbox briefing from a protected source",
        permission=PublicationPermission.BACKGROUND_ONLY,
        obtained_at=T0,
        created_at=T0,
    )
)
disputing = graph.add_evidence(
    Evidence(
        id=EvidenceId("evd_a11y_disputing"),
        kind=EvidenceKind.PUBLISHED_REPORT,
        source_id=wire.id,
        summary="sandbox report disputing the first",
        permission=PublicationPermission.PUBLISHABLE,
        obtained_at=T0,
        created_at=T0,
    )
)

original = graph.add_claim(
    Claim(
        id=ClaimId(${literal(CLAIM)}),
        statement="a sandbox arrangement is recorded",
        status=TruthStatus.UNRESOLVED,
        created_at=T0,
    )
)
for evidence, stance in (
    (reported, Stance.SUPPORTS),
    (briefed, Stance.SUPPORTS),
    (disputing, Stance.REFUTES),
):
    graph.add_assertion(
        Assertion(claim_id=original.id, evidence_id=evidence.id, stance=stance, asserted_at=T0)
    )
# A correction, so the revision history has more than one node to render and
# the claim context shows a chain rather than a single state.
graph.supersede(
    original.id,
    Claim(
        id=ClaimId("clm_a11y_revised"),
        statement="a corrected sandbox arrangement is recorded",
        status=TruthStatus.UNRESOLVED,
        revision=2,
        created_at=T0,
    ),
    T0,
)

registry = EntityRegistry()
# One entity under a name nothing else answers to, and two under a name they
# share. The pair is what makes a search answer ambiguous: the resolver reports
# the collision instead of picking, and the interface has to say so.
for entity_id, name in (
    (${literal(ENTITY_SOLO)}, ${literal(SOLITARY_NAME)}),
    (${literal(ENTITY_TWIN_ONE)}, ${literal(AMBIGUOUS_NAME)}),
    (${literal(ENTITY_TWIN_TWO)}, ${literal(AMBIGUOUS_NAME)}),
):
    registry.add_entity(
        Entity(id=EntityId(entity_id), display_name=name, kind=EntityKind.PLAYER, created_at=T0)
    )

engine = create_engine("sqlite:///" + ${literal(databasePath())})


@event.listens_for(engine, "connect")
def _foreign_keys(dbapi_connection, _record):
    cursor = dbapi_connection.cursor()
    cursor.execute("PRAGMA foreign_keys=ON")
    cursor.close()


# Idempotent by primary key, so a re-run against a store already holding this
# fixture writes nothing rather than failing.
with engine.begin() as conn:
    dump_graph(graph, conn)
    dump_registry(registry, conn)
`;
}

test.beforeAll(async () => {
  execFileSync(pythonExecutable(), ["-c", seedScript()], {
    cwd: ROOT,
    encoding: "utf8",
    env: process.env,
  });

  /* The server reconstructs its graph and registry at startup and never inside
     a request — deliberately, because rebuilding mid-read would make an answer
     depend on read-time state. So a seed becomes visible only across a restart,
     and restarting is the honest way to make it visible rather than reaching
     for a cache the product does not have. */
  await restartApi();
});

/**
 * Signed in, on the tier that answers every context.
 *
 * Provenance, corroboration, contradictions, supersession and source history
 * are Professional capabilities. On Free the deep contexts are tier refusals,
 * and the accessibility of a refusal is a different property from the
 * accessibility of an answer — worth its own test, not worth conflating with
 * these.
 */
async function signInWithFullIntelligence(page: Page, testInfo: TestInfo): Promise<void> {
  await signInAsVerifiedMember(page, testInfo);
  await assignTier(await customerIdOf(page), "professional", "intelligence accessibility fixture");
}

/**
 * Reach an element by Tab alone, or fail.
 *
 * Never `locator.focus()`. Focusing programmatically proves an element can hold
 * focus, which is not the question — the question is whether a keyboard user
 * can get to it, and an element removed from the tab order passes the first
 * test while failing the second.
 */
async function tabUntilFocused(page: Page, target: Locator, limit = 40): Promise<void> {
  for (let step = 0; step < limit; step += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press("Tab");
  }
  throw new Error(`no keyboard path reached the element within ${limit} presses`);
}

interface ContextUnderTest {
  readonly name: string;
  readonly url: string;
  /**
   * Whether the response carries a coverage block.
   *
   * Search does not: `CustomerSearchOut` has no coverage field, and states the
   * categories the tier swept instead. That is the same statement in another
   * shape — what this answer did not look at — so it is asserted in its own
   * right rather than skipped.
   */
  readonly coverage: boolean;
  /**
   * Whether the facade returns any warnings for this context.
   *
   * Only search and source do. The relationship, claim, provenance and
   * contradiction families come back with an empty warnings tuple, so the
   * region is correctly absent there, and asserting one would be asserting a
   * fabrication rather than a property.
   */
  readonly warnings: boolean;
}

const CONTEXTS: readonly ContextUnderTest[] = [
  { name: "intelligence", url: SEARCH_URL, coverage: false, warnings: true },
  { name: "entity", url: ENTITY_URL, coverage: true, warnings: false },
  { name: "claim", url: CLAIM_URL, coverage: true, warnings: false },
  { name: "source", url: SOURCE_URL, coverage: true, warnings: true },
];

test.describe("driven by keyboard alone", () => {
  test("a member can search, read the candidates and open one without a pointer", async ({
    page,
  }, testInfo) => {
    await signInWithFullIntelligence(page, testInfo);
    await page.goto("/portal?context=intelligence");

    // Tabbed to, typed into, submitted with Enter. Nothing in this test clicks,
    // so anything that works only because a pointer was available fails here.
    const field = page.getByLabel("Name");
    await tabUntilFocused(page, field);
    await page.keyboard.type(AMBIGUOUS_NAME);
    await page.keyboard.press("Enter");

    await page.waitForURL(/context=intelligence&q=Sandbox/);
    const candidates = page.getByLabel("Candidates");
    const first = candidates.getByRole("link").first();
    await expect(first).toBeVisible();
    const destination = await first.getAttribute("href");

    await tabUntilFocused(page, first);
    await page.keyboard.press("Enter");
    await page.waitForURL(/context=entity/);

    // The link the keyboard reached is the one that opened. Matching the URL
    // pattern alone would also pass if Tab had landed on a different candidate,
    // which is the bug this test is here to catch.
    expect(page.url()).toContain(destination!);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^ent_a11y_twinned_/);
  });

  test("opening and closing the command surface returns focus to where it was", async ({
    page,
  }, testInfo) => {
    /* Without restoration, a member who opened the surface from the search
       field lands back at the top of the document and has to tab through the
       whole workspace to reach the control they were already on. */
    await signInWithFullIntelligence(page, testInfo);
    await page.goto(SEARCH_URL);

    const field = page.getByLabel("Name");
    await tabUntilFocused(page, field);

    await page.keyboard.press("ControlOrMeta+k");
    const surface = page.getByRole("dialog", { name: "Command surface" });
    await expect(surface).toBeVisible();
    await expect(surface.getByRole("searchbox", { name: "Search the workspace" })).toBeFocused();

    await page.keyboard.press("Escape");

    // Absent from the DOM rather than hidden. A hidden-but-present dialog is
    // still in the tab order and still read out.
    await expect(surface).toHaveCount(0);
    await expect(field).toBeFocused();
  });
});

test.describe("the facts that matter are said, not tinted", () => {
  test("a candidate that cannot be auto-selected says so in words", async ({ page }, testInfo) => {
    await signInWithFullIntelligence(page, testInfo);
    await page.goto(SEARCH_URL);

    const candidates = page.getByLabel("Candidates");
    await expect(candidates.getByRole("link")).toHaveCount(2);

    // One statement per candidate. A single note at the foot of the list would
    // leave somebody arrowing through the rows unable to tell which of them the
    // refusal applies to.
    await expect(candidates.getByText("Choose explicitly", { exact: true })).toHaveCount(2);
    await expect(candidates.getByText("Unambiguous", { exact: true })).toHaveCount(0);

    /* Read out of the accessibility tree, not out of the DOM. The badge carries
       a caution colour too, and the snapshot is the difference between "a
       screen reader reads this" and "a sighted reader sees a tint". */
    const announced = await candidates.ariaSnapshot();
    expect(announced).toContain("Choose explicitly");
    expect(announced).toContain("Ambiguous");
  });

  test("the ambiguity explanation is a note region rather than loose prose", async ({
    page,
  }, testInfo) => {
    await signInWithFullIntelligence(page, testInfo);
    await page.goto(SEARCH_URL);

    const note = page.getByRole("note");
    await expect(note).toHaveCount(1);
    await expect(note).toContainText(/nothing has been opened for you/i);
    await expect(note).toContainText(/choose one deliberately/i);

    // And the warning the query layer raised about the collision is announced
    // in a live region, so it is not silent for somebody who never sees a list.
    const warning = page.getByRole("status").filter({ hasText: /match the query equally well/ });
    await expect(warning).toHaveCount(1);
  });

  test("an unambiguous candidate is labelled with different words, not a different colour", async ({
    page,
  }, testInfo) => {
    /* The other half of the two tests above. If both states rendered the same
       text and differed only in tone, those assertions would still pass and the
       distinction would be invisible to a screen reader. */
    await signInWithFullIntelligence(page, testInfo);
    await page.goto(`/portal?context=intelligence&q=${encodeURIComponent(SOLITARY_NAME)}`);

    const candidates = page.getByLabel("Candidates");
    await expect(candidates.getByText("Unambiguous", { exact: true })).toHaveCount(1);
    await expect(candidates.getByText("Choose explicitly", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("note")).toHaveCount(0);
  });

  test("the protected-source notice is announced rather than left to a colour", async ({
    page,
  }, testInfo) => {
    await signInWithFullIntelligence(page, testInfo);
    await page.goto(SOURCE_URL);

    /* A live region. Somebody who cannot see the rule down the left edge of the
       notice otherwise has no way to learn that what they are reading is
       deliberately incomplete — and the point of the notice is that the
       incompleteness is a promise being kept, not a gap in the data. */
    const notice = page.getByRole("status").filter({ hasText: "Identity withheld" });
    await expect(notice).toHaveCount(1);
    await expect(notice).toContainText("PROTECTED_SOURCE");

    // What was withheld is named, and no stand-in is offered in its place. A
    // stable pseudonym would let claims be correlated back to one hidden source.
    await expect(page.getByText(/Withheld: source_ref, display_label/)).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Protected source");
    await expect(
      page.getByLabel("Source profile").getByText("no customer-visible reference", { exact: true }),
    ).toBeVisible();
  });
});

test.describe("with animation switched off", () => {
  test("the reduced-motion preference actually cancels animation", async ({ page }, testInfo) => {
    /* The sibling test below asserts that content survives reduced motion, and
       it passes whether or not the CSS exists — verified by deleting the whole
       `prefers-reduced-motion` block and watching every check stay green. That
       is a test of markup, not of behaviour.

       This one reads the computed duration of an element that genuinely
       animates, so removing the override fails here. */
    await page.emulateMedia({ reducedMotion: "reduce" });
    await signInAsVerifiedMember(page, testInfo);
    await page.goto("/portal?context=intelligence");

    const animated = page.locator(".ws-canvas > *").first();
    await expect(animated).toBeVisible();

    const duration = await animated.evaluate(
      (node) => getComputedStyle(node).animationDuration,
    );

    // The context transition is 340ms normally; the override collapses it.
    const seconds = Number.parseFloat(duration);
    expect(Number.isNaN(seconds)).toBe(false);
    expect(seconds).toBeLessThan(0.01);
  });

  test("every context still states its coverage, its warnings and its scope", async ({
    page,
  }, testInfo) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await signInWithFullIntelligence(page, testInfo);

    for (const context of CONTEXTS) {
      await page.goto(context.url);

      if (context.coverage) {
        await expect(page.locator(".cov").first()).toBeVisible();
      } else {
        await expect(page.getByText(/Categories searched at this tier/)).toBeVisible();
      }

      // "You are seeing this much because of your membership" is never left for
      // a member to infer from a short screen, whatever the motion preference.
      await expect(page.getByText(/Answered for your .* membership/).first()).toBeVisible();

      if (context.warnings) {
        await expect(page.getByRole("status").first()).toBeVisible();
      } else {
        // Absent because the response carried none, which is a different fact
        // from a region that failed to render.
        await expect(page.getByRole("status")).toHaveCount(0);
      }
    }
  });
});

test.describe("coverage is announced, not merely present", () => {
  test("every coverage statement carries readable text", async ({ page }, testInfo) => {
    /* A blank coverage line is worse than none: it reads as "nothing is out of
       scope", the inverse of what it would be saying. Verified non-vacuous by
       emptying the statement and watching this fail — the sibling checks stayed
       green, because an empty element is still an element. */
    await signInAsVerifiedMember(page, testInfo);
    /* Professional, because a refused capability has no coverage to state and
       should not pretend otherwise — Free cannot open a source profile at all,
       so asserting coverage there would be asserting against a refusal. */
    await assignTier(await customerIdOf(page), "professional", "coverage announcement");

    for (const query of [
      `context=entity&entity_id=${seeded("unambiguous_entity_id")}`,
      `context=source&source_id=${seeded("ordinary_source_id")}`,
    ]) {
      await page.goto(`/portal?${query}`);
      const statements = await page.locator(".cov > span").allTextContents();

      expect(statements.length, `no coverage rendered for ${query}`).toBeGreaterThan(0);
      for (const statement of statements) {
        expect(statement.trim().length, `blank coverage on ${query}`).toBeGreaterThan(0);
      }
    }
  });
});

test.describe("nothing essential waits for a pointer", () => {
  test("every control in every context is visible and named without being hovered", async ({
    page,
  }, testInfo) => {
    await signInWithFullIntelligence(page, testInfo);

    for (const context of CONTEXTS) {
      await page.goto(context.url);
      const canvas = page.locator("main.ws-canvas");

      let inspected = 0;
      for (const role of ["link", "button"] as const) {
        const controls = canvas.getByRole(role);
        const count = await controls.count();
        for (let index = 0; index < count; index += 1) {
          const control = controls.nth(index);
          await expect(control).toBeVisible();
          // An empty accessible name is a control a screen reader announces as
          // "link", and nothing else.
          await expect(control).not.toHaveAccessibleName("");
          /* Transparency is the usual shape of a hover-revealed affordance and
             `toBeVisible` does not catch it: an element at zero opacity has
             layout, is hit-testable, and is invisible. */
          const opacity = await control.evaluate((el) => getComputedStyle(el).opacity);
          expect(opacity).not.toBe("0");
          inspected += 1;
        }
      }

      // The loops above pass vacuously over a canvas holding no controls, so
      // the count is asserted rather than assumed.
      expect(inspected, `the ${context.name} context exposed no controls`).toBeGreaterThan(0);
    }
  });
});
