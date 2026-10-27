import "server-only";

import { ApiError } from "@/lib/client";
import type { Outcome } from "@/components/intelligence/contexts";
import type { CapabilityRefusal } from "@/lib/intelligence";

/**
 * Run a facade call and separate a tier refusal from a fault.
 *
 * These are different answers and a member can act on only one of them. A 403
 * on tier grounds means "a different membership returns this"; anything else
 * means the product failed. Collapsing them would tell somebody to upgrade when
 * the server is broken, or the reverse.
 */
export async function facadeCall<T>(run: () => Promise<T>): Promise<Outcome<T>> {
  try {
    return { ok: true, value: await run() };
  } catch (error) {
    if (error instanceof ApiError && error.code === "INTELLIGENCE_CAPABILITY_NOT_IN_TIER") {
      return {
        ok: false,
        refusal: {
          code: "INTELLIGENCE_CAPABILITY_NOT_IN_TIER",
          detail: error.userFacing,
          // Carried from the failure body rather than blanked. Empty strings
          // rendered as an explanation with the two facts a member can act on
          // silently missing.
          capability: error.field("capability") ?? "",
          membership_tier: error.field("membership_tier") ?? "",
        } satisfies CapabilityRefusal,
      };
    }
    if (error instanceof ApiError) return { ok: false, error };
    throw error;
  }
}
