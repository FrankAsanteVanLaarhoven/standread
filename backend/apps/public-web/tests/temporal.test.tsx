import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TemporalRail } from "@/components/workspace/TemporalRail";
import type { TemporalMark } from "@/lib/workspace";

/**
 * Time as a line.
 *
 * The property that matters most is negative: scrubbing must never change which
 * object is selected. The rail writes `t` and nothing else, so this is
 * structural — but structural properties stop being true when somebody adds a
 * second parameter for a good reason, which is what these assert against.
 *
 * The geometry is tested because a rail that stacks every mark at 0% is
 * useless, and the degenerate case (all marks at one instant) is exactly the
 * one a real dataset produces first — two events recorded in the same
 * transaction share a timestamp.
 */

const push = vi.fn();
let params = new URLSearchParams();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  usePathname: () => "/portal/sessions",
  useSearchParams: () => params,
}));

afterEach(() => {
  cleanup();
  push.mockReset();
  params = new URLSearchParams();
});

const MARKS: readonly TemporalMark[] = [
  { at: "2026-08-01T00:00:00Z", kind: "asserted", label: "Signed in" },
  { at: "2026-08-09T00:00:00Z", kind: "confirmed", label: "Confirmed" },
  { at: "2026-08-17T00:00:00Z", kind: "expires", label: "Session expires" },
];

function positions(container: HTMLElement): number[] {
  return [...container.querySelectorAll<HTMLElement>(".tl-mark")].map((node) =>
    Number.parseFloat(node.style.left),
  );
}

describe("the rail is a line, not a list", () => {
  it("places marks proportionally to when they happened", () => {
    /* Evenly-spaced marks would destroy the only thing a line offers over a
       list: the intervals. */
    const { container } = render(<TemporalRail marks={MARKS} />);

    expect(positions(container)).toEqual([0, 50, 100]);
  });

  it("spaces marks evenly when they all share one instant", () => {
    /* The degenerate case a real dataset produces first: two events written in
       one transaction. A proportional layout would stack them all at 0%. */
    const together: TemporalMark[] = [
      { at: "2026-08-01T00:00:00Z", kind: "asserted", label: "a" },
      { at: "2026-08-01T00:00:00Z", kind: "confirmed", label: "b" },
      { at: "2026-08-01T00:00:00Z", kind: "corrected", label: "c" },
    ];

    const { container } = render(<TemporalRail marks={together} />);

    expect(positions(container)).toEqual([0, 50, 100]);
  });

  it("centres a lone mark rather than pinning it to the left edge", () => {
    const { container } = render(
      <TemporalRail marks={[{ at: "2026-08-01T00:00:00Z", kind: "asserted", label: "only" }]} />,
    );

    expect(positions(container)).toEqual([50]);
  });

  it("orders marks chronologically regardless of the order supplied", () => {
    const shuffled = [MARKS[2]!, MARKS[0]!, MARKS[1]!];

    const { container } = render(<TemporalRail marks={shuffled} />);

    expect(positions(container)).toEqual([0, 50, 100]);
  });

  it("renders nothing at all when there is no time to show", () => {
    /* An empty rail with a heading would assert that this object has no
       history, which is a claim. Silence is the truthful version. */
    const { container } = render(<TemporalRail marks={[]} />);

    expect(container.querySelector(".ws-temporal")).toBeNull();
  });
});

describe("scrubbing moves the instant and nothing else", () => {
  it("writes only the instant into the query", () => {
    render(<TemporalRail marks={MARKS} />);

    fireEvent.click(screen.getByLabelText(/Confirmed: Confirmed/));

    expect(push).toHaveBeenCalledWith("/portal/sessions?t=2026-08-09T00%3A00%3A00Z", {
      scroll: false,
    });
  });

  it("preserves the active object when scrubbing", () => {
    /* Interaction test 2, at the component boundary rather than the model
       boundary: the `ctx` parameter must survive untouched. */
    params = new URLSearchParams("ctx=claim:cl_9&view=timeline");

    render(<TemporalRail marks={MARKS} />);
    fireEvent.click(screen.getByLabelText(/Confirmed: Confirmed/));

    const [url] = push.mock.calls[0]!;
    const next = new URLSearchParams((url as string).split("?")[1]);
    expect(next.get("ctx")).toBe("claim:cl_9");
    expect(next.get("view")).toBe("timeline");
    expect(next.get("t")).toBe("2026-08-09T00:00:00Z");
  });

  it("does not scroll the canvas — the subject has not changed", () => {
    render(<TemporalRail marks={MARKS} />);

    fireEvent.click(screen.getByLabelText(/Confirmed: Confirmed/));

    expect(push.mock.calls[0]![1]).toEqual({ scroll: false });
  });

  it("clicking the selected mark returns to now rather than reselecting it", () => {
    params = new URLSearchParams("t=2026-08-09T00:00:00Z");

    render(<TemporalRail marks={MARKS} />);
    fireEvent.click(screen.getByLabelText(/Confirmed: Confirmed/));

    expect(push).toHaveBeenCalledWith("/portal/sessions", { scroll: false });
  });

  it("says which instant is being read, and says when it is reading now", () => {
    const { rerender } = render(<TemporalRail marks={MARKS} />);
    expect(screen.getByText(/reading current state/)).toBeTruthy();

    params = new URLSearchParams("t=2026-08-09T00:00:00Z");
    rerender(<TemporalRail marks={MARKS} />);
    expect(screen.getByText(/reading state at 2026-08-09/)).toBeTruthy();
  });

  it("offers an explicit way back to now once scrubbed", () => {
    params = new URLSearchParams("t=2026-08-09T00:00:00Z");

    render(<TemporalRail marks={MARKS} />);
    fireEvent.click(screen.getByText("Return to now"));

    expect(push).toHaveBeenCalledWith("/portal/sessions", { scroll: false });
  });

  it("marks the selected instant as pressed for assistive technology", () => {
    params = new URLSearchParams("t=2026-08-09T00:00:00Z");

    const { container } = render(<TemporalRail marks={MARKS} />);
    const pressed = container.querySelectorAll('[aria-pressed="true"]');

    expect(pressed).toHaveLength(1);
    expect(pressed[0]!.getAttribute("aria-label")).toMatch(/Confirmed/);
  });

  it("names every mark with its kind, label and instant", () => {
    /* The dot's colour carries the kind visually; the accessible name carries
       it for everyone else. */
    render(<TemporalRail marks={MARKS} />);

    expect(screen.getByLabelText("Asserted: Signed in at 2026-08-01T00:00:00Z")).toBeTruthy();
    expect(screen.getByLabelText("Expires: Session expires at 2026-08-17T00:00:00Z")).toBeTruthy();
  });
});
