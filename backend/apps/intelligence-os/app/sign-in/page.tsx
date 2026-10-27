import { AuthShell } from "@/components/auth/auth-shell"
import { SetupNotice } from "@/components/auth/setup-notice"
import { SignInForm } from "@/components/auth/sign-in-form"
import { auth, isAuthConfigured } from "@/lib/auth"
import { headers } from "next/headers"
import { redirect } from "next/navigation"

export default async function SignInPage() {
  if (isAuthConfigured) {
    const session = await auth.api.getSession({ headers: await headers() })
    if (session?.user) redirect("/app")
  }

  return (
    <AuthShell title="Welcome back" subtitle="Sign in to your intelligence workspace.">
      {isAuthConfigured ? <SignInForm /> : <SetupNotice />}
    </AuthShell>
  )
}
