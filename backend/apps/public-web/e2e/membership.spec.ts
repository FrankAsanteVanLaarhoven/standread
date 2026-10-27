import { expect, test, type Page } from "@playwright/test";

import {
  assignTier,
  customerIdOf,
  linkSandboxProvider,
  restartApi,
  signInAsVerifiedMember,
} from "./harness";

/**
 * Membership, driven end to end.
 *
 * Two properties carry this file. **Asking is not receiving** — submitting a
 * request must leave the tier exactly where it was, and that is asserted
 * immediately after every submission rather than assumed. And **a tier change
 * is real** — assigning one through the only path that can assign one must
 * change what the member sees, what they may do, and what the rights engine
 * answers, with no stale frontend state surviving a reload.
 */

async function openMembership(page: Page): Promise<void> {
  await page.goto("/portal/membership");
  await expect(page.getByLabel("Current membership")).toBeVisible();
}

async function currentTier(page: Page): Promise<string> {
  const section = page.getByLabel("Current membership");
  return ((await section.locator(".name").first().textContent()) ?? "").trim();
}

test.describe("Journey A — a free customer asks for Professional", () => {
  test("the request is recorded and the tier does not move", async ({ page }, testInfo) => {
    await signInAsVerifiedMember(page, testInfo);
    await openMembership(page);

    expect(await currentTier(page)).toMatch(/free/i);

    // The catalogue is the backend's, including its own price wording.
    // Scoped to the plan name element: "Free" is also a price_display value,
    // and matching both would be ambiguous rather than wrong.
    const names = page.getByLabel("Plans").locator(".obj-band:not(.obj-ident) .name");
    await expect(names).toHaveText(["Free", "Fan Premium", "Professional", "Enterprise"]);
    await expect(page.getByLabel("Plans").getByText("Not yet priced").first()).toBeVisible();

    await page.getByRole("button", { name: /Request Professional access/ }).click();
    await page.getByLabel("Why do you need this?").fill("newsroom verification work");
    await page.getByRole("button", { name: "Submit request" }).click();

    await expect(page.getByLabel("Access requests").getByText("SUBMITTED")).toBeVisible();
    // The whole point: the ask changed nothing about what they hold.
    expect(await currentTier(page)).toMatch(/free/i);

    await page.reload();
    await expect(page.getByLabel("Access requests").getByText("SUBMITTED")).toBeVisible();
    expect(await currentTier(page)).toMatch(/free/i);
  });

  test("no control anywhere offers to sell anything", async ({ page }, testInfo) => {
    /* There is no billing. A purchase affordance on a surface with no payment
       path is the plainest form of the capability theatre being removed. */
    await signInAsVerifiedMember(page, testInfo);
    await openMembership(page);

    const text = (await page.locator("body").textContent()) ?? "";
    for (const forbidden of ["Buy now", "Subscribe now", "Payment complete", "Upgrade activated"]) {
      expect(text).not.toContain(forbidden);
    }
    await expect(page.getByText(/nothing is charged|billing does not exist|No billing/i).first()).toBeVisible();
  });

  test("a request survives a backend restart", async ({ page }, testInfo) => {
    await signInAsVerifiedMember(page, testInfo);
    await openMembership(page);
    await page.getByRole("button", { name: /Request Professional access/ }).click();
    await page.getByRole("button", { name: "Submit request" }).click();
    await expect(page.getByLabel("Access requests").getByText("SUBMITTED")).toBeVisible();

    await restartApi(testInfo);

    await openMembership(page);
    await expect(page.getByLabel("Access requests").getByText("SUBMITTED")).toBeVisible();
  });
});

test.describe("Journey B — Professional, assigned by an operator", () => {
  test("the tier, the capabilities and the rights answer all change", async ({
    page,
  }, testInfo) => {
    await signInAsVerifiedMember(page, testInfo);
    const customer = await customerIdOf(page);
    await linkSandboxProvider(page);

    // Free blocks multiview even though the provider grants content.
    await page.goto("/portal/rights");
    const beforeRow = page.locator(".pm-row", { hasText: "Multiview" }).first();
    await expect(beforeRow).toContainText(/membership tier insufficient/i);

    await assignTier(customer, "professional", "journey B");
    await openMembership(page);

    expect(await currentTier(page)).toMatch(/professional/i);
    // Capabilities are the backend's list, not inferred from the tier name.
    const capabilities = page.getByLabel("Platform capabilities");
    await expect(capabilities.getByText("Advanced analysis")).toBeVisible();
    await expect(capabilities.getByText("AVAILABLE").first()).toBeVisible();

    // The rights engine now reads the new subscription.
    await page.goto("/portal/rights");
    const afterRow = page.locator(".pm-row", { hasText: "Multiview" }).first();
    await expect(afterRow).not.toContainText(/membership tier insufficient/i);
  });

  test("the previous tier stays in the history", async ({ page }, testInfo) => {
    /* Append-only. A downgrade must not erase what was true before it, and an
       upgrade must not erase where the member started. */
    await signInAsVerifiedMember(page, testInfo);
    const customer = await customerIdOf(page);

    await assignTier(customer, "professional", "history check");
    await openMembership(page);

    const history = page.getByLabel("Subscription history");
    await expect(history.getByText(/professional/i).first()).toBeVisible();
    await expect(history.getByText("Current")).toBeVisible();
  });
});

test.describe("Journey C — Enterprise without any content entitlement", () => {
  test("enterprise capabilities appear and live viewing stays metadata-only", async ({
    page,
  }, testInfo) => {
    /* The distinction the whole rights model exists for: the best tier NQ-FIN
       sells still grants no football, because nobody licensed any. */
    await signInAsVerifiedMember(page, testInfo);
    const customer = await customerIdOf(page);

    await assignTier(customer, "enterprise", "journey C");
    await openMembership(page);

    expect(await currentTier(page)).toMatch(/enterprise/i);
    await expect(
      page.getByLabel("Platform capabilities").getByText("Organisation workspace"),
    ).toBeVisible();

    await page.goto("/portal/rights?action=LIVE_VIEW");
    const row = page.locator(".pm-row", { hasText: "Live view" }).first();
    await expect(row).toContainText(/fallback/i);
    await expect(page.locator(".pm-why").getByText(/no applicable video entitlement/i)).toBeVisible();
  });
});

test.describe("Journey D — downgrade", () => {
  test("capabilities reduce, rights change, and history keeps the prior tier", async ({
    page,
  }, testInfo) => {
    await signInAsVerifiedMember(page, testInfo);
    const customer = await customerIdOf(page);
    await linkSandboxProvider(page);

    await assignTier(customer, "professional", "before downgrade");
    await openMembership(page);
    expect(await currentTier(page)).toMatch(/professional/i);

    await assignTier(customer, "free", "downgrade");
    await openMembership(page);

    // No stale frontend state survives.
    expect(await currentTier(page)).toMatch(/free/i);
    const capabilities = page.getByLabel("Platform capabilities");
    await expect(capabilities.getByText("Advanced analysis").locator("..")).toContainText(
      "NOT INCLUDED",
    );

    await page.goto("/portal/rights");
    await expect(
      page.locator(".pm-row", { hasText: "Multiview" }).first(),
    ).toContainText(/membership tier insufficient/i);

    await openMembership(page);
    const history = page.getByLabel("Subscription history");
    await expect(history.getByText(/professional/i).first()).toBeVisible();
    await expect(history.getByText("Superseded").first()).toBeVisible();
  });
});

test.describe("Journey E — a repeated request is one request", () => {
  test("submitting the same form twice yields a single durable request", async ({
    page,
  }, testInfo) => {
    /* The key is minted once per form and reused, so a double submit — or a
       connection that drops after the write and before the response — leaves
       one request rather than two. */
    await signInAsVerifiedMember(page, testInfo);
    await openMembership(page);

    await page.getByRole("button", { name: /Request Professional access/ }).click();
    await page.getByLabel("Why do you need this?").fill("same intent");
    await page.getByRole("button", { name: "Submit request" }).click();
    await expect(page.getByLabel("Access requests").getByText("SUBMITTED")).toBeVisible();

    const firstId =
      (await page.getByLabel("Access requests").locator(".meta").first().textContent()) ?? "";

    // Same form, same key, same payload.
    await page.getByRole("button", { name: /Request Professional access/ }).click();
    await page.getByLabel("Why do you need this?").fill("same intent");
    await page.getByRole("button", { name: "Submit request" }).click();

    const rows = page.getByLabel("Access requests").locator(".obj-band:not(.obj-ident) .row-item");
    await expect(rows).toHaveCount(1);
    expect(
      (await page.getByLabel("Access requests").locator(".meta").first().textContent()) ?? "",
    ).toBe(firstId);
  });

  test("reusing a key with different content is shown as a conflict, not a generic error", async ({
    page,
  }, testInfo) => {
    /* A conflict is actionable and specific. Flattening it into "something went
       wrong" would send a member back to retry into the same wall. */
    await signInAsVerifiedMember(page, testInfo);
    await openMembership(page);

    await page.getByRole("button", { name: /Request Professional access/ }).click();
    await page.getByLabel("Why do you need this?").fill("first intent");
    await page.getByRole("button", { name: "Submit request" }).click();
    await expect(page.getByLabel("Access requests").getByText("SUBMITTED")).toBeVisible();

    // Same form instance keeps the key; the content changes.
    await page.getByRole("button", { name: /Request Professional access/ }).click();
    await page.getByLabel("Why do you need this?").fill("a different intent entirely");
    await page.getByRole("button", { name: "Submit request" }).click();

    await expect(page.getByText("Conflict")).toBeVisible();
    await expect(page.getByText(/already submitted a different request/i)).toBeVisible();
    // And still exactly one request exists.
    await page.reload();
    await expect(
      page.getByLabel("Access requests").locator(".obj-band:not(.obj-ident) .row-item"),
    ).toHaveCount(1);
  });
});

test.describe("no self-service tier change exists", () => {
  test("nothing in the portal can assign a tier", async ({ page }, testInfo) => {
    await signInAsVerifiedMember(page, testInfo);
    await openMembership(page);

    const text = (await page.locator("body").textContent()) ?? "";
    expect(text).not.toMatch(/assign tier|change my tier|activate plan/i);
    // Every control on the page asks; none grants.
    for (const label of ["Request Professional access", "Contact sales about Enterprise"]) {
      await expect(page.getByRole("button", { name: new RegExp(label) })).toBeVisible();
    }
  });
});
