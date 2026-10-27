export type NewsRow = {
  id: string
  title: string
  publishedAt?: string | null
}

/**
 * One row per article.
 *
 * The same link can arrive twice when a feed re-headlines it. Those rows share
 * an id. Two feeds can also repeat a headline under different ids. The newest
 * dated row is the one that stays.
 */
export function dedupeNews<T extends NewsRow>(items: readonly T[]): T[] {
  const sorted = [...items].sort((a, b) => (b.publishedAt ?? "").localeCompare(a.publishedAt ?? ""))
  const seenId = new Set<string>()
  const seenTitle = new Set<string>()
  const unique: T[] = []
  for (const item of sorted) {
    const title = item.title.trim().toLowerCase()
    if (seenId.has(item.id) || (title && seenTitle.has(title))) continue
    seenId.add(item.id)
    if (title) seenTitle.add(title)
    unique.push(item)
  }
  return unique
}
