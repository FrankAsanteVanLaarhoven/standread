import { expect, test } from "@playwright/test";

import { restartApi, signInAsVerifiedMember, rightsDecision } from "./harness";

/**
 * Sandbox provider linking, driven as a member drives it.
 *
 * Everything else in this repository checks one layer. This clicks the buttons.
 * The distinction matters here more than anywhere else in the product, because
 * the defect being closed was precisely that every layer worked and the path
 * did not exist: the endpoints were real, authorised and persisted, and nothing
 * in the interface could reach them.
 *
 * So these tests are deliberately not unit tests of the controls. They assert
 * that a person who signs in can finish, that what they finish survives a
 * restart of the backend, and that undoing it makes rights fail closed.
 */

test.describe("linking the sandbox provider", () => {
  test("connect, approve, and the entitlement is really there", async ({ page }, testInfo) => {
    const member = await signInAsVerifiedMember(page, testInfo);

    await page.goto("/portal/providers");
    await expect(page.getByRole("button", { name: "Connect sandbox provider" })).toBeVisible();

    await page.getByRole("button", { name: "Connect sandbox provider" }).click();

    // The consent step is NQ-FIN's own and must say so before anything exists.
    await expect(page).toHaveURL(/\/portal\/providers\/sandbox\/consent$/);
    await expect(page.locator(".kindline")).toHaveText("NQ-FIN sandbox provider");
    await expect(
      page.getByText("Development and product-verification environment"),
    ).toBeVisible();
    await expect(page.getByText("No broadcaster account or password is used")).toBeVisible();

    // Nothing has been created yet — approval is the act, not arrival.
    expect(await rightsDecision(page, member, "LIVE_VIEW")).toMatchObject({
      decision: "FALLBACK",
    });

    await page.getByRole("button", { name: "Approve and link" }).click();

    await expect(page).toHaveURL(/\/portal\/providers$/);
    await expect(page.getByText(/entitlement verified/i)).toBeVisible();

    // The entitlement is real, not a rendered state.
    await page.goto("/portal/rights");
    await expect(page.getByText("cmp_league")).toBeVisible();
  });

  test("the flow is consumed once, so the consent page cannot be replayed", async ({
    page,
  }, testInfo) => {
    /* Going back and approving again must not create a second connection. The
       single-use insert loses the race at the storage tier; this proves the
       product surfaces that rather than reporting a second success. */
    await signInAsVerifiedMember(page, testInfo);

    await page.goto("/portal/providers");
    await page.getByRole("button", { name: "Connect sandbox provider" }).click();
    await page.getByRole("button", { name: "Approve and link" }).click();
    await expect(page).toHaveURL(/\/portal\/providers$/);

    await page.goto("/portal/providers/sandbox/consent");

    await expect(page.getByText("No authorisation is in progress")).toBeVisible();
    await expect(page.getByRole("button", { name: "Approve and link" })).toHaveCount(0);
  });

  test("cancelling creates nothing", async ({ page }, testInfo) => {
    const member = await signInAsVerifiedMember(page, testInfo);

    await page.goto("/portal/providers");
    await page.getByRole("button", { name: "Connect sandbox provider" }).click();
    await page.getByRole("button", { name: "Cancel" }).click();

    await expect(page).toHaveURL(/\/portal\/providers$/);
    await expect(page.getByRole("button", { name: "Connect sandbox provider" })).toBeVisible();
    expect(await rightsDecision(page, member, "LIVE_VIEW")).toMatchObject({
      decision: "FALLBACK",
    });

    // And the discarded flow cannot be resumed by returning to the page.
    await page.goto("/portal/providers/sandbox/consent");
    await expect(page.getByText("No authorisation is in progress")).toBeVisible();
  });

  test("the consent page never exposes the flow secret", async ({ page }, testInfo) => {
    /* State and nonce bind the callback to this member. Anything that printed
       them into the markup would let whoever read the page complete the link. */
    await signInAsVerifiedMember(page, testInfo);

    await page.goto("/portal/providers");
    await page.getByRole("button", { name: "Connect sandbox provider" }).click();

    const html = await page.content();
    expect(html).not.toContain("X-NQFIN-Auth-State");
    expect(html).not.toContain("X-NQFIN-Auth-Nonce");
    // The flow cookie must not be readable by script.
    const readable = await page.evaluate(() => document.cookie);
    expect(readable).not.toContain("nqfin_provider_flow");
    // And the URL must not carry it either.
    expect(page.url()).not.toMatch(/state=|nonce=/);
  });

  test("no field on the consent page could take a credential", async ({ page }, testInfo) => {
    await signInAsVerifiedMember(page, testInfo);
    await page.goto("/portal/providers");
    await page.getByRole("button", { name: "Connect sandbox provider" }).click();

    expect(await page.locator('input[type="password"]').count()).toBe(0);
    // No field a member could type into. The page does carry Next's hidden
    // server-action fields, which are form plumbing and cannot accept input —
    // so the assertion is about what is reachable, not about the element count.
    expect(await page.locator("input:not([type=hidden])").count()).toBe(0);
    expect(await page.locator("textarea, select").count()).toBe(0);
    for (const name of ["Sky", "DAZN", "TNT", "ESPN"]) {
      await expect(page.getByText(new RegExp(`\\b${name}\\b`))).toHaveCount(0);
    }
  });
});

test.describe("what survives", () => {
  test("a reload preserves the linked state", async ({ page }, testInfo) => {
    await signInAsVerifiedMember(page, testInfo);
    await page.goto("/portal/providers");
    await page.getByRole("button", { name: "Connect sandbox provider" }).click();
    await page.getByRole("button", { name: "Approve and link" }).click();
    await expect(page.getByText(/entitlement verified/i)).toBeVisible();

    await page.reload();

    await expect(page.getByText(/entitlement verified/i)).toBeVisible();
  });

  test("restarting the backend preserves the connection and the entitlement", async ({
    page,
  }, testInfo) => {
    /* The point of durable persistence, checked the only way that means
       anything: kill the process and look again. */
    const member = await signInAsVerifiedMember(page, testInfo);
    await page.goto("/portal/providers");
    await page.getByRole("button", { name: "Connect sandbox provider" }).click();
    await page.getByRole("button", { name: "Approve and link" }).click();
    await expect(page.getByText(/entitlement verified/i)).toBeVisible();

    await restartApi(testInfo);

    await page.goto("/portal/providers");
    await expect(page.getByText(/entitlement verified/i)).toBeVisible();
    await page.goto("/portal/rights");
    await expect(page.getByText("cmp_league")).toBeVisible();

    // The decision is consistent across the restart, not merely present.
    expect(await rightsDecision(page, member, "LIVE_VIEW")).toMatchObject({
      mode: "METADATA_ONLY",
    });
  });
});

test.describe("disconnecting", () => {
  test("revokes the entitlement and rights fail closed", async ({ page }, testInfo) => {
    const member = await signInAsVerifiedMember(page, testInfo);
    await page.goto("/portal/providers");
    await page.getByRole("button", { name: "Connect sandbox provider" }).click();
    await page.getByRole("button", { name: "Approve and link" }).click();
    await expect(page.getByText(/entitlement verified/i)).toBeVisible();

    await page.getByRole("button", { name: "Disconnect" }).click();
    await expect(page.getByText(/rights decisions fail closed immediately/i)).toBeVisible();
    await page.getByRole("button", { name: "Confirm" }).click();

    await expect(page.getByRole("button", { name: "Connect sandbox provider" })).toBeVisible();

    const after = await rightsDecision(page, member, "LIVE_VIEW");
    expect(after.decision).toBe("FALLBACK");
    expect(after.reason_codes).toContain("NO_APPLICABLE_VIDEO_ENTITLEMENT");
  });

  test("disconnect can be backed out of without revoking anything", async ({ page }, testInfo) => {
    await signInAsVerifiedMember(page, testInfo);
    await page.goto("/portal/providers");
    await page.getByRole("button", { name: "Connect sandbox provider" }).click();
    await page.getByRole("button", { name: "Approve and link" }).click();

    await page.getByRole("button", { name: "Disconnect" }).click();
    await page.getByRole("button", { name: "Cancel" }).click();

    await expect(page.getByText(/entitlement verified/i)).toBeVisible();
  });
});
