"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import {
  disconnectSandboxAction,
  refreshSandboxAction,
  startSandboxLinkAction,
} from "@/lib/actions";

/**
 * The controls the providers context exists for.
 *
 * All three call working, authorised, persisted endpoints that had no way to be
 * reached from the interface. The link control does not report success on its
 * own — it hands off to the consent step, and success is the connection
 * appearing when the member comes back. A control that announced "authorisation
 * started" and then did nothing was the previous behaviour, and it is exactly
 * the fabricated outcome the product rule forbids.
 *
 * Refusals carry the server's own message. Disconnect is confirmed, because it
 * revokes an entitlement and the next rights decision will fail closed.
 */

type Result = { ok: boolean; message?: string };

function useAction(): [
  string | null,
  boolean,
  (run: () => Promise<Result | void>, onDone?: () => void) => void,
  () => void,
] {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const invoke = (run: () => Promise<Result | void>, onDone?: () => void) => {
    setError(null);
    startTransition(async () => {
      // A server action that redirects never returns; anything that comes back
      // is either an explicit refusal or a success with nothing to say.
      const result = (await run()) as Result | undefined;
      if (result && result.ok === false) {
        setError(result.message ?? "The server refused this request.");
        return;
      }
      onDone?.();
    });
  };

  return [error, pending, invoke, () => setError(null)];
}

function Refusal({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  return (
    <span className="inline" style={{ gap: "var(--s-2)" }}>
      <span className="state refused">Refused</span>
      <span className="empty">{message}</span>
      <button type="button" className="eph" style={{ padding: "2px 10px" }} onClick={onDismiss}>
        Dismiss
      </button>
    </span>
  );
}

export function LinkSandboxControl({ csrf }: { csrf: string }) {
  const [error, pending, invoke, dismiss] = useAction();
  if (error) return <Refusal message={error} onDismiss={dismiss} />;

  return (
    <div className="inline" style={{ gap: "var(--s-3)" }}>
      <button
        type="button"
        className="btn primary"
        disabled={pending}
        aria-busy={pending}
        onClick={() => invoke(() => startSandboxLinkAction(csrf))}
      >
        {pending ? "Starting…" : "Connect sandbox provider"}
      </button>
      <span className="empty">
        You will be shown what you are approving before anything is created.
      </span>
    </div>
  );
}

export function ManageSandboxControls({ csrf }: { csrf: string }) {
  const [error, pending, invoke, dismiss] = useAction();
  const [confirming, setConfirming] = useState(false);
  const router = useRouter();

  if (error) return <Refusal message={error} onDismiss={dismiss} />;

  if (confirming) {
    return (
      <span className="inline" style={{ gap: "var(--s-2)" }}>
        <span className="empty">
          Disconnect the sandbox provider? The entitlement is revoked and rights decisions fail
          closed immediately.
        </span>
        <button
          type="button"
          className="eph"
          style={{ padding: "2px 10px" }}
          disabled={pending}
          aria-busy={pending}
          onClick={() =>
            invoke(() => disconnectSandboxAction(csrf), () => {
              setConfirming(false);
              router.refresh();
            })
          }
        >
          {pending ? "Disconnecting…" : "Confirm"}
        </button>
        <button
          type="button"
          className="eph"
          style={{ padding: "2px 10px" }}
          disabled={pending}
          onClick={() => setConfirming(false)}
        >
          Cancel
        </button>
      </span>
    );
  }

  return (
    <div className="eph">
      <button
        type="button"
        disabled={pending}
        aria-busy={pending}
        onClick={() => invoke(() => refreshSandboxAction(csrf), () => router.refresh())}
      >
        {pending ? "Refreshing…" : "Refresh entitlement"}
      </button>
      <span className="div" aria-hidden="true" />
      <button type="button" disabled={pending} onClick={() => setConfirming(true)}>
        Disconnect
      </button>
    </div>
  );
}
