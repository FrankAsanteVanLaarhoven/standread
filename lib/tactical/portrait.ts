/** Hosts whose published portraits may be shown on the tactical board. */
const PORTRAIT_HOSTS = [
  "https://r2.thesportsdb.com/images/",
  "https://www.thesportsdb.com/images/",
  "https://resources.premierleague.com/premierleague/photos/",
]

/** Same-origin portrait URL. The browser does not fetch the image host directly. */
export function portraitSrc(url: string | null | undefined): string | null {
  if (!url || !PORTRAIT_HOSTS.some((host) => url.startsWith(host))) return null
  return `/api/tactical/portrait?src=${encodeURIComponent(url)}`
}

export function allowedPortrait(url: string | null | undefined): url is string {
  return portraitSrc(url) != null
}
