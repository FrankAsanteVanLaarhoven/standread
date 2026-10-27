"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { submitAccessRequestAction } from "@/lib/actions";
import type { RequestMode } from "@/lib/types";

/**
 * Asking for a plan. Never buying one.
 *
 * There is no billing, so there is no checkout, and no wording here implies
 * otherwise: a member requests access and a human decides. "Buy now" on a
 * surface with no payment path is the plainest possible version of the
 * capability theatre this milestone exists to remove.
 *
 * **The idempotency key is minted once per form and reused.** A key regenerated
 * on each submit would make the retry a second request, which is precisely what
 * durable idempotency is for — a member who double-clicks, or whose connection
 * drops after the write and before the response, must end up with one request.
 * Holding it in a ref rather than state keeps it stable across re-renders.
 */

const KIND_BY_MODE: Record<string, "upgrade-requests" | "professional-access" | "enterprise-contact"> = {
  PROFESSIONAL: "professional-access",
  ENTERPRISE: "enterprise-contact",
};

function mint(): string {
  // `crypto.randomUUID` is available in every browser this application
  // supports; the fallback keeps the control usable rather than throwing on an
  // older one, and collision risk on a per-intent key is not meaningful.
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `key-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
}

/**
 * One key per intention, for as long as the intention lasts.
 *
 * A `useRef` alone is not enough and the browser journeys proved it: a
 * successful submit refreshes the route, React remounts this component, the ref
 * re-initialises, and the next submit carries a *different* key — so a member
 * who submits twice ends up with two requests, which is exactly what durable
 * idempotency exists to prevent.
 *
 * `sessionStorage` is the right lifetime. It survives remounts and reloads, so
 * a repeat of the same ask is the same ask; it is per-tab, so two tabs are
 * genuinely two intentions; and it ends with the tab, so a member returning
 * tomorrow is not permanently bound to a key they cannot see.
 *
 * Keyed by request kind and plan, which is the same scope the backend's
 * uniqueness constraint uses. Anything narrower would deduplicate things that
 * are not duplicates.
 */
function stableKey(kind: string, planId: string): string {
  const name = `nqfin:access-request:${kind}:${planId}`;
  if (typeof sessionStorage === "undefined") return mint();
  const existing = sessionStorage.getItem(name);
  if (existing) return existing;
  const created = mint();
  sessionStorage.setItem(name, created);
  return created;
}

export function RequestAccessControl({
  planId,
  planName,
  requestMode,
  csrf,
}: {
  planId: string;
  planName: string;
  requestMode: RequestMode;
  csrf: string;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const kind = KIND_BY_MODE[planId] ?? "upgrade-requests";
  // Read lazily: sessionStorage is not available during server rendering.
  const key = useRef<string | null>(null);

  if (requestMode === "NONE") return null;

  const isSales = requestMode === "CONTACT_SALES";

  function submit(form: FormData) {
    setError(null);
    setConflict(false);
    startTransition(async () => {
      const result = await submitAccessRequestAction({
        kind,
        csrf,
        idempotency_key: (key.current ??= stableKey(kind, planId)),
        requested_tier: planId,
        reason: String(form.get("reason") ?? "") || undefined,
        organisation_name: String(form.get("organisation_name") ?? "") || undefined,
        contact_context: String(form.get("contact_context") ?? "") || undefined,
      });

      if (!result.ok) {
        // A conflict is a specific, actionable answer and must not be flattened
        // into "something went wrong": it means this key already carries a
        // different request, and the member needs to know that rather than
        // retrying into the same wall.
        setConflict(result.code === "IDEMPOTENCY_CONFLICT");
        setError(result.message ?? "The server refused this request.");
        return;
      }
      setOpen(false);
      router.refresh();
    });
  }

  if (!open) {
    return (
      <button type="button" className="btn" onClick={() => setOpen(true)}>
        {isSales ? `Contact sales about ${planName}` : `Request ${planName} access`}
      </button>
    );
  }

  return (
    <form action={submit} className="stack" style={{ marginTop: "var(--s-3)" }}>
      {conflict ? (
        <p className="warn blocking">
          <span className="tagword">Conflict</span>
          <span>
            This form already submitted a different request. Reload the page to start a new one —
            reusing the same key with changed details would quietly replace what you sent before.
          </span>
        </p>
      ) : error ? (
        <p className="warn caution">
          <span className="tagword">Refused</span>
          <span>{error}</span>
        </p>
      ) : null}

      <div className="field">
        <label htmlFor={`reason-${planId}`}>Why do you need this?</label>
        <input id={`reason-${planId}`} name="reason" type="text" maxLength={2000} />
      </div>

      {isSales ? (
        <>
          <div className="field">
            <label htmlFor={`org-${planId}`}>Organisation</label>
            <input id={`org-${planId}`} name="organisation_name" type="text" maxLength={200} />
          </div>
          <div className="field">
            <label htmlFor={`ctx-${planId}`}>How should we reach you?</label>
            <input id={`ctx-${planId}`} name="contact_context" type="text" maxLength={2000} />
          </div>
        </>
      ) : null}

      <div className="inline" style={{ gap: "var(--s-2)" }}>
        <button className="btn primary" type="submit" disabled={pending} aria-busy={pending}>
          {pending ? "Submitting…" : isSales ? "Send to sales" : "Submit request"}
        </button>
        <button className="btn" type="button" onClick={() => setOpen(false)} disabled={pending}>
          Cancel
        </button>
      </div>
      <p className="empty">
        This records a request. It does not change your plan, and there is nothing to pay —
        billing does not exist yet.
      </p>
    </form>
  );
}
