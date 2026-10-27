import Link from "next/link";

import { AccountForm, PasswordField } from "@/components/forms";
import { loginAction } from "@/lib/actions";

export const dynamic = "force-dynamic";

export default function LoginPage() {
  return (
    <>
      <h1>Sign in to NQ-FIN</h1>
      <p className="lede">Your membership controls the tools. Content rights are separate.</p>
      <AccountForm action={loginAction} submitLabel="Sign in" busyLabel="Signing in…">
        <div className="field">
          <label htmlFor="email">Email</label>
          <input id="email" name="email" type="email" required autoComplete="email" />
        </div>
        <PasswordField />
      </AccountForm>
      <div className="auth-foot">
        <Link href="/forgot-password">Forgot your passphrase?</Link>
        <span>
          No account? <Link href="/signup">Create one</Link>
        </span>
        <p className="hint" style={{ marginTop: "var(--s-3)" }}>
          NQ-FIN never asks for a broadcaster password. Providers are linked from inside your
          account, by signing in with the provider directly.
        </p>
      </div>
    </>
  );
}
