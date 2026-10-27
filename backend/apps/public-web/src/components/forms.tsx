"use client";

import { useActionState, useState } from "react";

import type { ActionResult } from "@/lib/actions";

/**
 * The client half of the account flows.
 *
 * Holds no token and stores nothing. Every submission goes to a server action;
 * the session arrives as an HttpOnly cookie the browser cannot read, which is
 * the property that makes "no customer token in browser storage" true by
 * construction rather than by discipline.
 */

const EMPTY: ActionResult = { ok: false };

export function AccountForm({
  action,
  submitLabel,
  children,
  busyLabel = "Working…",
}: {
  action: (prev: ActionResult, form: FormData) => Promise<ActionResult>;
  submitLabel: string;
  busyLabel?: string;
  children: React.ReactNode;
}) {
  const [state, formAction, pending] = useActionState(action, EMPTY);
  return (
    <form action={formAction}>
      {children}
      <button className="btn primary block" type="submit" disabled={pending}>
        {pending ? busyLabel : submitLabel}
      </button>
      {state.message ? (
        <p className={`note ${state.ok ? "ok" : "bad"}`} role="status" aria-live="polite">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}

export function PasswordField({
  name = "password",
  label = "Passphrase",
  hint,
}: {
  name?: string;
  label?: string;
  hint?: string;
}) {
  const [shown, setShown] = useState(false);
  return (
    <div className="field">
      <label htmlFor={name}>{label}</label>
      <div className="inline" style={{ gap: "var(--s-2)", flexWrap: "nowrap" }}>
        <input id={name} name={name} type={shown ? "text" : "password"} required autoComplete="current-password" />
        <button
          type="button"
          className="btn ghost"
          onClick={() => setShown((v) => !v)}
          aria-pressed={shown}
        >
          {shown ? "Hide" : "Show"}
        </button>
      </div>
      {hint ? <p className="hint">{hint}</p> : null}
    </div>
  );
}

export function ActionButton({
  run,
  label,
  busyLabel = "Working…",
  variant = "",
}: {
  run: () => Promise<ActionResult>;
  label: string;
  busyLabel?: string;
  variant?: string;
}) {
  const [state, setState] = useState<ActionResult | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <span className="inline">
      <button
        className={`btn ${variant}`}
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            setState(await run());
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? busyLabel : label}
      </button>
      {state?.message ? (
        <span className="hint" role="status" aria-live="polite">
          {state.message}
        </span>
      ) : null}
    </span>
  );
}
