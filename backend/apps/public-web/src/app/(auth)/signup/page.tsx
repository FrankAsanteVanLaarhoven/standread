import Link from "next/link";

import { AccountForm, PasswordField } from "@/components/forms";
import { signupAction } from "@/lib/actions";

export const dynamic = "force-dynamic";

export default function SignupPage() {
  return (
    <>
      <h1>Create your account</h1>
      <p className="lede">Free membership. Scores, commentary and basic analysis from the start.</p>
      <AccountForm action={signupAction} submitLabel="Create account" busyLabel="Creating…">
        <div className="field">
          <label htmlFor="display_name">Name</label>
          <input id="display_name" name="display_name" type="text" autoComplete="name" />
        </div>
        <div className="field">
          <label htmlFor="email">Email</label>
          <input id="email" name="email" type="email" required autoComplete="email" />
        </div>
        <PasswordField
          label="Passphrase"
          hint="At least 12 characters. Length is the only rule — it is the thing that costs an attacker something."
        />
      </AccountForm>
      <div className="auth-foot">
        <span>
          Already have an account? <Link href="/login">Sign in</Link>
        </span>
      </div>
    </>
  );
}
