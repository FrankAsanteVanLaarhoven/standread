import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  LinkSandboxControl,
  ManageSandboxControls,
} from "@/components/workspace/ProviderControls";
import { SANDBOX_PROVIDER } from "@/lib/providers";

/**
 * The provider controls.
 *
 * Each calls an endpoint that already worked and had no way to be reached. The
 * property that matters most is negative: **the link control must not report
 * success on its own.** Its predecessor did — it called `authorize`, discarded
 * the state and nonce, navigated nowhere, and returned "Authorisation started"
 * — which is a fabricated outcome for an operation that did not happen.
 *
 * Here, success is a redirect to the consent step and nothing else, so there is
 * no wording for this component to get wrong.
 */

const start = vi.fn();
const disconnect = vi.fn();
const refreshEntitlement = vi.fn();
const refresh = vi.fn();

vi.mock("@/lib/actions", () => ({
  startSandboxLinkAction: (...a: unknown[]) => start(...a),
  disconnectSandboxAction: (...a: unknown[]) => disconnect(...a),
  refreshSandboxAction: (...a: unknown[]) => refreshEntitlement(...a),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

beforeEach(() => {
  start.mockReset();
  disconnect.mockReset();
  refreshEntitlement.mockReset();
  refresh.mockReset();
});

afterEach(cleanup);

describe("the provider is named for what it is", () => {
  it("is the sandbox, not a broadcaster", () => {
    /* A placeholder named `sky` in a codebase is eventually read as evidence
       that an integration exists. */
    expect(SANDBOX_PROVIDER).toBe("sandbox-provider");
  });
});

describe("starting a link", () => {
  it("sends the CSRF token the write requires", async () => {
    start.mockResolvedValue(undefined);
    render(<LinkSandboxControl csrf="csrf-1" />);

    fireEvent.click(screen.getByRole("button", { name: "Connect sandbox provider" }));

    await waitFor(() => expect(start).toHaveBeenCalledWith("csrf-1"));
  });

  it("tells the member they will see what they are approving first", () => {
    /* The control leads to a consent step rather than creating anything, and
       saying so is the difference between a button and a surprise. */
    render(<LinkSandboxControl csrf="c" />);

    expect(screen.getByText(/see what you are approving|before anything is created/i)).toBeTruthy();
  });

  it("never announces success by itself", async () => {
    /* The whole defect this replaces. Success is the consent page appearing;
       this component has no success wording to be wrong about. */
    start.mockResolvedValue(undefined);
    const { container } = render(<LinkSandboxControl csrf="c" />);

    fireEvent.click(screen.getByRole("button", { name: "Connect sandbox provider" }));

    await waitFor(() => expect(start).toHaveBeenCalled());
    expect(container.textContent).not.toMatch(/linked|connected|authorisation started/i);
  });

  it("shows a refusal with the server's own reason", async () => {
    start.mockResolvedValue({ ok: false, message: "Verify your email address first." });
    render(<LinkSandboxControl csrf="c" />);

    fireEvent.click(screen.getByRole("button", { name: "Connect sandbox provider" }));

    await waitFor(() => expect(screen.getByText("Refused")).toBeTruthy());
    expect(screen.getByText("Verify your email address first.")).toBeTruthy();
  });

  it("never leaves a refusal unexplained", async () => {
    start.mockResolvedValue({ ok: false });
    render(<LinkSandboxControl csrf="c" />);

    fireEvent.click(screen.getByRole("button", { name: "Connect sandbox provider" }));

    await waitFor(() =>
      expect(screen.getByText(/The server refused this request\./)).toBeTruthy(),
    );
  });

  it("marks itself busy while the server is deciding", async () => {
    let settle: (v: unknown) => void = () => {};
    start.mockReturnValue(new Promise((resolve) => (settle = resolve)));
    render(<LinkSandboxControl csrf="c" />);

    fireEvent.click(screen.getByRole("button", { name: "Connect sandbox provider" }));

    await waitFor(() => {
      const busy = screen.getByRole("button", { name: "Starting…" });
      expect(busy.getAttribute("aria-busy")).toBe("true");
    });
    settle(undefined);
  });
});

describe("managing an existing link", () => {
  it("refreshes the entitlement and re-reads from the server", async () => {
    refreshEntitlement.mockResolvedValue({ ok: true });
    render(<ManageSandboxControls csrf="csrf-2" />);

    fireEvent.click(screen.getByRole("button", { name: "Refresh entitlement" }));

    await waitFor(() => expect(refreshEntitlement).toHaveBeenCalledWith("csrf-2"));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("does not disconnect on the first press", () => {
    render(<ManageSandboxControls csrf="c" />);

    fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));

    expect(disconnect).not.toHaveBeenCalled();
  });

  it("warns that rights will fail closed before disconnecting", async () => {
    /* Disconnecting revokes the entitlement, and the next decision denies. A
       member who is not told that reads the denial as a fault. */
    render(<ManageSandboxControls csrf="c" />);

    fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));

    expect(screen.getByText(/rights decisions fail closed immediately/i)).toBeTruthy();
  });

  it("disconnects once confirmed, then re-reads from the server", async () => {
    disconnect.mockResolvedValue({ ok: true });
    render(<ManageSandboxControls csrf="csrf-3" />);

    fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));

    await waitFor(() => expect(disconnect).toHaveBeenCalledWith("csrf-3"));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("can be backed out of", () => {
    render(<ManageSandboxControls csrf="c" />);

    fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(disconnect).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Refresh entitlement" })).toBeTruthy();
  });

  it("reports a refused disconnect rather than claiming it happened", async () => {
    disconnect.mockResolvedValue({ ok: false, message: "No connection to disconnect." });
    render(<ManageSandboxControls csrf="c" />);

    fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));

    await waitFor(() => expect(screen.getByText("Refused")).toBeTruthy());
    expect(screen.getByText("No connection to disconnect.")).toBeTruthy();
    expect(refresh).not.toHaveBeenCalled();
  });
});
