"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { releaseStreamAction, reserveFixtureAction } from "@/lib/actions";

/**
 * The one control the live wall can honestly offer today.
 *
 * Releasing a slot is a real, authorised, persisted operation whose effect is
 * visible in the next capacity reading — the member closes a tile and a video
 * slot comes back. There is deliberately no "open a tile" control beside it:
 * opening one means naming the fixture it is playing, and this application has
 * no authorised read path to a fixture until M6.5. A control that appeared to
 * open something and did not is the fabricated outcome the product rule
 * forbids, and it is the exact mistake the provider controls were built to
 * correct.
 */
export function ReleaseStreamControl({
  slotId,
  csrf,
  label,
}: {
  slotId: string;
  csrf: string;
  label: string;
}) {
  const [message, setMessage] = useState<string | null>(null);
  const [refused, setRefused] = useState(false);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  if (message) {
    return (
      <span className="inline" style={{ gap: "var(--s-2)" }}>
        <span className={refused ? "state refused" : "state verified"}>
          {refused ? "Refused" : "Released"}
        </span>
        <span className="empty">{message}</span>
      </span>
    );
  }

  return (
    <button
      type="button"
      className="eph"
      disabled={pending}
      onClick={() => {
        startTransition(async () => {
          const result = await releaseStreamAction(slotId, csrf);
          setRefused(result.ok === false);
          setMessage(result.message ?? "The server refused this request.");
          // Re-read from the server rather than adjusting a number here. The
          // capacity a member is shown must come from stored leases, or a
          // second tab makes this view confidently wrong.
          router.refresh();
        });
      }}
    >
      {pending ? "Releasing…" : label}
    </button>
  );
}

/**
 * Open a tile: decide and reserve in one server call.
 *
 * The backend remains authoritative for the race. Disabling this button while
 * a request is in flight prevents a duplicate *gesture*; it is not the
 * concurrency control, and it must never be mistaken for one — two members, two
 * tabs or two devices contend at the database, where a unique index over the
 * grant's slot indexes decides.
 */
export function ReserveFixtureControl({
  fixtureId,
  competitionId,
  jurisdiction,
  csrf,
  deviceId,
}: {
  fixtureId: string;
  competitionId: string;
  jurisdiction: string;
  csrf: string;
  deviceId?: string;
}) {
  const [message, setMessage] = useState<string | null>(null);
  const [refused, setRefused] = useState(false);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  if (message) {
    return (
      <span className="inline" style={{ gap: "var(--s-2)" }}>
        <span className={refused ? "state caution" : "state verified"}>
          {refused ? "Not playing" : "Playing"}
        </span>
        <span className="empty">{message}</span>
      </span>
    );
  }

  return (
    <button
      type="button"
      className="eph"
      disabled={pending}
      onClick={() => {
        startTransition(async () => {
          const result = await reserveFixtureAction(
            { fixtureId, competitionId, jurisdiction, deviceId },
            csrf,
          );
          setRefused(result.ok === false || result.reserved !== true);
          setMessage(result.message ?? "The server refused this request.");
          router.refresh();
        });
      }}
    >
      {pending ? "Opening…" : "Open stream"}
    </button>
  );
}
