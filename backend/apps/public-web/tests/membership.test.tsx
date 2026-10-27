import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RequestAccessControl } from "@/components/workspace/MembershipControls";
import {
  CAPABILITY_DEFINITIONS,
  entitlementOf,
  entitlementTone,
  implementationLabel,
  implementationTone,
} from "@/lib/capabilities";

/**
 * Membership, where the product is most tempted to overstate itself.
 *
 * Two things are held here. A capability a tier *includes* is not the same as a
 * capability that *exists*, and saying only one of those misstates what a member
 * has. And a request is an ask: nothing in this component may report that a plan
 * changed, because none of it can change one.
 */

const submit = vi.fn();
const refresh = vi.fn();

vi.mock("@/lib/actions", () => ({
  submitAccessRequestAction: (...a: unknown[]) => submit(...a),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

beforeEach(() => {
  submit.mockReset();
  refresh.mockReset();
  sessionStorage.clear();
});

afterEach(cleanup);

describe("a tier including something is not the same as it existing", () => {
  it("reports entitlement and implementation as two separate facts", () => {
    /* A Professional member whose tier includes REPORT_EXPORT would otherwise
       conclude they can export a report. Nothing exports anything yet. */
    const report = CAPABILITY_DEFINITIONS.find((c) => c.id === "REPORT_EXPORT")!;

    expect(entitlementOf("REPORT_EXPORT", ["REPORT_EXPORT"])).toBe("AVAILABLE");
    expect(implementationLabel(report.implementation)).toContain("Not yet built");
  });

  it("a capability the tier omits is not included regardless of whether it is built", () => {
    expect(entitlementOf("REPORT_EXPORT", ["TEXT_COMMENTARY"])).toBe("NOT INCLUDED");
  });

  it("a tool that still needs somebody else's content says so", () => {
    /* The tier buys the tool; a broadcaster licenses the match. Calling this
       plainly "available" would repeat the conflation the rights engine exists
       to prevent. */
    expect(entitlementOf("TACTICAL_BOARD", ["TACTICAL_BOARD"])).toBe(
      "REQUIRES CONTENT ENTITLEMENT",
    );
    expect(entitlementTone("REQUIRES CONTENT ENTITLEMENT")).toBe("caution");
  });

  it("every capability declares an implementation state", () => {
    for (const capability of CAPABILITY_DEFINITIONS) {
      expect(implementationLabel(capability.implementation).length).toBeGreaterThan(0);
      expect(["verified", "caution", "planned"]).toContain(
        implementationTone(capability.implementation),
      );
    }
  });

  it("nothing unbuilt is dressed as available", () => {
    const planned = CAPABILITY_DEFINITIONS.filter((c) => c.implementation.state === "planned");

    expect(planned.length).toBeGreaterThan(0);
    for (const capability of planned) {
      expect(implementationTone(capability.implementation)).toBe("planned");
      expect(implementationLabel(capability.implementation)).toMatch(/M\d/);
    }
  });
});

function renderControl(overrides: Partial<Parameters<typeof RequestAccessControl>[0]> = {}) {
  return render(
    <RequestAccessControl
      planId="PROFESSIONAL"
      planName="Professional"
      requestMode="REQUEST_ACCESS"
      csrf="csrf-1"
      {...overrides}
    />,
  );
}

describe("requesting a plan is asking, never buying", () => {
  it("offers no purchase affordance", () => {
    const { container } = renderControl();
    fireEvent.click(screen.getByRole("button", { name: /Request Professional access/ }));

    const text = container.textContent ?? "";
    for (const forbidden of ["Buy", "Subscribe", "Payment", "Checkout", "activated"]) {
      expect(text).not.toContain(forbidden);
    }
  });

  it("says plainly that nothing is charged and no plan moves", () => {
    renderControl();
    fireEvent.click(screen.getByRole("button", { name: /Request Professional access/ }));

    expect(screen.getByText(/does not change your plan/i)).toBeTruthy();
    expect(screen.getByText(/billing does not exist yet/i)).toBeTruthy();
  });

  it("renders nothing at all for the plan the member is already on", () => {
    const { container } = renderControl({ requestMode: "NONE" });

    expect(container.textContent).toBe("");
  });

  it("asks a sales question rather than a purchase one for Enterprise", () => {
    renderControl({ planId: "ENTERPRISE", planName: "Enterprise", requestMode: "CONTACT_SALES" });

    fireEvent.click(screen.getByRole("button", { name: /Contact sales about Enterprise/ }));

    expect(screen.getByLabelText("Organisation")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Send to sales" })).toBeTruthy();
  });
});

describe("the idempotency key identifies the intention, not the click", () => {
  it("reuses one key across submissions of the same ask", async () => {
    /* The browser journeys caught this: a successful submit refreshes the
       route, React remounts, and a per-instance key would make the retry a
       second request — exactly what durable idempotency prevents. */
    submit.mockResolvedValue({ ok: true });
    const first = renderControl();

    fireEvent.click(screen.getByRole("button", { name: /Request Professional access/ }));
    fireEvent.click(screen.getByRole("button", { name: "Submit request" }));
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    first.unmount();

    renderControl();
    fireEvent.click(screen.getByRole("button", { name: /Request Professional access/ }));
    fireEvent.click(screen.getByRole("button", { name: "Submit request" }));
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(2));

    const [one, two] = submit.mock.calls.map((c) => (c[0] as { idempotency_key: string }));
    expect(one!.idempotency_key).toBe(two!.idempotency_key);
  });

  it("uses a different key for a different plan", () => {
    /* Anything narrower than one key per intention would deduplicate things
       that are not duplicates. */
    submit.mockResolvedValue({ ok: true });

    renderControl();
    fireEvent.click(screen.getByRole("button", { name: /Request Professional access/ }));
    fireEvent.click(screen.getByRole("button", { name: "Submit request" }));

    cleanup();
    renderControl({ planId: "FAN_PREMIUM", planName: "Fan Premium" });
    fireEvent.click(screen.getByRole("button", { name: /Request Fan Premium access/ }));
    fireEvent.click(screen.getByRole("button", { name: "Submit request" }));

    const keys = submit.mock.calls.map((c) => (c[0] as { idempotency_key: string }).idempotency_key);
    expect(new Set(keys).size).toBe(2);
  });

  it("sends the request to the endpoint that matches the plan", () => {
    submit.mockResolvedValue({ ok: true });
    renderControl({ planId: "ENTERPRISE", planName: "Enterprise", requestMode: "CONTACT_SALES" });

    fireEvent.click(screen.getByRole("button", { name: /Contact sales/ }));
    fireEvent.click(screen.getByRole("button", { name: "Send to sales" }));

    expect((submit.mock.calls[0]![0] as { kind: string }).kind).toBe("enterprise-contact");
  });
});

describe("a conflict is shown as itself", () => {
  it("names the conflict rather than reporting a generic failure", async () => {
    /* Flattening IDEMPOTENCY_CONFLICT into "something went wrong" sends a
       member back to retry into the same wall. */
    submit.mockResolvedValue({
      ok: false,
      code: "IDEMPOTENCY_CONFLICT",
      message: "that idempotency key was used for a different request",
    });
    renderControl();

    fireEvent.click(screen.getByRole("button", { name: /Request Professional access/ }));
    fireEvent.click(screen.getByRole("button", { name: "Submit request" }));

    await waitFor(() => expect(screen.getByText("Conflict")).toBeTruthy());
    expect(screen.getByText(/already submitted a different request/i)).toBeTruthy();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("shows any other refusal with the server's own words", async () => {
    submit.mockResolvedValue({ ok: false, code: "PLAN_NOT_AVAILABLE", message: "already on that plan" });
    renderControl();

    fireEvent.click(screen.getByRole("button", { name: /Request Professional access/ }));
    fireEvent.click(screen.getByRole("button", { name: "Submit request" }));

    await waitFor(() => expect(screen.getByText("Refused")).toBeTruthy());
    expect(screen.getByText("already on that plan")).toBeTruthy();
  });

  it("re-reads from the server on success rather than claiming a new state", async () => {
    submit.mockResolvedValue({ ok: true });
    renderControl();

    fireEvent.click(screen.getByRole("button", { name: /Request Professional access/ }));
    fireEvent.click(screen.getByRole("button", { name: "Submit request" }));

    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });
});
