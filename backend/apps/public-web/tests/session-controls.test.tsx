import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RevokeSessionControl } from "@/components/workspace/SessionControls";

/**
 * Ending a session.
 *
 * The sessions context listed every session and offered no way to end one. That
 * made it a report rather than a control, and "what is signed in as me" is a
 * question asked mostly by people who want to act on the answer.
 *
 * What is tested here is the part that goes wrong: a control that renders only
 * its success path will eventually tell somebody a device was signed out when
 * the server refused. So all three outcomes — in flight, refused, done — are
 * asserted, and the refusal is asserted to carry the server's own reason rather
 * than a generic apology.
 */

const revoke = vi.fn();
const refresh = vi.fn();

vi.mock("@/lib/actions", () => ({
  revokeSessionAction: (...args: unknown[]) => revoke(...args),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh }),
}));

beforeEach(() => {
  revoke.mockReset();
  refresh.mockReset();
});

afterEach(cleanup);

function renderControl(overrides: Partial<Parameters<typeof RevokeSessionControl>[0]> = {}) {
  return render(
    <RevokeSessionControl
      sessionId="ses_1"
      csrf="csrf-token"
      isCurrent={false}
      label="Laptop"
      {...overrides}
    />,
  );
}

describe("the control asks before it acts", () => {
  it("does not revoke on the first press", () => {
    /* Ending a session is not undoable and can lock somebody out of the device
       they are holding. One press is not consent. */
    renderControl();

    fireEvent.click(screen.getByRole("button", { name: "Revoke" }));

    expect(revoke).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Confirm" })).toBeTruthy();
  });

  it("names the device it is about to sign out", () => {
    renderControl({ label: "Laptop" });

    fireEvent.click(screen.getByRole("button", { name: "Revoke" }));

    expect(screen.getByText(/End the session on Laptop\?/)).toBeTruthy();
  });

  it("warns differently when the device is the one in your hands", () => {
    /* A member who ends their own session and lands on the sign-in page without
       warning reads it as the product breaking. */
    renderControl({ isCurrent: true });

    expect(screen.getByRole("button", { name: "Sign out this device" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Sign out this device" }));
    expect(screen.getByText(/This is the device you are using/)).toBeTruthy();
  });

  it("can be backed out of without acting", () => {
    renderControl();

    fireEvent.click(screen.getByRole("button", { name: "Revoke" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(revoke).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Revoke" })).toBeTruthy();
  });
});

describe("confirming actually revokes", () => {
  it("sends the session id and the CSRF token the backend requires", async () => {
    revoke.mockResolvedValue({ ok: true, message: "Session revoked." });
    renderControl();

    fireEvent.click(screen.getByRole("button", { name: "Revoke" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));

    await waitFor(() => expect(revoke).toHaveBeenCalledWith("ses_1", "csrf-token"));
  });

  it("re-reads the list from the server rather than removing the row locally", async () => {
    /* The server is the authority on what is revoked. Dropping the row in the
       browser would let the interface show a device as signed out while the API
       still accepts its cookie. */
    revoke.mockResolvedValue({ ok: true, message: "Session revoked." });
    renderControl();

    fireEvent.click(screen.getByRole("button", { name: "Revoke" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));

    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });
});

describe("a refusal is shown as a refusal", () => {
  it("reports the server's own reason and does not claim success", async () => {
    revoke.mockResolvedValue({ ok: false, message: "That session is already revoked." });
    renderControl();

    fireEvent.click(screen.getByRole("button", { name: "Revoke" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));

    await waitFor(() => expect(screen.getByText("Not revoked")).toBeTruthy());
    expect(screen.getByText("That session is already revoked.")).toBeTruthy();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("never leaves the reason blank", async () => {
    /* A refusal with no reason reads as a fault in the product rather than a
       decision the server made. */
    revoke.mockResolvedValue({ ok: false });
    renderControl();

    fireEvent.click(screen.getByRole("button", { name: "Revoke" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));

    await waitFor(() => expect(screen.getByText(/The server refused this request\./)).toBeTruthy());
  });

  it("offers a way back after a refusal", async () => {
    revoke.mockResolvedValue({ ok: false, message: "Nope." });
    renderControl();

    fireEvent.click(screen.getByRole("button", { name: "Revoke" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(screen.getByText("Not revoked")).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(screen.getByRole("button", { name: "Revoke" })).toBeTruthy();
  });
});

describe("the in-flight state is visible", () => {
  it("marks itself busy while the server is deciding", async () => {
    let settle: (value: { ok: boolean }) => void = () => {};
    revoke.mockReturnValue(new Promise((resolve) => (settle = resolve)));
    renderControl();

    fireEvent.click(screen.getByRole("button", { name: "Revoke" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));

    await waitFor(() => {
      const busy = screen.getByRole("button", { name: "Revoking…" });
      expect(busy.getAttribute("aria-busy")).toBe("true");
      expect(busy.hasAttribute("disabled")).toBe(true);
    });

    settle({ ok: true });
  });
});
