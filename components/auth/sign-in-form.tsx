"use client"

import { NeonButton } from "@/components/os/ui"
import { signIn } from "@/lib/auth-client"
import { Loader2 } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState } from "react"
import { AuthField } from "./auth-field"

export function SignInForm() {
  const router = useRouter()
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setLoading(true)
    const { error } = await signIn.email({ email, password })
    setLoading(false)
    if (error) {
      setError(error.message ?? "Could not sign in. Check your details and try again.")
      return
    }
    router.push("/app")
    router.refresh()
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <AuthField label="Email" type="email" value={email} onChange={setEmail} autoComplete="email" required />
      <AuthField
        label="Password"
        type="password"
        value={password}
        onChange={setPassword}
        autoComplete="current-password"
        required
      />
      {error && (
        <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {error}
        </p>
      )}
      <NeonButton type="submit" disabled={loading} aria-label="Sign in" aria-busy={loading} className="w-full">
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Sign in"}
      </NeonButton>
      <p className="text-center text-xs text-muted-foreground">
        New here?{" "}
        <Link href="/sign-up" className="text-primary hover:underline">
          Create an account
        </Link>
      </p>
    </form>
  )
}
