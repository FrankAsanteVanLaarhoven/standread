"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

/**
 * The only client component in this application, and it talks to nothing.
 *
 * It collects a string and navigates to `/search`. Every call to NQ-FIN happens
 * in a server component behind that route, so the credential stays on the
 * server — a search box that fetched results itself would need the key in the
 * browser, which is the one thing this app must never do.
 *
 * Recent queries live in React state and nowhere else. Not localStorage, not
 * sessionStorage, not a cookie: a journalist's search history is a record of
 * what they are working on, and this is an internal preview with no consent
 * flow, no retention policy and no way to clear it. Losing them on reload is
 * the correct behaviour, not a limitation.
 */

const RECENT_LIMIT = 6;

export function SearchBar({ initialQuery = "" }: { initialQuery?: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(initialQuery);
  const [recent, setRecent] = useState<string[]>([]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      const active = document.activeElement;
      // Never steal the key from somewhere it is being typed.
      const typing =
        active instanceof HTMLInputElement ||
        active instanceof HTMLTextAreaElement ||
        (active instanceof HTMLElement && active.isContentEditable);
      if (typing) return;
      event.preventDefault();
      input.current?.focus();
      input.current?.select();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const query = value.trim();
    if (!query) return;
    setRecent((previous) => [query, ...previous.filter((q) => q !== query)].slice(0, RECENT_LIMIT));
    router.push(`/search?q=${encodeURIComponent(query)}`);
  }

  return (
    <div className="searchwrap">
      <form className="searchbar" onSubmit={submit} role="search">
        <input
          ref={input}
          type="search"
          name="q"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder="Search entities, claims, sources, relationships…"
          aria-label="Search NQ-FIN"
          aria-keyshortcuts="/"
          autoComplete="off"
        />
        <kbd aria-hidden="true">/</kbd>
        <button type="submit">Search</button>
      </form>
      {recent.length > 0 ? (
        <p className="sub recent">
          <span>this session:</span>{" "}
          {recent.map((query) => (
            <button
              key={query}
              type="button"
              className="chip"
              onClick={() => {
                setValue(query);
                router.push(`/search?q=${encodeURIComponent(query)}`);
              }}
            >
              {query}
            </button>
          ))}
        </p>
      ) : null}
    </div>
  );
}
