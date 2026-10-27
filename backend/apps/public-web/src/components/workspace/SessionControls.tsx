"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { revokeSessionAction } from "@/lib/actions";

/**
 * Signing a device out.
 *
 * The sessions context listed every session and offered no way to end one,
 * which made it a report rather than a control — and "what is signed in as me"
 * is a question people ask precisely when they want to act on the answer.
 *
 * Three states are rendered because all three are real: in flight, refused with
 * the backend's own reason, and done. A control that shows only success is one
 * that will eventually claim an operation happened when it did not, which is
 * the failure this whole increment exists to remove.
 *
 * Revoking the **current** session is a sign-out, so it is confirmed separately
 * and says so — a member who ends their own session and lands on the sign-in
 * page without warning will read it as being logged out by a fault.
 */
export function RevokeSessionControl({
  sessionId,
  csrf,
  isCurrent,
  label,
}: {
  sessionId: string;
  csrf: string;
  isCurrent: boolean;
  label: string;
}) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function revoke() {
    setError(null);
    startTransition(async () => {
      const result = await revokeSessionAction(sessionId, csrf);
      if (!result.ok) {
        // Never left blank. A refusal with no reason reads as a fault in the
        // product rather than a decision the server made.
        setError(result.message ?? "The server refused this request.");
        setConfirming(false);
        return;
      }
      // The server is the authority on what is now revoked. Refreshing re-reads
      // the list rather than removing the row locally, so the interface cannot
      // show a device as signed out that the API still accepts.
      router.refresh();
      setConfirming(false);
    });
  }

  if (error) {
    return (
      <span className="inline" style={{ gap: "var(--s-2)" }}>
        <span className="state refused">Not revoked</span>
        <span className="empty">{error}</span>
        <button type="button" className="eph" style={{ padding: "2px 10px" }} onClick={() => setError(null)}>
          Try again
        </button>
      </span>
    );
  }

  if (!confirming) {
    return (
      <button
        type="button"
        className="eph"
        style={{ padding: "2px 10px" }}
        onClick={() => setConfirming(true)}
        disabled={pending}
      >
        {isCurrent ? "Sign out this device" : "Revoke"}
      </button>
    );
  }

  return (
    <span className="inline" style={{ gap: "var(--s-2)" }}>
      <span className="empty">
        {isCurrent
          ? "This is the device you are using. Signing it out ends this session."
          : `End the session on ${label}? It loses access immediately.`}
      </span>
      <button
        type="button"
        className="eph"
        style={{ padding: "2px 10px" }}
        onClick={revoke}
        disabled={pending}
        aria-busy={pending}
      >
        {pending ? "Revoking…" : "Confirm"}
      </button>
      <button
        type="button"
        className="eph"
        style={{ padding: "2px 10px" }}
        onClick={() => setConfirming(false)}
        disabled={pending}
      >
        Cancel
      </button>
    </span>
  );
}
