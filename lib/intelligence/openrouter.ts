// OpenRouter is the model link for a hypothesis reading.
// The key stays on the server. A reading may use only the packet it is given.

export const OPENROUTER_CHAT_URL = "https://openrouter.ai/api/v1/chat/completions"

/** Aliases from the OpenRouter quickstart and latest-resolution guide. */
export const MODEL_CHOICES: { id: string; label: string }[] = [
  { id: "~openai/gpt-sol-latest", label: "OpenAI GPT, latest" },
  { id: "~anthropic/claude-sonnet-latest", label: "Anthropic Claude Sonnet, latest" },
  { id: "~anthropic/claude-opus-latest", label: "Anthropic Claude Opus, latest" },
]

const SLUG = /^~?[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._:-]*$/i

export interface ReadingPacket {
  lens: string
  hypothesis: string
  home: string
  away: string
  homeCount: number
  awayCount: number
  formation: string | null
  view: "2d" | "3d"
  annotations: number
}

export interface ModelChoice {
  id: string
  label: string
}

export function isModelSlug(value: string): boolean {
  return SLUG.test(value) && value.length <= 80
}

export function modelChoices(envModel?: string | null): ModelChoice[] {
  const extra = envModel?.trim() ?? ""
  if (!extra || !isModelSlug(extra) || MODEL_CHOICES.some((choice) => choice.id === extra)) {
    return MODEL_CHOICES
  }
  return [{ id: extra, label: extra }, ...MODEL_CHOICES]
}

export function defaultModel(envModel?: string | null): string {
  const choices = modelChoices(envModel)
  const wanted = envModel?.trim() ?? ""
  if (wanted && choices.some((choice) => choice.id === wanted)) return wanted
  return choices[0].id
}

export function resolveModel(requested: string | undefined, envModel?: string | null): string {
  const choices = modelChoices(envModel)
  const wanted = requested?.trim() ?? ""
  if (choices.some((choice) => choice.id === wanted)) return wanted
  return defaultModel(envModel)
}

function clip(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, max) : ""
}

function count(value: unknown, max: number): number {
  const n = typeof value === "number" ? value : Number(value)
  if (!Number.isFinite(n)) return 0
  return Math.max(0, Math.min(max, Math.round(n)))
}

/** Keep only the board facts the desk already holds. Extra fields are dropped. */
export function readingPacket(input: {
  lens?: unknown
  hypothesis?: unknown
  context?: {
    home?: unknown
    away?: unknown
    homeCount?: unknown
    awayCount?: unknown
    formationLabel?: unknown
    view?: unknown
    annotations?: unknown
  } | null
}): ReadingPacket | null {
  const context = input.context
  if (!context) return null
  const home = clip(context.home, 80)
  const away = clip(context.away, 80)
  if (!home || !away) return null
  const view = context.view === "3d" ? "3d" : "2d"
  return {
    lens: clip(input.lens, 40) || "coach",
    hypothesis: clip(input.hypothesis, 500),
    home,
    away,
    homeCount: count(context.homeCount, 30),
    awayCount: count(context.awayCount, 30),
    formation: clip(context.formationLabel, 40) || null,
    view,
    annotations: count(context.annotations, 100),
  }
}

const SYSTEM = [
  "You are the Standread reading desk.",
  "You receive one JSON packet and write a short reading of the analyst's hypothesis.",
  "Use only facts that appear in the packet.",
  "Do not invent a score, a minute, a player location, a shot, an xG value, a fee, or an event.",
  "If the packet does not contain a fact, say it is not in the packet.",
  "The board counts are formation pieces, not a tracked lineup.",
  "Call the result a model reading of a hypothesis. Do not call it an observation.",
  "Use at most 120 words.",
].join(" ")

export function readingMessages(packet: ReadingPacket): { role: "system" | "user"; content: string }[] {
  return [
    { role: "system", content: SYSTEM },
    { role: "user", content: JSON.stringify(packet) },
  ]
}

function messageText(content: unknown): string {
  if (typeof content === "string") return content.trim()
  if (!Array.isArray(content)) return ""
  return content
    .map((part) => (part && typeof part === "object" && "text" in part && typeof part.text === "string" ? part.text : ""))
    .join("")
    .trim()
}

export async function requestModelReading(options: {
  apiKey: string
  model: string
  packet: ReadingPacket
  siteUrl: string
  fetchImpl?: typeof fetch
}): Promise<{ ok: true; model: string; text: string } | { ok: false; note: string }> {
  const key = options.apiKey.trim()
  if (!key) return { ok: false, note: "OPENROUTER_API_KEY is not set." }
  const model = isModelSlug(options.model) ? options.model : defaultModel(null)
  const call = options.fetchImpl ?? fetch
  try {
    const response = await call(OPENROUTER_CHAT_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        "HTTP-Referer": options.siteUrl,
        "X-OpenRouter-Title": "Standread",
      },
      body: JSON.stringify({
        model,
        messages: readingMessages(options.packet),
        max_tokens: 400,
      }),
      signal: AbortSignal.timeout(20_000),
    })
    if (!response.ok) return { ok: false, note: "OpenRouter did not return a reading. Try again." }
    const body = (await response.json()) as { model?: unknown; choices?: { message?: { content?: unknown } }[] }
    const text = messageText(body.choices?.[0]?.message?.content).slice(0, 1500)
    if (!text) return { ok: false, note: "OpenRouter returned an empty reading. Try again." }
    const served = typeof body.model === "string" && isModelSlug(body.model) ? body.model : model
    return { ok: true, model: served, text }
  } catch {
    return { ok: false, note: "The model link did not answer. Try again." }
  }
}
