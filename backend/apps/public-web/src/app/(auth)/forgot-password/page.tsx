import Link from "next/link";

import { AccountForm } from "@/components/forms";
import { requestResetAction } from "@/lib/actions";

export const dynamic = "force-dynamic";

export default function ForgotPasswordPage() {
  return (
    <>
      <h1>Reset your passphrase</h1>
      <p className="lede">
        We answer the same way whether or not an account exists at that address. That is
        deliberate — anything else would let somebody test which addresses are registered.
      </p>
      <AccountForm action={requestResetAction} submitLabel="Send reset link" busyLabel="Sending…">
        <div className="field">
          <label htmlFor="email">Email</label>
          <input id="email" name="email" type="email" required autoComplete="email" />
        </div>
      </AccountForm>
      <div className="auth-foot">
        <Link href="/login">Back to sign in</Link>
      </div>
    </>
  );
}
