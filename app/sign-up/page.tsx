import { AuthShell } from "@/components/auth/auth-shell"
import { SetupNotice } from "@/components/auth/setup-notice"
import { SignUpFlow } from "@/components/auth/sign-up-flow"
import { auth, isAuthConfigured } from "@/lib/auth"
import { headers } from "next/headers"
import { redirect } from "next/navigation"

export default async function SignUpPage() {
  if (isAuthConfigured) {
    const session = await auth.api.getSession({ headers: await headers() })
    if (session?.user) redirect("/app")
  }

  return (
    <AuthShell
      title="Join the platform"
      subtitle="A couple of quick questions so we can set you up with the right tools."
      wide
    >
      {isAuthConfigured ? <SignUpFlow /> : <SetupNotice />}
    </AuthShell>
  )
}
