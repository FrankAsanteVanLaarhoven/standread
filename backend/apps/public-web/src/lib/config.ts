import "server-only";

/**
 * Server-only configuration.
 *
 * The backend base URL never reaches the browser. Not because the URL is
 * secret, but because the moment a client component can read one value from
 * here, the next value somebody adds beside it goes to the browser too.
 */

export class ConfigurationError extends Error {}

export interface Config {
  readonly apiBaseUrl: string;
  readonly secureCookies: boolean;
}

export function loadConfig(): Config {
  const apiBaseUrl = process.env.NQFIN_API_BASE_URL;
  if (!apiBaseUrl) {
    // Fails loudly rather than defaulting to localhost. A deployment silently
    // pointed at nothing would render every page as "you have no entitlements",
    // which is indistinguishable from a correct answer.
    throw new ConfigurationError(
      "NQFIN_API_BASE_URL is not set. This application renders backend decisions " +
        "and has none to render without it.",
    );
  }
  return {
    apiBaseUrl: apiBaseUrl.replace(/\/$/, ""),
    secureCookies: process.env.NQFIN_SECURE_COOKIES !== "false",
  };
}
