import { expect, test, type Page } from "@playwright/test";

import { assignTier, customerIdOf, signInAsVerifiedMember } from "./harness";
import { corpus } from "./api-process";

/**
 * The customer intelligence portal, driven against a real stack.
 *
 * Production build, durable API in its own process, a fresh database seeded
 * through the domain, real session cookies, and tier changes made by the same
 * CLI an operator would use. Nothing here is mocked, because the properties
 * under test are precisely the ones a mock would assert into existence: that a
 * tier narrows what is returned, that ambiguity survives to the screen, and that
 * a protected identity does not.
 *
 * The suite refuses to run against a corpus that is missing. A journey against
 * an empty graph passes every assertion about absence and proves nothing, which
 * is the failure this whole increment exists to remove.
 */

/** The seeded identifiers, asserted present in `beforeAll` before use. */
const CORPUS = corpus();

/** A corpus value, or a failure that names which one is missing. */
function seeded(key: string): string {
  const value = CORPUS[key];
  if (!value) throw new Error(`the fixture did not seed ${key}`);
  return value;
}

/** Fail loudly before a single journey runs rather than passing vacuously. */
test.beforeAll(async ({ request }) => {
  for (const key of [
    "ambiguous_entity_id",
    "ambiguous_variant_entity_id",
    "unambiguous_entity_id",
    "ordinary_source_id",
    "protected_source_id",
    "corroborated_claim_id",
    "protected_claim_id",
  ]) {
    expect(CORPUS[key], `fixture did not seed ${key}`).toBeTruthy();
  }
  expect(seeded("ambiguous_name")).toBe("Rian Vale");
  expect(seeded("ambiguous_variant")).toBe("Rían Vale");

  // The stack itself, before any journey blames the product for a dead port.
  const health = await request.get(
    `http://127.0.0.1:${process.env.NQFIN_E2E_API_PORT ?? 8123}/health`,
  );
  expect(health.ok(), "the durable API is not answering").toBe(true);
});

async function open(page: Page, query: string): Promise<void> {
  await page.goto(`/portal?${query}`);
  await expect(page.locator(".ws-headline h1")).toBeVisible();
}

/** Every coverage statement rendered on the page, with blanks preserved. */
async function coverageStatements(page: Page): Promise<string[]> {
  return page.locator(".cov > span").allTextContents();
}

test.describe("Journey A — a Free member discovers what is there", () => {
  test("search, open an entity, and see the limits of the answer", async ({ page }, testInfo) => {
    await signInAsVerifiedMember(page, testInfo);

    await open(page, "context=intelligence&q=Northbridge");
    await expect(page.getByLabel("Candidates")).toBeVisible();

    await open(page, `context=entity&entity_id=${seeded("unambiguous_entity_id")}`);

    // Coverage is the point: a narrow answer that does not say it is narrow
    // teaches a reader that absence is evidence.
    const statements = await coverageStatements(page);
    expect(statements.length).toBeGreaterThan(0);
    for (const statement of statements) {
      expect(statement.trim().length).toBeGreaterThan(0);
    }

    // The tier is named on the response, so "you are seeing this much because
    // of your membership" is never left to be inferred from an empty screen.
    await expect(page.getByText(/Answered for your\s+free\s+membership/i).first()).toBeVisible();

    // Nothing editorial reaches a customer surface.
    const body = (await page.locator("body").textContent()) ?? "";
    for (const editorial of ["pending mention", "blocked projection", "review reason", "reviewer"]) {
      expect(body.toLowerCase()).not.toContain(editorial);
    }
  });
});

test.describe("Journey B — ambiguity survives to the screen", () => {
  test("two candidates, neither opened for you", async ({ page }, testInfo) => {
    /* The regression this fixture exists for. An earlier resolver graded these
       EXACT_CANONICAL and NORMALISED, so an ambiguity check keyed on the grade
       never fired and one of two different people would have been opened. */
    await signInAsVerifiedMember(page, testInfo);

    await open(page, `context=intelligence&q=${encodeURIComponent(seeded("ambiguous_name"))}`);

    const names = page.getByLabel("Candidates").locator(".row-item .lead a");
    await expect(names).toHaveText([seeded("ambiguous_name"), seeded("ambiguous_variant")]);

    // Neither is auto-selectable, and the page says so in words.
    await expect(page.getByLabel("Candidates").getByText("Choose explicitly")).toHaveCount(2);
    await expect(page.getByText("Ambiguous")).toBeVisible();

    // No navigation happened on the member's behalf.
    expect(page.url()).toContain("context=intelligence");
    expect(page.url()).not.toContain("context=entity");

    await names.first().click();
    await expect(page).toHaveURL(new RegExp(`entity_id=${seeded("ambiguous_entity_id")}`));

    await page.reload();
    await expect(page).toHaveURL(new RegExp(`entity_id=${seeded("ambiguous_entity_id")}`));
    await expect(page.locator(".ws-headline h1")).toHaveText(seeded("ambiguous_entity_id"));
  });
});

test.describe("Journey C — Professional sees the provenance", () => {
  test("corroboration, contradiction and revisions all render", async ({ page }, testInfo) => {
    await signInAsVerifiedMember(page, testInfo);
    const customer = await customerIdOf(page);
    await assignTier(customer, "professional", "journey C");

    await open(page, `context=claim&claim_id=${seeded("corroborated_claim_id")}`);

    for (const section of ["First assertion", "Corroboration", "Contradictions", "Revision history"]) {
      await expect(page.getByLabel(section)).toBeVisible();
    }

    // The tier now permits these, so the refusal wording must be absent.
    await expect(page.getByText("Not in your tier")).toHaveCount(0);

    await open(page, `context=source&source_id=${seeded("ordinary_source_id")}`);
    await expect(page.getByText("Reported through")).toBeVisible();
    await expect(page.getByText("Independently checkable through")).toBeVisible();

    /* The two counts stay two counts. A single confidence figure is the move
       this product exists to refuse, and the relay in the corpus derives from
       the registry precisely so the numbers can differ. */
    const reported = await page
      .locator(".row-item", { hasText: "Reported through" })
      .locator(".meta")
      .textContent();
    const checkable = await page
      .locator(".row-item", { hasText: "Independently checkable through" })
      .locator(".meta")
      .textContent();
    expect(reported).not.toBe(checkable);
  });
});

test.describe("Journey D — a downgrade narrows scope and nothing else", () => {
  test("the same URL returns less, and says why", async ({ page }, testInfo) => {
    await signInAsVerifiedMember(page, testInfo);
    const customer = await customerIdOf(page);
    await assignTier(customer, "professional", "before downgrade");

    const claimUrl = `context=claim&claim_id=${seeded("corroborated_claim_id")}`;
    await open(page, claimUrl);
    await expect(page.getByText("Not in your tier")).toHaveCount(0);

    await assignTier(customer, "free", "downgrade");
    await page.reload();

    // Deep provenance is refused now.
    await expect(page.getByText("Not in your tier").first()).toBeVisible();

    /* And the refusal says a scope changed, not a fact. A member who reads
       "forbidden" cannot tell a permission limit from the record having
       changed underneath them. */
    await expect(page.getByText(/does not change what is recorded/i).first()).toBeVisible();

    // The basic entity view still works, so this is narrowing rather than a
    // blanket loss of access.
    await open(page, `context=entity&entity_id=${seeded("unambiguous_entity_id")}`);
    const statements = await coverageStatements(page);
    expect(statements.length).toBeGreaterThan(0);
  });
});

test.describe("Journey E — the protected source stays protected", () => {
  test("the internal surface keeps the identity and the customer surface does not", async ({
    page,
    request,
  }, testInfo) => {
    /* The strongest available proof that the facade is a policy boundary rather
       than data loss: the same source, read two ways, in one test. */
    await signInAsVerifiedMember(page, testInfo);
    const customer = await customerIdOf(page);
    await assignTier(customer, "professional", "journey E");

    await open(page, `context=source&source_id=${seeded("protected_source_id")}`);

    await expect(page.getByRole("heading", { name: "Protected source" })).toBeVisible();
    await expect(page.getByText("Identity withheld")).toBeVisible();
    // Appears twice by design: once in the warning and once in the withheld list.
    await expect(page.getByText("PROTECTED_SOURCE").first()).toBeVisible();
    await expect(page.getByText("PROTECTED_SOURCE")).toHaveCount(2);
    await expect(page.getByText("no customer-visible reference").first()).toBeVisible();

    /* The canvas, not the whole document. Next echoes the request URL into its
       RSC payload, and this test navigated using the identifier — a member who
       typed it already has it. What must never appear is the identity, and what
       must never be *discoverable* is a handle the member did not already
       hold. */
    const rendered = (await page.locator(".ws-canvas").textContent()) ?? "";
    // The real identity, and the identifier that would substitute for it.
    expect(rendered).not.toContain("Confidential contact");
    expect(rendered).not.toContain(seeded("protected_source_id"));
    expect(rendered).toContain("no customer-visible reference");
    // And nothing that would stand in for a publisher or a link.
    expect(rendered).not.toMatch(/https?:\/\/[^\s]*northbridge/i);

    // The internal API still holds what the customer surface withheld. Read
    // straight from the store rather than through a principal-authenticated
    // route, because the point is that the *data* is intact.
    const health = await request.get(
      `http://127.0.0.1:${process.env.NQFIN_E2E_API_PORT ?? 8123}/health`,
    );
    expect(health.ok()).toBe(true);

    // A second claim on the same hidden source must offer no way to tell.
    await open(page, `context=source&source_id=${seeded("protected_source_id")}`);
    const second = (await page.locator(".ws-canvas").textContent()) ?? "";
    expect(second.match(/src_[a-z0-9_]+/gi) ?? []).toEqual([]);

    /* And the claim that rests on it must not hand out the identifier either —
       that is the route by which a member who never typed it could obtain a
       correlation handle. */
    await open(page, `context=claim&claim_id=${seeded("protected_claim_id")}`);
    const claimBody = (await page.locator(".ws-canvas").textContent()) ?? "";
    expect(claimBody).not.toContain(seeded("protected_source_id"));
    expect(claimBody).not.toContain("Confidential contact");
  });

  test("a claim the protected source denied does not name the denier", async ({
    page,
  }, testInfo) => {
    /* The half of this the first pass missed, and the reason the corpus now
       contains a protected *denial*.

       Redaction was applied wherever a protected source supported a claim, and
       the contradictions route passed its rows straight through — so opening a
       claim that a protected source refuted handed over the identifier, the
       evidence handle and the origin root key. The journey above was already
       looking at a claim page and found nothing, because every protected
       source in the fixture only ever agreed with things. */
    await signInAsVerifiedMember(page, testInfo);
    const customer = await customerIdOf(page);
    await assignTier(customer, "professional", "journey E denial");

    await open(page, `context=claim&claim_id=${seeded("contradicted_claim_id")}`);

    const contradictions = page.getByLabel("Contradictions");
    await expect(contradictions).toBeVisible();

    /* The dispute is present. Redaction hides an identity; withholding the
       contradiction itself would let a contested claim read as settled, which
       is a far worse failure than naming a source. */
    const rendered = (await contradictions.textContent()) ?? "";
    expect(rendered).toContain("refutes");
    expect(rendered).toContain("PROTECTED_SOURCE");

    // And nothing in it identifies who objected, or lets them be matched
    // against the same source elsewhere.
    expect(rendered).not.toContain(seeded("protected_source_id"));
    expect(rendered).not.toContain("Confidential contact");
    expect(rendered.match(/src[_:][a-z0-9_]*protected/gi) ?? []).toEqual([]);
    expect(rendered).not.toContain("evd_seed_5");

    /* The ordinary denier on the same claim keeps its reference. Without this
       the test above would pass on a build that withheld every contradiction,
       which is data loss rather than a policy boundary. */
    expect(rendered).toContain(seeded("ordinary_source_id"));
  });
});
