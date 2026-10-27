"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { useFixture, useScene, useTactical } from "@/lib/client/api"
import {
  buildMatchReading,
  clockLine,
  EMPTY_CONTEXT,
  eventsFor,
  namedPeople,
  observedSample,
  scoreLine,
  type MatchReading,
  type NamedPerson,
  type PublishedContext,
  type PublishedEvent,
  type PublishedPlayer,
  type PublishedStat,
  type ReadingStatus,
} from "@/lib/reality/reading"
import { pitchReadingColumns, resizePitchHeight, resizePitchShare, type RealityLayout } from "@/lib/reality/layout"
import { downloadReading, loadReadings, removeReading, saveReading, shareReading, type StoredReading } from "@/lib/reality/record"
import { PanelControls, PanelGrip, PanelRestore, ShowPanel } from "./panel-resize"
import { ReadingPopup } from "./family/reading-popup"
import { useReading } from "./family/use-reading"
import { DataStateBadge, Label, NeonButton } from "./ui"

type ReadingPayload = {
  events: PublishedEvent[]
  stats: PublishedStat[]
  players: PublishedPlayer[]
  context: PublishedContext
  note: string
}

function statusWord(status: ReadingStatus) {
  if (status === "published") return "Published"
  if (status === "partial") return "Published in part"
  return "Not in the feed"
}

function Portrait({ name, photo, large = false }: { name: string; photo: string | null; large?: boolean }) {
  const [failed, setFailed] = useState(false)
  const letters = name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("")
  const size = large ? "h-16 w-16 text-sm" : "h-10 w-10 text-[10px]"
  return (
    <span className={`relative grid shrink-0 place-items-center overflow-hidden rounded-full border border-border bg-background font-medium ${size}`}>
      {letters}
      {photo && !failed ? (
        <img src={photo} alt="" className="absolute inset-0 h-full w-full object-cover object-top" onError={() => setFailed(true)} />
      ) : null}
    </span>
  )
}

function Emblem({ name, badge, size = 18 }: { name: string; badge: string | null; size?: number }) {
  const [failed, setFailed] = useState(false)
  const letters = name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("")
  const show = Boolean(badge && !failed && badge.startsWith("https://"))
  return (
    <span
      className="relative grid shrink-0 place-items-center overflow-hidden rounded-full border border-border bg-background text-[10px] font-medium"
      style={{ width: size, height: size }}
    >
      {letters}
      {show ? <img src={badge ?? ""} alt="" className="absolute inset-0 h-full w-full object-contain" onError={() => setFailed(true)} /> : null}
    </span>
  )
}

function TeamPlate({ name, badge, side }: { name: string; badge: string | null; side: "Home" | "Away" }) {
  return (
    <div className="flex w-[42%] max-w-40 flex-col items-center gap-1 rounded-xl px-2 py-2 text-center" style={{ backgroundColor: "var(--background)" }}>
      <Emblem name={name} badge={badge} size={36} />
      <span className="line-clamp-3 text-xs font-semibold leading-tight">{name}</span>
      <span className="text-[10px] uppercase tracking-[0.14em] text-muted-foreground">{side}</span>
    </div>
  )
}

export function PitchView({
  fixtureId,
  layout,
  onLayout,
}: {
  fixtureId: string | null
  layout: RealityLayout
  onLayout: (patch: Partial<RealityLayout>) => void
}) {
  const { data: tacticalEnv } = useTactical(fixtureId)
  const { data: sceneEnv } = useScene(fixtureId)
  const { data: fixtureEnv } = useFixture(fixtureId)
  const fixture = fixtureEnv?.data
  const trackingAvailable = tacticalEnv?.data?.trackingAvailable ?? false
  const sample = observedSample(sceneEnv?.data ?? null, trackingAvailable)
  const readingUi = useReading<string>()
  const frameRef = useRef<HTMLDivElement>(null)
  const splitRef = useRef<HTMLDivElement>(null)
  const columns = pitchReadingColumns(layout)
  const showGrip = layout.pitchMode !== "hidden" && layout.readingMode !== "hidden"
  const [payload, setPayload] = useState<ReadingPayload | null>(null)
  const [phase, setPhase] = useState<"idle" | "loading" | "ready">("idle")
  const [stamp, setStamp] = useState("")
  const [saved, setSaved] = useState<StoredReading[]>([])
  const [status, setStatus] = useState("")

  useEffect(() => {
    setSaved(loadReadings())
  }, [])

  useEffect(() => {
    const media = window.matchMedia("(max-width: 1279px)")
    const place = () => {
      if (!media.matches) return
      frameRef.current?.scrollIntoView({ block: "start" })
    }
    place()
    media.addEventListener("change", place)
    return () => media.removeEventListener("change", place)
  }, [])

  useEffect(() => {
    if (!fixtureId) return
    let cancel = false
    setPayload(null)
    setPhase("loading")
    const load = () => {
      fetch(`/api/fixtures/${encodeURIComponent(fixtureId)}/reading`)
        .then((response) => response.json())
        .then((body: { data?: ReadingPayload }) => {
          if (cancel) return
          const data = body.data
          setPayload(
            data ?? {
              events: [],
              stats: [],
              players: [],
              context: EMPTY_CONTEXT,
              note: "The lineup did not answer. The score on the match is unchanged.",
            },
          )
          setStamp(new Date().toISOString())
          setPhase("ready")
        })
        .catch(() => {
          if (cancel) return
          setPayload({
            events: [],
            stats: [],
            players: [],
            context: EMPTY_CONTEXT,
            note: "The lineup did not answer. The score on the match is unchanged. Positions stay unpublished.",
          })
          setStamp(new Date().toISOString())
          setPhase("ready")
        })
    }
    load()
    const timer = window.setInterval(load, 20000)
    return () => {
      cancel = true
      window.clearInterval(timer)
    }
  }, [fixtureId])

  const people = useMemo(() => namedPeople(payload?.players ?? [], payload?.events ?? []), [payload])
  const doc = useMemo<MatchReading | null>(() => {
    if (!fixture || !payload || !stamp) return null
    return buildMatchReading({
      fixture: {
        fixtureId: fixture.fixtureId,
        competition: fixture.competition,
        home: fixture.home.name,
        away: fixture.away.name,
        state: fixture.state,
        clock: fixture.clock,
        score: scoreLine(fixture.state, fixture.scoreProjection.home, fixture.scoreProjection.away),
        dataState: fixture.dataState,
        venue: payload.context.venue,
        official: payload.context.official,
      },
      events: payload.events,
      stats: payload.stats,
      players: payload.players,
      context: payload.context,
      observed: sample,
      generatedAt: stamp,
    })
  }, [fixture, payload, sample, stamp])

  const openPerson = people.find((person) => person.id === readingUi.open) ?? null

  function record(next: MatchReading | null) {
    if (!next) return
    setSaved(saveReading(next))
    setStatus("Recorded on this browser. Download or share it below.")
  }

  function download(next: MatchReading | null, kind: "json" | "html") {
    if (!next) return
    downloadReading(next, kind)
    setSaved(saveReading(next))
    setStatus(kind === "json" ? "Downloaded the JSON reading." : "Downloaded the HTML reading.")
  }

  async function share(next: MatchReading | null) {
    if (!next) return
    const method = await shareReading(next)
    if (method === "cancelled") {
      setStatus("Share closed.")
      return
    }
    setSaved(saveReading(next))
    setStatus(
      method === "copied"
        ? "Copied the reading."
        : method === "downloaded"
          ? "Share was unavailable, so the JSON file was downloaded."
          : "Shared.",
    )
  }

  const homeStarters = people.filter((person) => person.source === "lineup" && person.side === "home" && !person.substitute)
  const awayStarters = people.filter((person) => person.source === "lineup" && person.side === "away" && !person.substitute)
  const substitutes = people.filter((person) => person.source === "lineup" && person.substitute)
  const unnamedSide = people.filter((person) => person.source === "lineup" && person.side == null && !person.substitute)
  const timelineOnly = people.filter((person) => person.source === "timeline")

  return (
    <div ref={frameRef} className="relative flex flex-col max-xl:h-[calc(100dvh-4rem)] max-xl:scroll-mt-16">
      <div className="mb-2 flex shrink-0 flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold tracking-tight">Reality Layer — Positional View</h2>
        <DataStateBadge
          state={trackingAvailable && tacticalEnv ? tacticalEnv.meta.dataState : "UNAVAILABLE"}
          title={trackingAvailable ? undefined : "No optical tracking feed connected. No player is placed on a guessed coordinate."}
        />
        <Label className="ml-auto">{sample ? "Optical feed" : "No pitch coordinates"}</Label>
        {layout.pitchMode === "hidden" ? <ShowPanel name="pitch" onShow={() => onLayout({ pitchMode: "open" })} /> : null}
        {layout.readingMode === "hidden" ? <ShowPanel name="reading" onShow={() => onLayout({ readingMode: "open" })} /> : null}
      </div>
      <p className="mb-3 shrink-0 text-xs leading-relaxed text-muted-foreground">
        {fixture
          ? `${fixture.home.name} v ${fixture.away.name}. Score ${scoreLine(fixture.state, fixture.scoreProjection.home, fixture.scoreProjection.away)}. ${clockLine(fixture.state, fixture.clock)}.`
          : "Resolving the match."}{" "}
        The score is the published score. Scroll the reading. Drag a bar to resize a panel, or collapse and hide it.
      </p>
      <div
        id="reality-split"
        ref={splitRef}
        className="flex min-h-0 flex-1 flex-col xl:grid xl:h-[calc(100dvh-21rem)] xl:flex-none"
        style={{ gridTemplateColumns: columns }}
      >
      {layout.pitchMode === "collapsed" ? (
        <>
          <div className="xl:hidden">
            <PanelRestore name="Pitch" along="column" edge="start" onExpand={() => onLayout({ pitchMode: "open" })} />
          </div>
          <div className="hidden h-full xl:block">
            <PanelRestore name="Pitch" along="row" edge="start" onExpand={() => onLayout({ pitchMode: "open" })} />
          </div>
        </>
      ) : null}
      {layout.pitchMode === "open" ? (
      <div className="flex min-h-0 min-w-0 flex-col gap-2 xl:h-full">
      <div className="flex items-center gap-2">
        <h3 className="text-xs font-medium">Pitch</h3>
        <div className="ml-auto">
          <PanelControls
            name="pitch"
            side="start"
            hideDisabled={layout.readingMode === "hidden"}
            onCollapse={() => onLayout({ pitchMode: "collapsed" })}
            onHide={() => onLayout({ pitchMode: "hidden" })}
          />
        </div>
      </div>
      <div
        id="reality-pitch"
        aria-label="Published sides on the pitch"
        className="relative h-[var(--pitch-h)] w-full shrink-0 overflow-hidden rounded-xl border border-border xl:h-auto xl:min-h-32 xl:flex-1"
        style={{ ["--pitch-h" as string]: `${layout.pitchHeight}px`, background: "linear-gradient(0deg, oklch(0.2 0.03 155 / 0.5), oklch(0.16 0.02 265 / 0.7))" }}
      >
        <svg className="absolute inset-0 h-full w-full" viewBox="0 0 100 62" preserveAspectRatio="none" aria-hidden="true">
          <g stroke="oklch(0.88 0.25 148 / 0.25)" strokeWidth="0.25" fill="none" vectorEffect="non-scaling-stroke">
            <rect x="2" y="2" width="96" height="58" />
            <line x1="50" y1="2" x2="50" y2="60" />
            <circle cx="50" cy="31" r="8" />
            <rect x="2" y="16" width="12" height="30" />
            <rect x="86" y="16" width="12" height="30" />
          </g>
        </svg>
        {sample ? (
          sample.players.map((player) => (
            <button
              key={`${player.team}-${player.name}`}
              type="button"
              className="absolute z-10 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              style={{ left: `${player.x}%`, top: `${player.y}%` }}
              aria-label={`${player.name}, ${player.role}, observed at x ${player.x}, y ${player.y}`}
              onClick={() => setStatus(`${player.name}: x ${player.x}, y ${player.y}. One observed sample. No playback history.`)}
            >
              {player.photo ? (
                <img src={player.photo} alt="" className="h-8 w-8 rounded-full border border-border object-cover" />
              ) : (
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ background: player.team === "home" ? "var(--neon)" : "oklch(0.95 0.02 250)" }}
                />
              )}
              <span className="mt-1 max-w-28 truncate rounded-md px-1.5 py-0.5 text-[10px] font-medium" style={{ backgroundColor: "var(--background)" }}>
                {player.name}
              </span>
            </button>
          ))
        ) : fixture ? (
          <div className="absolute inset-x-0 top-[12%] bottom-[18%] flex items-center justify-between px-[6%]">
            <TeamPlate name={fixture.home.name} badge={fixture.home.badge} side="Home" />
            <TeamPlate name={fixture.away.name} badge={fixture.away.badge} side="Away" />
          </div>
        ) : (
          <p
            className="absolute left-1/2 top-1/2 w-[min(100%-2rem,28rem)] -translate-x-1/2 -translate-y-1/2 rounded-xl px-4 py-3 text-center text-sm leading-relaxed"
            style={{ backgroundColor: "var(--background)" }}
          >
            Resolving the match.
          </p>
        )}
        {sample?.ball ? (
          <span
            className="absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[color:var(--warning)]"
            style={{ left: `${sample.ball.x}%`, top: `${sample.ball.y}%` }}
            aria-hidden="true"
          />
        ) : null}
      </div>
      {!sample && fixture ? (
        <p className="text-xs leading-relaxed text-muted-foreground">
          The two teams are the published sides. A player is drawn on the grass only when a tracking feed sends that player’s coordinate. A lineup sends a name and a role, not a place on the pitch.
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <NeonButton type="button" sound="success" disabled={!doc} onClick={() => record(doc)}>
          Record reading
        </NeonButton>
        <NeonButton type="button" variant="outline" disabled={!doc} onClick={() => download(doc, "json")}>
          Download JSON
        </NeonButton>
        <NeonButton type="button" variant="outline" disabled={!doc} onClick={() => download(doc, "html")}>
          Download HTML
        </NeonButton>
        <NeonButton type="button" variant="outline" disabled={!doc} onClick={() => void share(doc)}>
          Share
        </NeonButton>
      </div>
      <p className="min-h-5 text-xs text-muted-foreground" aria-live="polite">
        {status}
      </p>
      </div>
      ) : null}
      {showGrip ? (
        <>
          <PanelGrip
            orientation="horizontal"
            label="Resize the pitch and the reading"
            valueNow={layout.pitchHeight}
            valueMin={112}
            valueMax={420}
            className="xl:hidden"
            onDelta={(delta) => onLayout({ pitchHeight: resizePitchHeight(layout.pitchHeight, delta), pitchMode: "open", readingMode: "open" })}
            onStep={(direction) => onLayout({ pitchHeight: resizePitchHeight(layout.pitchHeight, direction * 16), pitchMode: "open", readingMode: "open" })}
            onLimit={(edge) => onLayout({ pitchHeight: edge === "min" ? 112 : 420, pitchMode: "open", readingMode: "open" })}
          />
          <PanelGrip
            orientation="vertical"
            label="Resize the pitch and the reading"
            valueNow={layout.pitchShare}
            valueMin={28}
            valueMax={72}
            className="hidden xl:flex"
            onDelta={(delta) => {
              const width = splitRef.current?.clientWidth || 1
              onLayout({ pitchShare: resizePitchShare(layout.pitchShare, (delta / width) * 100), pitchMode: "open", readingMode: "open" })
            }}
            onStep={(direction) => onLayout({ pitchShare: resizePitchShare(layout.pitchShare, direction * 4), pitchMode: "open", readingMode: "open" })}
            onLimit={(edge) => onLayout({ pitchShare: edge === "min" ? 28 : 72, pitchMode: "open", readingMode: "open" })}
          />
        </>
      ) : null}
      {layout.readingMode === "collapsed" ? (
        <>
          <div className="xl:hidden">
            <PanelRestore name="Reading" along="column" edge="end" onExpand={() => onLayout({ readingMode: "open" })} />
          </div>
          <div className="hidden h-full xl:block">
            <PanelRestore name="Reading" along="row" edge="end" onExpand={() => onLayout({ readingMode: "open" })} />
          </div>
        </>
      ) : null}
      {layout.readingMode === "open" ? (
      <div
        id="reality-reading"
        tabIndex={0}
        aria-label="Match reading"
        className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain rounded-xl border border-border p-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary xl:h-full xl:flex-none"
        style={{ backgroundColor: "var(--background)" }}
      >
        <div className="flex items-start gap-2">
          <h3 className="text-sm font-semibold tracking-tight">Match reading</h3>
          <div className="ml-auto">
            <PanelControls
              name="reading"
              side="end"
              hideDisabled={layout.pitchMode === "hidden"}
              onCollapse={() => onLayout({ readingMode: "collapsed" })}
              onHide={() => onLayout({ readingMode: "hidden" })}
            />
          </div>
        </div>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          Scroll this list. The pitch stays in view. A heading with no figure says the feed did not send it.
        </p>
        {doc ? (
          <ol className="mt-3 flex flex-col gap-2">
            {doc.sections.map((item) => (
              <li key={item.id} className="rounded-xl border border-border p-3" style={{ backgroundColor: "var(--background)" }}>
                <h4 className="text-sm font-medium">{item.title}</h4>
                <p className="mt-1 text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">{statusWord(item.status)}</p>
                {item.body.map((line, index) => (
                  <p key={`${item.id}-${index}`} className="mt-1 text-sm leading-relaxed text-muted-foreground">
                    {line}
                  </p>
                ))}
              </li>
            ))}
          </ol>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">The reading opens with the match.</p>
        )}

        <div id="published-names" className="mt-4 border-t border-border pt-3">
          <h3 className="text-sm font-semibold tracking-tight">Published names</h3>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {phase === "loading" && !payload ? "Opening the published lineup…" : (payload?.note ?? "Opening the published lineup…")}
          </p>
          {people.length === 0 && phase === "ready" ? (
            <p className="mt-3 text-sm text-muted-foreground">The list did not publish a player for this match.</p>
          ) : (
            <div className="mt-3 grid grid-cols-1 gap-4">
              <NameGroup title={fixture?.home.name ?? "Home"} badge={fixture?.home.badge ?? null} people={homeStarters} reading={readingUi} />
              <NameGroup title={fixture?.away.name ?? "Away"} badge={fixture?.away.badge ?? null} people={awayStarters} reading={readingUi} />
              <NameGroup title="Substitutes the list published" badge={null} people={substitutes} reading={readingUi} />
              <NameGroup title="Side not published" badge={null} people={unnamedSide} reading={readingUi} />
              <NameGroup title="Named on the timeline" badge={null} people={timelineOnly} reading={readingUi} />
            </div>
          )}
        </div>

        <div className="mt-4 border-t border-border pt-3">
          <h3 className="text-sm font-semibold tracking-tight">Recorded readings</h3>
          {saved.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">No reading has been recorded in this browser yet.</p>
          ) : (
            <ul className="mt-2 flex flex-col gap-2">
              {saved.map((row) => (
                <li
                  key={row.id}
                  className="flex flex-wrap items-center gap-2 rounded-xl border border-border p-2"
                  style={{ backgroundColor: "var(--background)" }}
                >
                  <span className="min-w-0 flex-1 text-sm">
                    {row.title}
                    <span className="text-muted-foreground"> · {row.document.fixture.score}</span>
                  </span>
                  <button type="button" aria-label={`Download JSON for ${row.title}`} className="rounded-lg px-2 py-1 text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary" onClick={() => downloadReading(row.document, "json")}>
                    JSON
                  </button>
                  <button type="button" aria-label={`Download HTML for ${row.title}`} className="rounded-lg px-2 py-1 text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary" onClick={() => downloadReading(row.document, "html")}>
                    HTML
                  </button>
                  <button type="button" aria-label={`Share ${row.title}`} className="rounded-lg px-2 py-1 text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary" onClick={() => void shareReading(row.document)}>
                    Share
                  </button>
                  <button type="button" aria-label={`Remove ${row.title}`} className="rounded-lg px-2 py-1 text-xs text-muted-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary" onClick={() => setSaved(removeReading(row.id))}>
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      ) : null}
      </div>
      {openPerson ? (
        <ReadingPopup
          open
          anchor={readingUi.anchor}
          pinned={readingUi.pinned}
          label={openPerson.name}
          panelRef={readingUi.setPanel}
          onClose={readingUi.close}
          onEnter={() => readingUi.enter(openPerson.id)}
          onLeave={readingUi.leave}
        >
          <PlayerCard person={openPerson} events={eventsFor(openPerson.name, payload?.events ?? [])} />
        </ReadingPopup>
      ) : null}
    </div>
  )
}

function NameGroup({
  title,
  badge,
  people,
  reading,
}: {
  title: string
  badge: string | null
  people: NamedPerson[]
  reading: ReturnType<typeof useReading<string>>
}) {
  if (people.length === 0) return null
  return (
    <section>
      <h4 className="flex items-center gap-2 text-xs font-medium">
        <Emblem name={title} badge={badge} />
        {title}
      </h4>
      <ul className="mt-2 flex flex-col gap-2">
        {people.map((person) => {
          const hot = reading.open === person.id
          const role = person.role ?? "Role not published"
          const number = person.number ? ` · ${person.number}` : ""
          return (
            <li key={person.id}>
              <button
                ref={(node) => reading.setAnchor(person.id, node)}
                type="button"
                aria-expanded={hot}
                onMouseEnter={() => reading.enter(person.id)}
                onMouseLeave={reading.leave}
                onClick={() => reading.toggle(person.id)}
                className={
                  hot
                    ? "flex w-full items-center gap-2 rounded-xl border border-primary px-2 py-1.5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                    : "flex w-full items-center gap-2 rounded-xl border border-border px-2 py-1.5 text-left hover:border-primary/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                }
                style={{ backgroundColor: "var(--background)" }}
              >
                <Portrait name={person.name} photo={person.photo} />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{person.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {role}
                    {number}
                  </span>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function PlayerCard({ person, events }: { person: NamedPerson; events: PublishedEvent[] }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <Portrait name={person.name} photo={person.photo} large />
        <div className="min-w-0">
          <p className="text-sm font-medium">{person.team ?? "Team not published"}</p>
          <p className="mt-1 text-sm text-muted-foreground">{person.role ?? "Role not published"}{person.number ? ` · ${person.number}` : ""}</p>
        </div>
      </div>
      {person.source === "timeline" ? (
        <p className="text-sm text-muted-foreground">This name is on the timeline. The lineup did not list a role.</p>
      ) : null}
      {person.substitute ? <p className="text-sm text-muted-foreground">The list marked this player as a substitute.</p> : null}
      {!person.photo ? <p className="text-xs text-muted-foreground">The list did not publish a portrait.</p> : null}
      <p className="text-sm text-muted-foreground">Pitch coordinate: not in the feed.</p>
      <p className="text-sm text-muted-foreground">Placement percentage: not in the feed.</p>
      {events.length === 0 ? (
        <p className="text-sm text-muted-foreground">No event on this fixture names this player.</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {events.map((event) => (
            <li key={event.id} className="text-sm text-muted-foreground">
              {event.minute == null ? "Minute not published" : `${event.minute} minutes`}: {event.kind}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
