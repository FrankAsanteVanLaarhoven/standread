import Link from "next/link";

import { AccountForm, PasswordField } from "@/components/forms";
import { confirmResetAction } from "@/lib/actions";

export const dynamic = "force-dynamic";

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = (await searchParams).token;
  const token = (Array.isArray(raw) ? raw[0] : raw) ?? "";
  return (
    <>
      <h1>Choose a new passphrase</h1>
      <p className="lede">
        Every existing session ends when you do this. You will not be signed in automatically —
        the link may have been read by whoever caused the reset.
      </p>
      <AccountForm action={confirmResetAction} submitLabel="Change passphrase" busyLabel="Saving…">
        <div className="field">
          <label htmlFor="token">Reset code</label>
          <input id="token" name="token" type="text" defaultValue={token} required />
        </div>
        <PasswordField label="New passphrase" hint="At least 12 characters." />
      </AccountForm>
      <div className="auth-foot">
        <Link href="/login">Back to sign in</Link>
      </div>
    </>
  );
}
