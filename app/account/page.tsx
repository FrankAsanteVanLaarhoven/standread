import { AccountPortal } from "@/components/auth/account-portal"
import { AuthShell } from "@/components/auth/auth-shell"
import { SetupNotice } from "@/components/auth/setup-notice"
import { getMyProfile } from "@/app/actions/profile"
import { auth, isAuthConfigured } from "@/lib/auth"
import type { Metadata } from "next"
import { headers } from "next/headers"
import { redirect } from "next/navigation"

export const metadata: Metadata = {
  title: "Account — Standread",
  description: "Choose the Standread plan this server uses.",
  robots: { index: false, follow: false },
}

export default async function AccountPage() {
  if (!isAuthConfigured) {
    return (
      <AuthShell title="Account" subtitle="Manage your plan and profile.">
        <SetupNotice />
      </AuthShell>
    )
  }

  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) redirect("/sign-in")

  const profile = await getMyProfile()

  return (
    <AccountPortal
      name={session.user.name ?? "Member"}
      email={session.user.email ?? ""}
      tier={profile.tier}
      role={profile.role}
      orgName={profile.orgName}
      purpose={profile.purpose}
    />
  )
}
