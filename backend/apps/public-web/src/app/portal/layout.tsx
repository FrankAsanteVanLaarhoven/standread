import { redirect } from "next/navigation";

import { MissionCommand, type Command } from "@/components/workspace/MissionCommand";
import { WorkspaceDock } from "@/components/workspace/Dock";
import { StatusBar } from "@/components/workspace/shell";
import { logoutAction } from "@/lib/actions";
import { currentCustomer } from "@/lib/client";

export const dynamic = "force-dynamic";

/**
 * The workspace shell.
 *
 * One navigation system, one persistent status bar, one command surface — and
 * nothing else that stays on screen regardless of what you are doing. Everything
 * a member might occasionally want (search, filters, actions, evidence) arrives
 * when it is relevant and leaves when the task ends.
 *
 * What replaced what: a media-discovery layout with a permanent left sidebar of
 * ten settings routes, a permanently-disabled global search box, and a canvas of
 * card rows. The sidebar became a six-item dock of genuine contexts, the search
 * box became the command surface, and the card rows became one object rendered
 * in the unified anatomy. The sidebar's "Not built yet" list is gone: a
 * permanent column advertising six unbuilt features is clutter that never
 * resolves, and the same information now sits inside the one context that is
 * actually about the future — the planned band on the Space canvas.
 */

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const customer = await currentCustomer();
  if (!customer) redirect("/login");

  const tierWord = customer.membership_tier.replace(/_/g, " ");

  /**
   * Persistent status. These three facts survive every context transition
   * because each is one a member can act wrongly on if they miss it: what tier
   * they are on, whether the account is in good standing, and — stated plainly
   * — that no licensed video applies to this account. The last is the one a
   * product is most tempted to leave out.
   */
  const status = [
    { label: "Membership", value: tierWord, tone: "verified" as const },
    {
      label: "Account",
      value: customer.status.replace(/_/g, " "),
      tone: customer.status === "active" ? ("verified" as const) : ("caution" as const),
    },
    { label: "Licensed video", value: "None applies", tone: "neutral" as const },
  ];

  /**
   * The command surface's destinations. Every one is a route that exists.
   *
   * Entity, claim and source search go through the customer-safe facade at
   * `/v1/customer-intelligence/*`. The portal has no client method for the
   * internal family at all, so "a customer cannot reach editorial routes" is a
   * property of the code rather than a convention. Match search stays absent
   * and labelled, because the match domain does not exist yet and a box that
   * silently returned nothing would read as "NQ-FIN holds no data".
   */
  const commands: readonly Command[] = [
    { id: "space", label: "My Football Intelligence Space", group: "Contexts", href: "/portal" },
    { id: "rights", label: "Rights and entitlements", group: "Contexts", href: "/portal/rights" },
    { id: "wall", label: "Live wall capacity", group: "Contexts", href: "/portal/wall" },
    { id: "providers", label: "Sources and providers", group: "Contexts", href: "/portal/providers" },
    { id: "sessions", label: "Devices and sessions", group: "Contexts", href: "/portal/sessions" },
    { id: "membership", label: "Membership and plans", group: "Contexts", href: "/portal/membership" },
    { id: "account", label: "Account", group: "Contexts", href: "/portal/account" },
    { id: "reports", label: "Reports", group: "Contexts", href: "/portal/reports" },
    {
      id: "evidence",
      label: "Open the evidence rail",
      group: "Surfaces",
      href: "/portal?ev=1",
      hint: "ev",
    },
    {
      id: "intelligence",
      label: "Search entities, claims and sources",
      group: "Intelligence",
      href: "/portal?context=intelligence",
      hint: "⌕",
    },
    {
      id: "match-search",
      label: "Search matches, fixtures and line-ups",
      group: "Not yet built",
      blockedBy: "arrives with the match domain in M6.5",
    },
  ];

  return (
    <div className="ws">
      <StatusBar items={status} />
      <WorkspaceDock />
      <main className="ws-canvas" id="main">
        {children}
        {/* Sign-out lives at the end of the canvas rather than in permanent
            chrome. It is used once per session; a permanently visible control
            for it costs status-bar space that rights state needs more. */}
        <form
          action={async () => {
            "use server";
            await logoutAction(customer.csrf_token);
          }}
        >
          <button className="btn ghost" type="submit">
            Sign out
          </button>
        </form>
      </main>
      <MissionCommand commands={commands} />
    </div>
  );
}
