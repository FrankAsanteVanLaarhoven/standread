import { repository } from "@/lib/server/repository"
import { json } from "@/lib/server/http"
import type { MultiviewPreset } from "@/lib/contracts"

const ALLOWED: MultiviewPreset[] = [1, 2, 4, 6, 9, 12, 16, 20]

export async function GET(req: Request) {
  const url = new URL(req.url)
  const rawLayout = Number(url.searchParams.get("layout") ?? "9")
  const preset = (ALLOWED.includes(rawLayout as MultiviewPreset) ? rawLayout : 9) as MultiviewPreset
  const master = url.searchParams.get("master")
  const screens = (url.searchParams.get("screens") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
  const env = await repository.multiview(preset, master, screens)
  return json(env, 5)
}
