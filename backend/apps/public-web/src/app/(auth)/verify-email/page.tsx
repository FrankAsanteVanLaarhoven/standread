import Link from "next/link";

import { AccountForm } from "@/components/forms";
import { verifyEmailAction } from "@/lib/actions";

export const dynamic = "force-dynamic";

export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = (await searchParams).token;
  const token = (Array.isArray(raw) ? raw[0] : raw) ?? "";
  return (
    <>
      <h1>Verify your email</h1>
      <p className="lede">
        Verification is what lets you link a content provider. Linking delegates authority against
        your broadcaster account, so it waits until the address is proven.
      </p>
      <AccountForm action={verifyEmailAction} submitLabel="Verify" busyLabel="Verifying…">
        <div className="field">
          <label htmlFor="token">Verification code</label>
          <input id="token" name="token" type="text" defaultValue={token} required />
          <p className="hint">Taken from your verification link. It works once and then expires.</p>
        </div>
      </AccountForm>
      <div className="auth-foot">
        <Link href="/login">Back to sign in</Link>
      </div>
    </>
  );
}
