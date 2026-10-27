import { readingHtml, readingText, type MatchReading } from "./reading"

const KEY = "standread.reality.reports.v1"
const MAX = 12

export type StoredReading = {
  id: string
  savedAt: string
  title: string
  document: MatchReading
}

function slug(value: string) {
  return (value || "reading").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60)
}

function readStore(): StoredReading[] {
  if (typeof localStorage === "undefined") return []
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? "[]") as StoredReading[]
    return Array.isArray(parsed) ? parsed.filter((item) => item?.document?.document === "standread.match-reading") : []
  } catch {
    return []
  }
}

function writeStore(rows: StoredReading[]) {
  if (typeof localStorage === "undefined") return
  localStorage.setItem(KEY, JSON.stringify(rows.slice(0, MAX)))
}

export function loadReadings(): StoredReading[] {
  return readStore()
}

export function saveReading(doc: MatchReading): StoredReading[] {
  const row: StoredReading = {
    id: `${doc.fixture.fixtureId}-${doc.generatedAt}`,
    savedAt: doc.generatedAt,
    title: `${doc.fixture.home} v ${doc.fixture.away}`,
    document: doc,
  }
  const next = [row, ...readStore().filter((item) => item.id !== row.id)].slice(0, MAX)
  writeStore(next)
  return next
}

export function removeReading(id: string): StoredReading[] {
  const next = readStore().filter((item) => item.id !== id)
  writeStore(next)
  return next
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}

export function downloadReading(doc: MatchReading, kind: "json" | "html") {
  const name = slug(`${doc.fixture.home}-v-${doc.fixture.away}-reading`)
  if (kind === "json") {
    triggerDownload(new Blob([JSON.stringify(doc, null, 2)], { type: "application/json" }), `${name}.json`)
    return
  }
  triggerDownload(new Blob([readingHtml(doc)], { type: "text/html" }), `${name}.html`)
}

export async function shareReading(doc: MatchReading): Promise<"shared" | "copied" | "downloaded" | "cancelled"> {
  const text = readingText(doc)
  const filename = `${slug(`${doc.fixture.home}-v-${doc.fixture.away}-reading`)}.json`
  const file = new File([JSON.stringify(doc, null, 2)], filename, { type: "application/json" })
  const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean }
  try {
    if (nav.share && nav.canShare?.({ files: [file] })) {
      await nav.share({ title: `${doc.fixture.home} v ${doc.fixture.away}`, text, files: [file] })
      return "shared"
    }
    if (nav.share) {
      await nav.share({ title: `${doc.fixture.home} v ${doc.fixture.away}`, text })
      return "shared"
    }
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return "cancelled"
  }
  try {
    await navigator.clipboard.writeText(text)
    return "copied"
  } catch {
    downloadReading(doc, "json")
    return "downloaded"
  }
}
