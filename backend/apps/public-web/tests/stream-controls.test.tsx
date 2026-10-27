import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ReleaseStreamControl, ReserveFixtureControl } from "@/components/workspace/StreamControls";

/**
 * Giving a playback slot back.
 *
 * The part that goes wrong is the part asserted here: a control that renders
 * only its success path eventually tells a member a stream was released when
 * the server refused, and the member closes nothing while believing they have
 * freed a slot. So all three outcomes are held — in flight, refused, done — and
 * the refusal carries the server's own reason rather than a generic apology.
 *
 * The other property under test is that this control never adjusts a number
 * itself. Capacity comes from stored leases; a count decremented here would be
 * confidently wrong the moment a second tab is open, and wrong in the direction
 * that offers a slot the licence does not have.
 */

const release = vi.fn();
const refresh = vi.fn();

const reserve = vi.fn();

vi.mock("@/lib/actions", () => ({
  releaseStreamAction: (...args: unknown[]) => release(...args),
  reserveFixtureAction: (...args: unknown[]) => reserve(...args),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh }),
}));

beforeEach(() => {
  release.mockReset();
  reserve.mockReset();
  refresh.mockReset();
});

afterEach(cleanup);

function renderControl(overrides: Partial<Parameters<typeof ReleaseStreamControl>[0]> = {}) {
  return render(
    <ReleaseStreamControl slotId="slt_1" csrf="csrf-token" label="Release" {...overrides} />,
  );
}

describe("releasing a slot", () => {
  it("sends the slot and the CSRF token the server requires", () => {
    /* A cookie is attached to any request that reaches this origin, including
       one another site caused, so a state-changing route needs a token the
       browser cannot supply on its own. */
    release.mockResolvedValue({ ok: true, message: "Stream released. That slot is free now." });
    renderControl();

    fireEvent.click(screen.getByRole("button", { name: "Release" }));

    expect(release).toHaveBeenCalledWith("slt_1", "csrf-token");
  });

  it("reports the server's own answer when it succeeds", async () => {
    release.mockResolvedValue({ ok: true, message: "Stream released. That slot is free now." });
    renderControl();

    fireEvent.click(screen.getByRole("button", { name: "Release" }));

    await waitFor(() => expect(screen.getByText("Released")).toBeTruthy());
    expect(screen.getByText(/That slot is free now/)).toBeTruthy();
  });

  it("re-reads capacity from the server rather than adjusting a number here", async () => {
    /* The whole reason this is a refresh and not a local decrement. A tally
       kept in the interface goes out of step with stored leases as soon as
       anything else changes them. */
    release.mockResolvedValue({ ok: true, message: "Stream released." });
    renderControl();

    fireEvent.click(screen.getByRole("button", { name: "Release" }));

    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("says a refusal was refused, and says why", async () => {
    release.mockResolvedValue({ ok: false, message: "Your session is no longer valid." });
    renderControl();

    fireEvent.click(screen.getByRole("button", { name: "Release" }));

    await waitFor(() => expect(screen.getByText("Refused")).toBeTruthy());
    expect(screen.getByText("Your session is no longer valid.")).toBeTruthy();
    expect(screen.queryByText("Released")).toBeNull();
  });

  it("does not invent a reason when the server gave none", async () => {
    release.mockResolvedValue({ ok: false });
    renderControl();

    fireEvent.click(screen.getByRole("button", { name: "Release" }));

    await waitFor(() => expect(screen.getByText("Refused")).toBeTruthy());
    expect(screen.getByText("The server refused this request.")).toBeTruthy();
  });

  it("reports an already-released slot as done rather than as an error", async () => {
    /* A member releasing a tile they had already released has done nothing
       wrong. An error there would train the interface to ignore errors, and the
       server deliberately answers 200 for exactly this reason. */
    release.mockResolvedValue({
      ok: true,
      message: "That slot had already been released or its lease had lapsed.",
    });
    renderControl();

    fireEvent.click(screen.getByRole("button", { name: "Release" }));

    await waitFor(() => expect(screen.getByText("Released")).toBeTruthy());
    expect(screen.getByText(/already been released/)).toBeTruthy();
  });

  it("shows it is in flight and cannot be pressed twice", async () => {
    /* Two releases of one slot is harmless on the server, but a control that
       looks inert invites the member to press it again and then distrust it. */
    let settle: (value: { ok: boolean }) => void = () => {};
    release.mockReturnValue(
      new Promise<{ ok: boolean }>((resolve) => {
        settle = resolve;
      }),
    );
    renderControl();

    fireEvent.click(screen.getByRole("button", { name: "Release" }));

    const pending = await screen.findByRole("button", { name: "Releasing…" });
    expect((pending as HTMLButtonElement).disabled).toBe(true);

    settle({ ok: true });
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("uses the label it was given, so a row can name what it is releasing", () => {
    release.mockResolvedValue({ ok: true });
    renderControl({ label: "Release this tile" });

    expect(screen.getByRole("button", { name: "Release this tile" })).toBeTruthy();
  });
});

describe("opening a stream on a fixture", () => {
  function renderOpen(overrides: Partial<Parameters<typeof ReserveFixtureControl>[0]> = {}) {
    return render(
      <ReserveFixtureControl
        fixtureId="fix_1"
        competitionId="cmp_wall"
        jurisdiction="GB"
        csrf="csrf-token"
        deviceId="dev_1"
        {...overrides}
      />,
    );
  }

  it("sends the fixture's own identifiers, unchanged", () => {
    /* The tile passes what the wall API published. Assembling a competition key
       here to make a stream open would be this layer asserting a right nobody
       granted. */
    reserve.mockResolvedValue({ ok: true, reserved: true, message: "Stream opened." });
    renderOpen();

    fireEvent.click(screen.getByRole("button", { name: "Open stream" }));

    expect(reserve).toHaveBeenCalledWith(
      { fixtureId: "fix_1", competitionId: "cmp_wall", jurisdiction: "GB", deviceId: "dev_1" },
      "csrf-token",
    );
  });

  it("reports a refusal as not playing, with the server's reasons", async () => {
    reserve.mockResolvedValue({
      ok: true,
      reserved: false,
      message: "No stream: STREAM_CAPACITY_REACHED.",
    });
    renderOpen();

    fireEvent.click(screen.getByRole("button", { name: "Open stream" }));

    await waitFor(() => expect(screen.getByText("Not playing")).toBeTruthy());
    expect(screen.getByText(/STREAM_CAPACITY_REACHED/)).toBeTruthy();
  });

  it("treats a 200 that reserved nothing as not playing", async () => {
    /* `ok: true` means the call succeeded, not that a stream opened. Reading
       the first as the second is how a tile claims to be playing video it never
       got a slot for. */
    reserve.mockResolvedValue({ ok: true, reserved: false, message: "No stream: reasons." });
    renderOpen();

    fireEvent.click(screen.getByRole("button", { name: "Open stream" }));

    await waitFor(() => expect(screen.getByText("Not playing")).toBeTruthy());
    expect(screen.queryByText("Playing")).toBeNull();
  });

  it("re-reads capacity from the server after opening", async () => {
    reserve.mockResolvedValue({ ok: true, reserved: true, message: "Stream opened." });
    renderOpen();

    fireEvent.click(screen.getByRole("button", { name: "Open stream" }));

    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("shows it is in flight without becoming the concurrency control", async () => {
    /* Disabling the button prevents a duplicate gesture. The race is decided at
       the database, and this must never be mistaken for deciding it. */
    let settle: (value: { ok: boolean; reserved: boolean }) => void = () => {};
    reserve.mockReturnValue(
      new Promise<{ ok: boolean; reserved: boolean }>((resolve) => {
        settle = resolve;
      }),
    );
    renderOpen();

    fireEvent.click(screen.getByRole("button", { name: "Open stream" }));

    const pending = await screen.findByRole("button", { name: "Opening…" });
    expect((pending as HTMLButtonElement).disabled).toBe(true);

    settle({ ok: true, reserved: true });
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });
});
