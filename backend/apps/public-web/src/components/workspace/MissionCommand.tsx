"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";

/**
 * The global command layer.
 *
 * Short-lived by design. It opens on Cmd/Ctrl-K or `/`, takes focus, and is gone
 * the moment a selection is made — which is what lets the rest of the workspace
 * stay clear of permanent search chrome, filter bars and navigation menus. The
 * correction's rule is that the interface should be contextual rather than
 * permanently cluttered, and this is the mechanism that pays for it.
 *
 * Three behaviours here are accessibility contracts rather than niceties:
 *
 * * **Focus is trapped while open.** Without it a keyboard user tabs out of the
 *   dialog into a page they cannot see, which is worse than having no dialog.
 * * **Focus returns to where it came from on close.** A member who opened the
 *   surface from the dock and closed it again should still be in the dock.
 * * **It is absent from the DOM when shut,** not hidden. A hidden-but-present
 *   surface is still in the tab order and still read by a screen reader.
 *
 * Every destination listed is a route that exists. The command surface is the
 * fastest way to reach anything in the product, so an entry here that led
 * nowhere would be the most conspicuous possible lie.
 */

export interface Command {
  id: string;
  label: string;
  group: string;
  href?: string;
  hint?: string;
  /** Stated when a destination exists but this member cannot use it yet. Shown
   *  rather than hidden — hidden navigation is not authorisation, and telling a
   *  member what would unlock something is more useful than pretending it is
   *  absent. */
  blockedBy?: string;
}

export function MissionCommand({ commands }: { commands: readonly Command[] }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const router = useRouter();
  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const restoreTo = useRef<HTMLElement | null>(null);

  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return commands;
    return commands.filter(
      (command) =>
        command.label.toLowerCase().includes(needle) ||
        command.group.toLowerCase().includes(needle),
    );
  }, [commands, query]);

  const close = useCallback(() => {
    setOpen(false);
    setQuery("");
    setActive(0);
    // Return focus to whatever opened us. Doing this on the next frame lets
    // React finish unmounting first, so focus does not land on a node that is
    // about to be removed.
    const target = restoreTo.current;
    requestAnimationFrame(() => target?.focus());
  }, []);

  // --- opening ---------------------------------------------------------
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const typing =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target?.isContentEditable === true;

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        restoreTo.current = document.activeElement as HTMLElement;
        setOpen((previous) => !previous);
        return;
      }
      // `/` is a convenience, not the only route in — and it must never steal a
      // keystroke from somebody filling in a form.
      if (event.key === "/" && !typing && !open) {
        event.preventDefault();
        restoreTo.current = document.activeElement as HTMLElement;
        setOpen(true);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  // --- focus, trap, escape ---------------------------------------------
  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
        return;
      }
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setActive((index) => Math.min(index + 1, matches.length - 1));
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        setActive((index) => Math.max(index - 1, 0));
        return;
      }
      if (event.key !== "Tab") return;

      // Cycle within the dialog. `focusable` is recomputed per keystroke
      // because the list re-renders as the query narrows.
      const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
        'input, button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
      );
      if (!focusable || focusable.length === 0) return;
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [open, matches.length, close]);

  // Scroll lock. The page behind a modal must not move under it.
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  const run = useCallback(
    (command: Command) => {
      if (command.blockedBy || !command.href) return;
      close();
      router.push(command.href);
    },
    [close, router],
  );

  if (!open) return null;

  /* Group headings, derived rather than accumulated.
   *
   * The obvious version carries a `lastGroup` variable and reassigns it inside
   * the map. That mutates during render, which happens to work for a
   * synchronous map today and stops being safe the moment React invokes the
   * callback at a time we did not choose. Comparing against the previous item
   * is pure, and says what it means: a heading appears where the group
   * changes. */
  const rows = matches.map((command, index) => ({
    command,
    heading: index === 0 || matches[index - 1]!.group !== command.group ? command.group : null,
  }));

  return (
    <div
      className="mc-scrim"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div
        className="mc"
        role="dialog"
        aria-modal="true"
        aria-label="Command surface"
        ref={dialogRef}
      >
        <input
          ref={inputRef}
          type="search"
          value={query}
          placeholder="Search the workspace, jump to a context, inspect rights…"
          aria-label="Search the workspace"
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && matches[active]) {
              event.preventDefault();
              run(matches[active]!);
            }
          }}
        />

        {matches.length === 0 ? (
          <p className="mc-empty">
            Nothing here matches “{query}”. The command surface reaches what this account
            actually has; it does not search football data, because the match domain does not
            exist yet.
          </p>
        ) : (
          <ul className="mc-list">
            {rows.map(({ command, heading }, index) => (
              <li key={command.id}>
                {heading ? <p className="group">{heading}</p> : null}
                <button
                  type="button"
                  data-active={index === active}
                  aria-disabled={Boolean(command.blockedBy)}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => run(command)}
                >
                  <span>
                    {command.label}
                    {command.blockedBy ? (
                      <span className="empty"> · {command.blockedBy}</span>
                    ) : null}
                  </span>
                  {command.hint ? <span className="hintkey">{command.hint}</span> : null}
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="mc-foot">
          <span>↑↓ move</span>
          <span>↵ open</span>
          <span>esc close</span>
        </div>
      </div>
    </div>
  );
}
