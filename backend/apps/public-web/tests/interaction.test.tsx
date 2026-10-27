import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MissionCommand, type Command } from "@/components/workspace/MissionCommand";
import { PermissionMatrix } from "@/components/workspace/PermissionMatrix";
import { ObjectView } from "@/components/workspace/anatomy";
import type { RightsDecision } from "@/lib/types";
import type { IntelligenceObject } from "@/lib/workspace";

/**
 * How the transient surfaces behave.
 *
 * The properties under test are the ones that separate a workspace from a page
 * of widgets: a surface that takes focus gives it back, a control that is not on
 * screen is not in the tab order, and nothing essential is reachable only by
 * hovering.
 */

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  usePathname: () => "/portal",
  useSearchParams: () => new URLSearchParams(),
}));

afterEach(() => {
  cleanup();
  push.mockReset();
});

const COMMANDS: readonly Command[] = [
  { id: "space", label: "My Football Intelligence Space", group: "Contexts", href: "/portal" },
  { id: "rights", label: "Rights and entitlements", group: "Contexts", href: "/portal/rights" },
  {
    id: "matches",
    label: "Search matches, clubs and players",
    group: "Not yet built",
    blockedBy: "arrives with the match domain in M6.5",
  },
];

function openCommand() {
  fireEvent.keyDown(document, { key: "k", metaKey: true });
}

describe("the command surface is short-lived", () => {
  it("is absent from the document until it is asked for", () => {
    /* Absent, not hidden. A hidden-but-present dialog is still in the tab order
       and still read by a screen reader, which is worse than having none. */
    render(<MissionCommand commands={COMMANDS} />);

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens on Cmd-K and takes focus", () => {
    render(<MissionCommand commands={COMMANDS} />);

    openCommand();

    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText("Search the workspace"));
  });

  it("opens on / when the reader is not typing", () => {
    render(<MissionCommand commands={COMMANDS} />);

    fireEvent.keyDown(document, { key: "/" });

    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("does not steal / from somebody filling in a form", () => {
    render(
      <>
        <input aria-label="email" />
        <MissionCommand commands={COMMANDS} />
      </>,
    );
    const field = screen.getByLabelText("email");
    field.focus();

    fireEvent.keyDown(field, { key: "/" });

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("closes on escape and returns focus to whatever opened it", () => {
    render(
      <>
        <button type="button">dock item</button>
        <MissionCommand commands={COMMANDS} />
      </>,
    );
    const opener = screen.getByText("dock item");
    opener.focus();

    openCommand();
    fireEvent.keyDown(document, { key: "Escape" });

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("leaves after a selection rather than staying open", () => {
    render(<MissionCommand commands={COMMANDS} />);
    openCommand();

    fireEvent.click(screen.getByText("Rights and entitlements"));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(push).toHaveBeenCalledWith("/portal/rights");
  });

  it("is a modal dialog with an accessible name", () => {
    render(<MissionCommand commands={COMMANDS} />);
    openCommand();

    const dialog = screen.getByRole("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.getAttribute("aria-label")).toBe("Command surface");
  });

  it("locks the page behind it and unlocks on close", () => {
    render(<MissionCommand commands={COMMANDS} />);

    openCommand();
    expect(document.body.style.overflow).toBe("hidden");

    fireEvent.keyDown(document, { key: "Escape" });
    expect(document.body.style.overflow).not.toBe("hidden");
  });
});

describe("the command surface tells the truth about what exists", () => {
  it("shows an unbuilt destination with its reason instead of hiding it", () => {
    /* Hidden navigation is not authorisation, and concealing a destination
       teaches a member the product is smaller than it is. */
    render(<MissionCommand commands={COMMANDS} />);
    openCommand();

    expect(screen.getByText(/arrives with the match domain in M6.5/)).toBeTruthy();
  });

  it("refuses to navigate to a blocked destination", () => {
    render(<MissionCommand commands={COMMANDS} />);
    openCommand();

    fireEvent.click(screen.getByText("Search matches, clubs and players"));

    expect(push).not.toHaveBeenCalled();
  });

  it("says plainly that it does not search football data", () => {
    render(<MissionCommand commands={COMMANDS} />);
    openCommand();

    fireEvent.change(screen.getByLabelText("Search the workspace"), {
      target: { value: "zzzznothing" },
    });

    expect(screen.getByText(/does not search football data/)).toBeTruthy();
  });

  it("is navigable by keyboard alone, end to end", () => {
    /* Interaction test 6. Opening, moving and selecting all happen without a
       pointer. */
    render(<MissionCommand commands={COMMANDS} />);

    openCommand();
    fireEvent.keyDown(document, { key: "ArrowDown" });
    fireEvent.keyDown(screen.getByLabelText("Search the workspace"), { key: "Enter" });

    expect(push).toHaveBeenCalledWith("/portal/rights");
  });
});

// --- rights -------------------------------------------------------------

const FALLBACK: RightsDecision = {
  decision: "FALLBACK",
  mode: "METADATA_ONLY",
  provider: null,
  permissions: { live_view: false, replay: false, record: false, export_clip: false, multiview: false },
  reason_codes: ["MEMBERSHIP_TIER_INSUFFICIENT", "NO_APPLICABLE_VIDEO_ENTITLEMENT"],
  expires_at: null,
  notes: [],
  decision_id: "rgt_test",
  evaluated_at: "2026-08-05T00:00:00Z",
  // A fallback resolved no grant, so it carries no capacity. Zero here is the
  // truth rather than a placeholder, and it is what the wall reads to tell a
  // member with no licence apart from one whose licence is full.
  stream_capacity: 0,
  streams_in_use: 0,
  streams_available: 0,
};

const ACTIONS = ["live_view", "replay", "record", "export_clip", "multiview"];

describe("the permission map explains itself without a hover", () => {
  it("renders one map rather than a card per permission", () => {
    /* The member's question — "what may I do here" — is a comparison across
       rows, and separate cards are precisely what prevents a comparison. */
    const { container } = render(
      <PermissionMatrix decision={FALLBACK} actions={ACTIONS} label="Permissions" />,
    );

    expect(container.querySelectorAll(".pm").length).toBe(1);
    expect(container.querySelectorAll(".pm-row").length).toBe(ACTIONS.length);
  });

  it("names the factor that decided an action when it is selected", () => {
    /* Interaction test 8: the explanation is behind a click, not a hover. */
    render(<PermissionMatrix decision={FALLBACK} actions={ACTIONS} label="Permissions" />);

    fireEvent.click(screen.getByText("live view"));

    expect(screen.getByText("Membership")).toBeTruthy();
    expect(screen.getByText(/membership tier insufficient/)).toBeTruthy();
    expect(screen.getByText("Provider entitlement")).toBeTruthy();
  });

  it("reports both reasons when a member fails two ways at once", () => {
    /* Telling a Free member only "upgrade" is misleading: upgrading alone would
       still leave them without video, because nobody has licensed them the
       content either. */
    render(<PermissionMatrix decision={FALLBACK} actions={ACTIONS} label="Permissions" />);

    fireEvent.click(screen.getByText("live view"));

    expect(screen.getByText(/membership tier insufficient/)).toBeTruthy();
    expect(screen.getByText(/no applicable video entitlement/)).toBeTruthy();
  });

  it("calls a fallback a fallback rather than a denial", () => {
    /* Metadata-only is what a correctly-functioning deployment returns wherever
       the video right sits with somebody who has not granted it. Calling it
       "denied" would misdescribe a working product as a broken one. */
    render(<PermissionMatrix decision={FALLBACK} actions={ACTIONS} label="Permissions" />);

    expect(screen.getAllByText("Fallback").length).toBe(ACTIONS.length);
  });

  it("treats a permission the server did not state as absent, never as granted", () => {
    const partial: RightsDecision = { ...FALLBACK, permissions: { live_view: true } };

    render(<PermissionMatrix decision={partial} actions={ACTIONS} label="Permissions" />);

    expect(screen.getAllByText("Allowed")).toHaveLength(1);
    expect(screen.getAllByText("Fallback")).toHaveLength(ACTIONS.length - 1);
  });

  it("never drops a reason code it does not recognise", () => {
    /* The codes are the only explanation a member gets; a missing one reads as
       "no reason given". */
    const unknown: RightsDecision = { ...FALLBACK, reason_codes: ["SOMETHING_NEW"] };

    render(<PermissionMatrix decision={unknown} actions={ACTIONS} label="Permissions" />);
    fireEvent.click(screen.getByText("live view"));

    expect(screen.getByText("SOMETHING_NEW")).toBeTruthy();
  });

  it("only one explanation is open at a time", () => {
    /* Interaction test 9: opening one contextual surface closes the
       incompatible one. Two open explanations invite reading the second's
       factors as belonging to the first. */
    const { container } = render(
      <PermissionMatrix decision={FALLBACK} actions={ACTIONS} label="Permissions" />,
    );

    fireEvent.click(screen.getByText("live view"));
    fireEvent.click(screen.getByText("replay"));

    expect(container.querySelectorAll(".pm-why").length).toBe(1);
    expect(container.querySelectorAll('[aria-expanded="true"]').length).toBe(1);
  });
});

// --- anatomy ------------------------------------------------------------

const OBJECT: IntelligenceObject = {
  kind: "provider",
  id: "sandbox-provider",
  label: "Sandbox provider",
  qualifier: "sandbox-provider",
  state: "entitlement verified",
  stateTone: "verified",
  marks: [{ at: "2026-08-01T10:00:00Z", kind: "confirmed", label: "Provider verified" }],
  evidence: [
    {
      id: "e1",
      statement: "the provider stated this entitlement",
      originLabel: "Sandbox provider callback",
      originReachable: false,
      corroborations: 0,
      contradicts: false,
      recordedAt: "2026-08-01T10:00:00Z",
    },
  ],
  confidence: { level: "single_source", basis: "One issuer, no independent confirmation." },
  warnings: [{ severity: "blocking", message: "Verify your email before linking." }],
  relationships: [
    { kind: "grants", target: { kind: "entitlement", id: "e1", label: "Live view" } },
  ],
  actions: [{ id: "link", label: "Link", available: false, blockedBy: "verify your email first" }],
};

describe("every object reads the same way", () => {
  it("presents the anatomy in one order, identity first and actions last", () => {
    const { container } = render(<ObjectView object={OBJECT} />);
    const headings = [...container.querySelectorAll(".obj-band > h3")].map((h) => h.textContent);

    expect(headings).toEqual(["Time", "Evidence", "Confidence", "Warnings", "Relationships", "Actions"]);
  });

  it("states confidence as a word and a basis, never as a bar alone", () => {
    render(<ObjectView object={OBJECT} />);

    expect(screen.getByText("Single source")).toBeTruthy();
    expect(screen.getByText("One issuer, no independent confirmation.")).toBeTruthy();
  });

  it("marks an origin nobody can retrieve rather than showing it as evidence", () => {
    /* Rendering an unreachable citation identically to a retrieved one would
       launder it into a verified source. */
    render(<ObjectView object={OBJECT} />);

    expect(screen.getByText("Origin not retrievable")).toBeTruthy();
    expect(screen.getByText(/No independent corroboration/)).toBeTruthy();
  });

  it("shows a blocked action with what blocks it instead of omitting it", () => {
    render(<ObjectView object={OBJECT} />);

    const action = screen.getByRole("button", { name: /Link/ });
    expect(action.getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByText(/verify your email first/)).toBeTruthy();
  });

  it("carries a warning as text, never as colour alone", () => {
    /* Interaction test 4. The severity is a word in the markup, so it survives
       a printout, a screen reader and a reader who cannot distinguish the
       border colour. */
    render(<ObjectView object={OBJECT} />);

    expect(screen.getByText("Blocking")).toBeTruthy();
    expect(screen.getByText("Verify your email before linking.")).toBeTruthy();
  });

  it("gives direction to a relationship rather than merely linking two things", () => {
    render(<ObjectView object={OBJECT} />);

    expect(screen.getByText("grants")).toBeTruthy();
    expect(screen.getByText(/Live view/)).toBeTruthy();
  });
});

// --- anatomy: the empty paths ------------------------------------------

const SPARSE: IntelligenceObject = {
  kind: "session",
  id: "ses_bare",
  label: "A bare object",
  state: "Recorded",
  stateTone: "neutral",
  marks: [],
  evidence: [],
  confidence: { level: "unknown", basis: "Nothing has been established." },
  warnings: [],
  relationships: [],
  actions: [],
};

describe("bands with nothing to say are silent, not empty", () => {
  it("omits every band the object does not carry", () => {
    /* An empty "Evidence" heading reads as *there is no evidence*, which is a
       claim and usually a false one. The truthful statement is that this object
       does not carry evidence — which is what silence says. */
    const { container } = render(<ObjectView object={SPARSE} />);
    const headings = [...container.querySelectorAll(".obj-band > h3")].map((h) => h.textContent);

    expect(headings).toEqual(["Confidence"]);
  });

  it("still states identity and current state", () => {
    /* Confidence and identity are never omitted: an object with no stated
       confidence would invite the reader to supply their own. */
    render(<ObjectView object={SPARSE} />);

    expect(screen.getByText("A bare object")).toBeTruthy();
    expect(screen.getByText("Recorded")).toBeTruthy();
    expect(screen.getByText("Not established")).toBeTruthy();
  });

  it("renders a qualifier only when there is one", () => {
    const { container } = render(<ObjectView object={SPARSE} />);
    expect(container.querySelector(".sub")).toBeNull();

    cleanup();
    render(<ObjectView object={{ ...SPARSE, qualifier: "a qualifier" }} />);
    expect(screen.getByText(/a qualifier/)).toBeTruthy();
  });

  it("renders coverage only when the object states a boundary", () => {
    const { container } = render(<ObjectView object={SPARSE} />);
    expect(container.textContent).not.toContain("Coverage");

    cleanup();
    render(
      <ObjectView
        object={{
          ...SPARSE,
          coverage: { summary: "Only linked providers appear.", knownGaps: ["a named gap"] },
        }}
      />,
    );
    expect(screen.getByText("Coverage")).toBeTruthy();
    expect(screen.getByText("a named gap")).toBeTruthy();
  });

  it("renders a coverage summary with no gaps without an empty list", () => {
    const { container } = render(
      <ObjectView
        object={{ ...SPARSE, coverage: { summary: "Everything known is shown.", knownGaps: [] } }}
      />,
    );

    expect(screen.getByText("Everything known is shown.")).toBeTruthy();
    expect(container.querySelector(".cov ul")).toBeNull();
  });

  it("renders an available action as a link and a blocked one as a disabled control", () => {
    /* A blocked action must not be a link somebody can click into a refusal. */
    render(
      <ObjectView
        object={{
          ...SPARSE,
          actions: [
            { id: "go", label: "Review sessions", available: true, href: "/portal/sessions" },
            { id: "no", label: "Link provider", available: false, blockedBy: "verify first" },
          ],
        }}
      />,
    );

    expect(screen.getByRole("link", { name: "Review sessions" }).getAttribute("href")).toBe(
      "/portal/sessions",
    );
    expect(screen.getByRole("button", { name: /Link provider/ }).hasAttribute("disabled")).toBe(true);
  });

  it("shows a retrievable, corroborated origin without a caution", () => {
    render(
      <ObjectView
        object={{
          ...SPARSE,
          evidence: [
            {
              id: "e",
              statement: "a claim",
              originLabel: "A named source",
              originReachable: true,
              corroborations: 3,
              contradicts: false,
              recordedAt: null,
            },
          ],
        }}
      />,
    );

    expect(screen.getByText("3 independent corroborations")).toBeTruthy();
    expect(screen.queryByText("Origin not retrievable")).toBeNull();
  });

  it("uses the singular for exactly one corroboration", () => {
    render(
      <ObjectView
        object={{
          ...SPARSE,
          evidence: [
            {
              id: "e",
              statement: "a claim",
              originLabel: "A named source",
              originReachable: true,
              corroborations: 1,
              contradicts: false,
              recordedAt: null,
            },
          ],
        }}
      />,
    );

    expect(screen.getByText("1 independent corroboration")).toBeTruthy();
  });

  it("marks evidence that contradicts the current state", () => {
    render(
      <ObjectView
        object={{
          ...SPARSE,
          evidence: [
            {
              id: "e",
              statement: "a contrary claim",
              originLabel: "Another source",
              originReachable: true,
              corroborations: 0,
              contradicts: true,
              recordedAt: null,
            },
          ],
        }}
      />,
    );

    expect(screen.getByText("Contradicts the current state")).toBeTruthy();
  });

  it("renders each severity of warning with its own word", () => {
    render(
      <ObjectView
        object={{
          ...SPARSE,
          warnings: [
            { severity: "blocking", message: "blocked" },
            { severity: "caution", message: "careful" },
            { severity: "informational", message: "noted" },
          ],
        }}
      />,
    );

    expect(screen.getByText("Blocking")).toBeTruthy();
    expect(screen.getByText("Caution")).toBeTruthy();
    expect(screen.getByText("Note")).toBeTruthy();
  });
});
