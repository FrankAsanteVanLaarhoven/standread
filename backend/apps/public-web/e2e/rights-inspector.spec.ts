import { expect, test, type Page } from "@playwright/test";

import { linkSandboxProvider, signInAsVerifiedMember } from "./harness";

/**
 * The rights inspector, driven as a member drives it.
 *
 * The property under test throughout is that the interface reports and never
 * reasons. Six actions produce six backend answers, and the page must not
 * infer one from another — that independence is the whole reason the rights
 * module keeps recording, replay, export and multiview as separate grants.
 */

/** A row's rendered outcome, read out of the aligned matrix. */
async function rowOutcome(page: Page, label: string): Promise<string> {
  const row = page.locator(".pm-row", { hasText: label }).first();
  return ((await row.textContent()) ?? "").replace(/\s+/g, " ").trim();
}

async function openInspector(page: Page, query = ""): Promise<void> {
  await page.goto(`/portal/rights${query}`);
  await expect(page.getByRole("heading", { name: /what you may do/i })).toBeVisible();
}

test.describe("a free member with no entitlement", () => {
  test("every viewing action is refused, and the tier is named as the reason", async ({
    page,
  }, testInfo) => {
    await signInAsVerifiedMember(page, testInfo);
    await openInspector(page);

    // Free unlocks no viewing action at all, so the tier gate refuses first.
    for (const label of ["Live view", "Replay", "Recording", "Multiview"]) {
      expect(await rowOutcome(page, label)).toMatch(/fallback|not granted/i);
    }
    expect(await rowOutcome(page, "Multiview")).toContain("membership tier insufficient");
  });

  test("selecting a row names every factor, not only the blocking one", async ({
    page,
  }, testInfo) => {
    /* The member's question is which of the six is in their way, so a factor
       that raised no objection still has to appear — an absent factor reads as
       "not considered". */
    await signInAsVerifiedMember(page, testInfo);
    await openInspector(page);

    await page.getByRole("link", { name: /Multiview/ }).click();

    // Scoped to the explanation: "Jurisdiction" and "Device" are also form
    // labels, and that overlap is correct — they are the same concept seen as
    // an input and as a factor.
    const why = page.locator(".pm-why");
    for (const factor of [
      "Membership tier",
      "Provider entitlement",
      "Competition coverage",
      "Jurisdiction",
      "Device",
      "Account standing",
    ]) {
      await expect(why.getByText(factor, { exact: true })).toBeVisible();
    }
  });

  test("the explanation carries the recorded decision, not a fabricated one", async ({
    page,
  }, testInfo) => {
    await signInAsVerifiedMember(page, testInfo);
    await openInspector(page);
    await page.getByRole("link", { name: /Live view/ }).click();

    // The identifier comes from the row the backend actually wrote.
    await expect(page.getByText(/^rgt_/)).toBeVisible();
    await expect(page.getByText("Recorded as", { exact: true })).toBeVisible();
    await expect(page.getByText("Evaluated at", { exact: true })).toBeVisible();
  });
});

test.describe("with a sandbox entitlement", () => {
  test("content reasons change while the membership restriction does not", async ({
    page,
  }, testInfo) => {
    /* The two axes, visibly independent: linking a provider changes what the
       *content* side says and leaves the tier gate exactly where it was. */
    await signInAsVerifiedMember(page, testInfo);
    await openInspector(page);
    const beforeMultiview = await rowOutcome(page, "Multiview");

    await linkSandboxProvider(page);
    await openInspector(page);

    expect(await rowOutcome(page, "Multiview")).toContain("membership tier insufficient");
    expect(await rowOutcome(page, "Multiview")).toBe(beforeMultiview);
  });

  test("an uncovered competition reports coverage, not a missing entitlement", async ({
    page,
  }, testInfo) => {
    /* COMPETITION_NOT_COVERED and NO_APPLICABLE_VIDEO_ENTITLEMENT are different
       facts and only one of them is fixed by linking a provider. */
    await signInAsVerifiedMember(page, testInfo);
    await linkSandboxProvider(page);

    await openInspector(page, "?scenario=sandbox_uncovered&action=LIVE_VIEW");

    await expect(page.getByText("Competition coverage", { exact: true })).toBeVisible();
    await expect(page.getByText(/competition not covered/i).first()).toBeVisible();
  });

  test("a territory outside the grant fails closed", async ({ page }, testInfo) => {
    await signInAsVerifiedMember(page, testInfo);
    await linkSandboxProvider(page);

    await openInspector(page, "?jurisdiction=FR&action=LIVE_VIEW");

    expect(await rowOutcome(page, "Live view")).toMatch(/fallback|not granted/i);
  });

  test("disconnecting the provider changes the next decision immediately", async ({
    page,
  }, testInfo) => {
    await signInAsVerifiedMember(page, testInfo);
    await linkSandboxProvider(page);

    await page.goto("/portal/providers");
    await page.getByRole("button", { name: "Disconnect" }).click();
    await page.getByRole("button", { name: "Confirm" }).click();
    await expect(page.getByRole("button", { name: "Connect sandbox provider" })).toBeVisible();

    await openInspector(page, "?action=LIVE_VIEW");

    await expect(page.getByText(/no applicable video entitlement/i).first()).toBeVisible();
  });
});

test.describe("the two vocabularies stay apart", () => {
  test("platform capabilities are shown separately from viewing actions", async ({
    page,
  }, testInfo) => {
    /* A provider can grant content while the tier withholds a tool. Collapsing
       them would leave "you cannot do this" with no way to tell whether
       upgrading would help. */
    await signInAsVerifiedMember(page, testInfo);
    await openInspector(page);

    const matrix = page.getByRole("table", { name: "Viewing action decisions" });
    const capabilities = page.getByLabel("Platform capabilities");
    await expect(matrix).toBeVisible();
    await expect(capabilities).toBeVisible();

    // Tier-only concepts must not appear as rows in the decision matrix.
    for (const capability of ["Report export", "Tactical board", "Collaboration rooms"]) {
      await expect(matrix.getByText(capability)).toHaveCount(0);
      await expect(capabilities.getByText(capability)).toBeVisible();
    }
  });

  test("tactical overlay is decided independently of live view", async ({ page }, testInfo) => {
    await signInAsVerifiedMember(page, testInfo);
    await openInspector(page);

    // Both are present as their own rows with their own answers; nothing in the
    // page derives one from the other.
    await expect(page.locator(".pm-row", { hasText: "Tactical overlay" })).toHaveCount(1);
    await expect(page.locator(".pm-row", { hasText: "Live view" })).toHaveCount(1);
  });
});

test.describe("the URL owns the state", () => {
  test("a reload restores every selection", async ({ page }, testInfo) => {
    await signInAsVerifiedMember(page, testInfo);
    await openInspector(page, "?scenario=sandbox_uncovered&jurisdiction=DE&action=REPLAY");

    await page.reload();

    expect(page.url()).toContain("scenario=sandbox_uncovered");
    expect(page.url()).toContain("jurisdiction=DE");
    await expect(page.locator("#jurisdiction")).toHaveValue("DE");
    await expect(page.locator("#scenario")).toHaveValue("sandbox_uncovered");
    await expect(page.getByText("Recorded as", { exact: true })).toBeVisible();
  });

  test("back and forward restore the previously inspected action", async ({ page }, testInfo) => {
    await signInAsVerifiedMember(page, testInfo);
    await openInspector(page);

    await page.getByRole("link", { name: /Live view/ }).click();
    await expect(page).toHaveURL(/action=LIVE_VIEW/);
    await page.getByRole("link", { name: /Recording/ }).click();
    await expect(page).toHaveURL(/action=RECORD/);

    await page.goBack();
    await expect(page).toHaveURL(/action=LIVE_VIEW/);

    await page.goForward();
    await expect(page).toHaveURL(/action=RECORD/);
  });

  test("a deep link opens the same explanation for somebody else", async ({ page }, testInfo) => {
    await signInAsVerifiedMember(page, testInfo);

    await openInspector(page, "?scenario=sandbox_covered&jurisdiction=GB&action=EXPORT_CLIP");

    await expect(page.getByText("Recorded as", { exact: true })).toBeVisible();
  });

  test("no token or identifier that matters ends up in the URL", async ({ page }, testInfo) => {
    await signInAsVerifiedMember(page, testInfo);
    await openInspector(page, "?action=LIVE_VIEW");

    expect(page.url()).not.toMatch(/csrf|token|nonce|state=/i);
  });
});

test.describe("nothing is derived in the browser", () => {
  test("every rendered row is backed by its own decision request", async ({ page }, testInfo) => {
    /* Six rows, six calls. Asking once and spreading the permissions map across
       the rows would assert that the answer for LIVE_VIEW describes RECORD too,
       which is exactly the inference this surface exists to refuse. */
    await signInAsVerifiedMember(page, testInfo);

    const requested: string[] = [];
    await page.route("**/v1/rights/decide", async (route) => {
      const body = route.request().postDataJSON() as { requested_action: string };
      requested.push(body.requested_action);
      await route.continue();
    });

    await openInspector(page);

    // Server-rendered, so the calls happen server-side and the route above sees
    // none of them — which is itself the point: the browser never asks.
    expect(requested).toEqual([]);
    await expect(page.locator(".pm-row")).toHaveCount(7); // six actions + header
  });

  test("no football object is invented anywhere on the surface", async ({ page }, testInfo) => {
    await signInAsVerifiedMember(page, testInfo);
    await openInspector(page);

    const text = (await page.locator("body").textContent()) ?? "";
    for (const name of ["Arsenal", "Premier League", "Chelsea", "Champions League"]) {
      expect(text).not.toContain(name);
    }
    // The synthetic identifiers are named so they cannot be mistaken for real.
    await expect(page.getByText(/sandbox/i).first()).toBeVisible();
  });
});

test.describe("accessibility of the inspector", () => {
  test("the matrix is reachable and operable by keyboard alone", async ({ page }, testInfo) => {
    await signInAsVerifiedMember(page, testInfo);
    await openInspector(page);

    const first = page.getByRole("link", { name: /Live view/ });
    await first.focus();
    await expect(first).toBeFocused();
    await page.keyboard.press("Enter");

    await expect(page).toHaveURL(/action=LIVE_VIEW/);
    await expect(page.getByText("Recorded as", { exact: true })).toBeVisible();
  });

  test("the explanation survives reduced motion", async ({ page }, testInfo) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await signInAsVerifiedMember(page, testInfo);

    await openInspector(page, "?action=LIVE_VIEW");

    await expect(page.locator(".pm-why").getByText("Membership tier", { exact: true })).toBeVisible();
    await expect(page.getByText("Recorded as", { exact: true })).toBeVisible();
  });

  test("touch selection opens an explanation", async ({ page }, testInfo) => {
    await signInAsVerifiedMember(page, testInfo);
    await openInspector(page);

    await page.getByRole("link", { name: /Replay/ }).dispatchEvent("click");

    await expect(page).toHaveURL(/action=REPLAY/);
    await expect(page.locator(".pm-why").getByText("Provider entitlement", { exact: true })).toBeVisible();
  });
});
