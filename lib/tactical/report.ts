"use client"

import { fmtClock, type PitchRecording } from "./recorder"

/* ------------------------------------------------------------------ */
/* Download the raw, portable recording bundle (.json)                 */
/* ------------------------------------------------------------------ */

export function downloadRecording(rec: PitchRecording) {
  const blob = new Blob([JSON.stringify(rec, null, 2)], { type: "application/json" })
  triggerDownload(blob, `${slug(rec.title)}.tactical.json`)
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}

function slug(s: string) {
  return (s || "recording").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60)
}

function esc(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string)
}

/* ------------------------------------------------------------------ */
/* Plain-text summary (used by email + share fallbacks)                */
/* ------------------------------------------------------------------ */

export function summaryText(rec: PitchRecording): string {
  const m = rec.meta
  const lines = [
    `TACTICAL INTELLIGENCE REPORT`,
    `${rec.title}`,
    ``,
    `Fixture: ${m.home} vs ${m.away}${m.score ? `  (${m.score.home}-${m.score.away})` : ""}`,
    `Recorded: ${new Date(rec.createdAt).toLocaleString()}`,
    `Duration: ${fmtClock(rec.durationMs)}`,
    `Motion frames: ${m.frameCount}`,
    `Annotations: ${m.annotations}`,
    `Voice track: ${m.hasAudio ? "included" : "none"}`,
    ``,
    rec.notes ? `Analyst notes:\n${rec.notes}` : `Analyst notes: (none)`,
    ``,
    `— Provenance: analyst sandbox. Positions are a hypothesis, not observed tracking.`,
  ]
  return lines.join("\n")
}

/* ------------------------------------------------------------------ */
/* Intelligence report — standalone printable HTML document            */
/* ------------------------------------------------------------------ */

export function buildReportHtml(rec: PitchRecording): string {
  const m = rec.meta
  const created = new Date(rec.createdAt).toLocaleString()
  const scoreLine = m.score ? `${m.score.home} – ${m.score.away}` : "—"

  const stat = (label: string, value: string) => `
    <div class="stat">
      <div class="stat-v">${esc(value)}</div>
      <div class="stat-l">${esc(label)}</div>
    </div>`

  const audioBlock = rec.audioDataUrl
    ? `<section>
         <h2>Voice track</h2>
         <p class="muted">Embedded audio commentary captured during this session.</p>
         <audio controls src="${rec.audioDataUrl}" style="width:100%;margin-top:8px"></audio>
       </section>`
    : `<section>
         <h2>Voice track</h2>
         <p class="muted">No voice was captured for this session.</p>
       </section>`

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(rec.title)} — Tactical Intelligence Report</title>
<style>
  :root { --ink:#0f1720; --muted:#5b6b7a; --line:#dde5ec; --accent:#0b8a4a; --paper:#ffffff; --panel:#f5f8fa; }
  * { box-sizing: border-box; }
  body { margin:0; background:#eef2f5; color:var(--ink); font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; line-height:1.5; }
  .doc { max-width: 820px; margin: 24px auto; background: var(--paper); border:1px solid var(--line); border-radius:14px; overflow:hidden; }
  header.top { padding: 26px 32px; border-bottom: 3px solid var(--accent); display:flex; justify-content:space-between; align-items:flex-start; gap:16px; }
  .brand { font-size: 11px; letter-spacing: .18em; text-transform: uppercase; color: var(--accent); font-weight: 700; }
  h1 { font-size: 24px; margin: 6px 0 2px; }
  .sub { color: var(--muted); font-size: 13px; }
  .fixture { text-align:right; }
  .fixture .teams { font-size: 16px; font-weight: 700; }
  .fixture .score { font-size: 28px; font-weight: 800; letter-spacing:.04em; }
  .stats { display:grid; grid-template-columns: repeat(4, 1fr); gap:1px; background:var(--line); border-bottom:1px solid var(--line); }
  .stat { background: var(--panel); padding: 16px 18px; }
  .stat-v { font-size: 20px; font-weight: 700; }
  .stat-l { font-size: 11px; text-transform: uppercase; letter-spacing:.08em; color: var(--muted); margin-top: 2px; }
  section { padding: 20px 32px; border-bottom: 1px solid var(--line); }
  h2 { font-size: 13px; text-transform: uppercase; letter-spacing: .1em; color: var(--muted); margin: 0 0 10px; }
  .notes { white-space: pre-wrap; font-size: 14px; }
  .muted { color: var(--muted); font-size: 13px; }
  .timeline { display:flex; align-items:center; gap:8px; }
  .bar { flex:1; height:8px; background:var(--panel); border:1px solid var(--line); border-radius:99px; position:relative; overflow:hidden; }
  .bar > span { position:absolute; inset:0; background: linear-gradient(90deg, var(--accent), #7bdcb0); opacity:.5; }
  footer.foot { padding: 16px 32px; color: var(--muted); font-size: 12px; display:flex; justify-content:space-between; gap:12px; }
  .prov { background:#fff8e6; border:1px solid #f0d99a; color:#7a5c00; padding:10px 14px; border-radius:8px; font-size:12px; }
  @media print {
    body { background:#fff; }
    .doc { border:none; margin:0; max-width:none; border-radius:0; }
    audio { display:none; }
    @page { margin: 14mm; }
  }
</style>
</head>
<body>
  <div class="doc">
    <header class="top">
      <div>
        <div class="brand">Tactical Intelligence Report</div>
        <h1>${esc(rec.title)}</h1>
        <div class="sub">Generated ${esc(created)}</div>
      </div>
      <div class="fixture">
        <div class="teams">${esc(m.home)} v ${esc(m.away)}</div>
        <div class="score">${esc(scoreLine)}</div>
      </div>
    </header>

    <div class="stats">
      ${stat("Duration", fmtClock(rec.durationMs))}
      ${stat("Motion frames", String(m.frameCount))}
      ${stat("Annotations", String(m.annotations))}
      ${stat("Voice", m.hasAudio ? "Included" : "None")}
    </div>

    <section>
      <h2>Session timeline</h2>
      <div class="timeline">
        <span class="muted">0:00</span>
        <div class="bar"><span></span></div>
        <span class="muted">${fmtClock(rec.durationMs)}</span>
      </div>
    </section>

    <section>
      <h2>Analyst notes</h2>
      <div class="notes">${rec.notes ? esc(rec.notes) : '<span class="muted">No notes were added.</span>'}</div>
    </section>

    ${audioBlock}

    <footer class="foot">
      <div class="prov">Provenance: analyst sandbox — positions are a hypothesis, not observed tracking.</div>
      <div>Recording ID<br/>${esc(rec.id)}</div>
    </footer>
  </div>
  <script>window.addEventListener('load', function(){ setTimeout(function(){ try { window.print(); } catch(e){} }, 350); });</script>
</body>
</html>`
}

/** Open the report in a new window and trigger print. Falls back to
 *  downloading the .html file if popups are blocked (e.g. sandboxed iframe). */
export function printReport(rec: PitchRecording) {
  const html = buildReportHtml(rec)
  const w = window.open("", "_blank", "width=900,height=1200")
  if (w && w.document) {
    w.document.open()
    w.document.write(html)
    w.document.close()
    return { ok: true as const }
  }
  // Popup blocked → give them the file so they can open/print it themselves.
  const blob = new Blob([html], { type: "text/html" })
  triggerDownload(blob, `${slug(rec.title)}.report.html`)
  return { ok: false as const, fallback: "download" as const }
}

/* ------------------------------------------------------------------ */
/* Share + email                                                       */
/* ------------------------------------------------------------------ */

export async function shareRecording(rec: PitchRecording): Promise<{ ok: boolean; method: string }> {
  const text = summaryText(rec)
  // Prefer sharing the actual bundle as a file where supported.
  try {
    const file = new File([JSON.stringify(rec)], `${slug(rec.title)}.tactical.json`, { type: "application/json" })
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean }
    if (nav.share && nav.canShare?.({ files: [file] })) {
      await nav.share({ title: rec.title, text, files: [file] })
      return { ok: true, method: "file" }
    }
    if (nav.share) {
      await nav.share({ title: rec.title, text })
      return { ok: true, method: "text" }
    }
  } catch {
    /* user cancelled or unsupported — fall through to clipboard */
  }
  try {
    await navigator.clipboard.writeText(text)
    return { ok: true, method: "clipboard" }
  } catch {
    return { ok: false, method: "none" }
  }
}

export function emailReport(rec: PitchRecording) {
  const subject = `Tactical report — ${rec.title}`
  const body = `${summaryText(rec)}\n\n(Attach the downloaded .tactical.json bundle to include the full replay + voice.)`
  const href = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
  window.location.href = href
}
