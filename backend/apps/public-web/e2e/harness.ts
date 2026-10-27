import { execFileSync } from "node:child_process";
import path from "node:path";
import type { Page, TestInfo } from "@playwright/test";

import { pythonExecutable } from "./python";

import { databasePath, restartApi as restart } from "./api-process";

/**
 * What a browser test needs that a browser cannot do for itself.
 *
 * Creating a verified member is the awkward part. Verification tokens reach the
 * delivery adapter and nowhere else — that is deliberate, and it is why a real
 * transport had to be built — so a test cannot read one out of the product. It
 * seeds the digest the way signup would have, then spends the token through the
 * real endpoint, so everything after that point is the product's own path.
 *
 * All of it shells out to the repository's Python environment rather than
 * reimplementing hashing or schema knowledge in TypeScript. A second
 * implementation of "how a verification token is stored" would drift from the
 * first, and the test would keep passing while the product broke.
 */

const ROOT = path.resolve(__dirname, "..", "..", "..");

function python(script: string): string {
  return execFileSync(pythonExecutable(), ["-c", script], {
    cwd: ROOT,
    encoding: "utf8",
    env: process.env,
  }).trim();
}

export interface Member {
  email: string;
  password: string;
}

/** A fresh account per test, so no test depends on another's leftovers. */
function memberFor(testInfo: TestInfo): Member {
  const slug = `${testInfo.testId}`.replace(/[^a-z0-9]/gi, "").slice(0, 24);
  return { email: `e2e-${slug}@example.invalid`, password: "a-long-enough-passphrase" };
}

const API = `http://127.0.0.1:${process.env.NQFIN_E2E_API_PORT ?? 8123}`;

export async function signInAsVerifiedMember(page: Page, testInfo: TestInfo): Promise<Member> {
  const member = memberFor(testInfo);

  await fetch(`${API}/v1/customers/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...member, display_name: "E2E Member" }),
  });

  // Seed the verification digest exactly as signup does, then spend the token
  // through the real endpoint.
  const token = python(`
DB = ${JSON.stringify(databasePath())}
import sqlite3, secrets, hashlib, datetime as dt, os
tok = secrets.token_urlsafe(32)
now = dt.datetime.now(dt.UTC)
c = sqlite3.connect(DB)
cid = c.execute("select id from customer_accounts where email = ?", ["${member.email}"]).fetchone()[0]
c.execute(
    "insert into email_verifications (id, customer_id, token_hash, created_at, expires_at)"
    " values (?,?,?,?,?)",
    ("ev_" + secrets.token_hex(6), cid, hashlib.sha256(tok.encode()).hexdigest(),
     now.isoformat(sep=" "), (now + dt.timedelta(days=1)).isoformat(sep=" ")),
)
c.commit()
print(tok)
`);

  await fetch(`${API}/v1/customers/verify-email`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });

  // Sign in through the product, not around it.
  await page.goto("/login");
  await page.getByLabel("Email").fill(member.email);
  await page.getByLabel(/pass(word|phrase)/i).fill(member.password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await page.waitForURL(/\/portal/);

  return member;
}

/**
 * A rights decision, asked for as the member's own session.
 *
 * Deliberately read through the browser's session rather than a fresh fetch, so
 * the answer is the one this member would actually get — including whatever the
 * session and cookies contribute to it.
 */
export async function rightsDecision(
  page: Page,
  _member: Member,
  action: string,
  competition = "cmp_league",
): Promise<{ decision: string; mode: string; reason_codes: string[] }> {
  // Asked from Node with the browser's own session cookie, not from inside the
  // page. The API is a different origin from the web application, so a fetch in
  // the page would be a cross-origin request the browser blocks — and relaxing
  // CORS to make a test convenient would weaken the real thing.
  const jar = await page.context().cookies();
  const header = jar.map((c) => `${c.name}=${c.value}`).join("; ");

  const response = await fetch(`${API}/v1/rights/decide`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: header },
    body: JSON.stringify({
      fixture_id: "fix_e2e",
      competition_id: competition,
      jurisdiction: "GB",
      requested_action: action,
      // A request that opens a stream must name its device, or it cannot be
      // held to a device limit and the engine refuses it. The shipped page
      // always sends one; a helper that did not would be exercising a path no
      // client takes, which is the opposite of what this function claims.
      device_id: "e2e-device",
    }),
  });
  return (await response.json()) as { decision: string; mode: string; reason_codes: string[] };
}

/** Stop and start the API against the same store, to prove what survives. */
export async function restartApi(_testInfo: TestInfo): Promise<void> {
  await restart();
}

/** Link the sandbox provider through the real consent flow. */
export async function linkSandboxProvider(page: Page): Promise<void> {
  await page.goto("/portal/providers");
  await page.getByRole("button", { name: "Connect sandbox provider" }).click();
  await page.getByRole("button", { name: "Approve and link" }).click();
  await page.waitForURL(/\/portal\/providers$/);
}

/**
 * Assign a tier the only way a tier can be assigned: the admin CLI.
 *
 * Deliberately not an HTTP call. There is no route that assigns a tier, which
 * is the security design — a customer cannot upgrade themselves because there
 * is nothing to call. A test that reached for an endpoint here would be
 * testing a door the product does not have.
 */
export async function assignTier(customerId: string, tier: string, reason = "e2e fixture"): Promise<void> {
  execFileSync(
    pythonExecutable(),
    [
      "-m",
      "nqfin.admin.cli",
      "admin",
      "assign-tier",
      "--database-url",
      `sqlite:///${databasePath()}`,
      "--customer-id",
      customerId,
      "--tier",
      tier,
      "--reason",
      reason,
    ],
    { cwd: ROOT, encoding: "utf8", env: process.env },
  );
}

/** The account id for a signed-in member, read from the portal itself. */
export async function customerIdOf(page: Page): Promise<string> {
  await page.goto("/portal");
  const line = (await page.locator(".kindline").first().textContent()) ?? "";
  const match = line.match(/cus_[a-z0-9]+/i);
  if (!match) throw new Error(`no customer id on the space canvas: ${line}`);
  return match[0];
}
