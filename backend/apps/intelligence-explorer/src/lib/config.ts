import "server-only";

/**
 * Configuration, read once and only on the server.
 *
 * `server-only` is imported for its side effect: if any client component ever
 * pulls this module in, the build fails rather than shipping the key to a
 * browser. That is a compile-time guarantee rather than a review convention,
 * and it is the reason this file exists separately from the client.
 */

export class ConfigurationError extends Error {}

export interface ExplorerConfig {
  readonly baseUrl: string;
  readonly apiKey: string;
}

/**
 * Fail loudly when unconfigured.
 *
 * An explorer that started without credentials would render "no data" on every
 * panel, which is indistinguishable from a deployment that genuinely holds
 * nothing — and this product exists to keep those two apart.
 */
export function loadConfig(): ExplorerConfig {
  const baseUrl = process.env.NQFIN_API_BASE_URL;
  const apiKey = process.env.NQFIN_API_KEY;
  const missing: string[] = [];
  if (!baseUrl) missing.push("NQFIN_API_BASE_URL");
  if (!apiKey) missing.push("NQFIN_API_KEY");
  if (missing.length > 0) {
    throw new ConfigurationError(
      `missing ${missing.join(" and ")}. Run \`nqfin admin bootstrap\` and start the ` +
        `explorer with the issued key. The key is read on the server and never sent to a browser.`,
    );
  }
  return { baseUrl: baseUrl!.replace(/\/$/, ""), apiKey: apiKey! };
}

/** Whether configuration is present, without revealing any of it. */
export function configurationStatus(): { configured: boolean; detail: string } {
  try {
    loadConfig();
    return { configured: true, detail: "server-side credential present" };
  } catch (error) {
    return {
      configured: false,
      detail: error instanceof Error ? error.message : "unknown configuration failure",
    };
  }
}
