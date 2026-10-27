import { allowedPortrait } from "@/lib/tactical/portrait"

export async function GET(req: Request) {
  const src = new URL(req.url).searchParams.get("src")
  if (!allowedPortrait(src)) return new Response("Portrait not available", { status: 400 })
  try {
    const response = await fetch(src, { redirect: "error", next: { revalidate: 86_400 } })
    if (!response.ok) return new Response("Portrait not available", { status: 404 })
    const type = response.headers.get("content-type") ?? ""
    if (!type.startsWith("image/")) return new Response("Portrait not available", { status: 404 })
    const bytes = await response.arrayBuffer()
    if (bytes.byteLength > 2_000_000) return new Response("Portrait not available", { status: 404 })
    return new Response(bytes, {
      headers: {
        "Content-Type": type,
        "Cache-Control": "public, max-age=86400",
      },
    })
  } catch {
    return new Response("Portrait not available", { status: 404 })
  }
}
