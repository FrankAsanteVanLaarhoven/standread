// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { SearchBar } from "@/components/search-bar";

/**
 * The one piece of this application that only exists in a browser.
 *
 * A keyboard shortcut is either bound to a real event listener or it is not,
 * and reading the source cannot tell the difference. So this file gets a DOM.
 *
 * It also pins the two things the search box must never do: reach NQ-FIN
 * itself, and remember what a journalist searched for after they close the tab.
 */

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

beforeEach(() => {
  push.mockReset();
});

// Explicit, because auto-cleanup only registers when vitest globals are on.
// Without it each render stacks on the last and every query finds two.
afterEach(cleanup);

describe("keyboard focus", () => {
  it("takes focus when / is pressed from anywhere on the page", () => {
    render(<SearchBar />);
    const input = screen.getByRole("searchbox");
    expect(document.activeElement).not.toBe(input);

    fireEvent.keyDown(window, { key: "/" });

    expect(document.activeElement).toBe(input);
  });

  it("leaves the key alone when it is being typed into a field", () => {
    render(
      <>
        <textarea data-testid="note" />
        <SearchBar />
      </>,
    );
    const note = screen.getByTestId("note");
    note.focus();

    fireEvent.keyDown(window, { key: "/" });

    expect(document.activeElement).toBe(note);
  });

  it("leaves modified slashes to the browser", () => {
    render(<SearchBar />);

    fireEvent.keyDown(window, { key: "/", metaKey: true });

    expect(document.activeElement).not.toBe(screen.getByRole("searchbox"));
  });

  it("advertises the shortcut to assistive technology", () => {
    render(<SearchBar />);
    expect(screen.getByRole("searchbox")).toHaveProperty("ariaKeyShortcuts", "/");
  });
});

describe("submitting", () => {
  it("navigates to the search route rather than calling the API", () => {
    render(<SearchBar />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Victor Osimhen" } });
    fireEvent.submit(screen.getByRole("search"));

    expect(push).toHaveBeenCalledWith("/search?q=Victor%20Osimhen");
  });

  it("refuses an empty query instead of searching for everything", () => {
    render(<SearchBar />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "   " } });
    fireEvent.submit(screen.getByRole("search"));

    expect(push).not.toHaveBeenCalled();
  });
});

describe("recent queries", () => {
  it("offers them back within the session", () => {
    render(<SearchBar />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Arsenal" } });
    fireEvent.submit(screen.getByRole("search"));

    expect(screen.getByRole("button", { name: "Arsenal" })).toBeDefined();
  });

  it("does not repeat a query it already holds", () => {
    render(<SearchBar />);
    for (const _ of [0, 1]) {
      fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Arsenal" } });
      fireEvent.submit(screen.getByRole("search"));
    }

    expect(screen.getAllByRole("button", { name: "Arsenal" })).toHaveLength(1);
  });

  it("writes nothing to any store that outlives the tab", () => {
    /**
     * A search history is a record of what a journalist is working on. This is
     * an internal preview with no consent flow, no retention policy and no way
     * for anyone to clear it, so it lives in React state and dies with the tab.
     */
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    render(<SearchBar />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Arsenal" } });
    fireEvent.submit(screen.getByRole("search"));

    expect(setItem).not.toHaveBeenCalled();
    expect(document.cookie).toBe("");
    setItem.mockRestore();
  });
});
