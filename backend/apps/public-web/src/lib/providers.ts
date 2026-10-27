/** The only provider with an integration, named for what it is.
 *
 * A plain module rather than a constant in `actions.ts`, because that file is
 * `"use server"` and may export nothing but async functions — every export
 * there becomes a callable endpoint.
 *
 * A placeholder named `sky` or `dazn` in a codebase is eventually read as
 * evidence that an integration exists. There is none, and each would require a
 * signed agreement.
 */
export const SANDBOX_PROVIDER = "sandbox-provider";
