import { Brain, Camera, Film, Network, ShieldCheck, Swords } from "lucide-react"

const FEATURES = [
  {
    icon: Swords,
    title: "Tactical sandbox",
    body: "Full 2D + 3D pitch editing. Drag players, draw runs, spin up formations, and watch them resolve in a 3D stadium.",
  },
  {
    icon: Film,
    title: "Reality Engine",
    body: "Live-style match theatre with synced timelines, multiview angles, and frame-accurate scrubbing.",
  },
  {
    icon: Brain,
    title: "Hypothesis Intelligence Desk",
    body: "Generate investigative intelligence briefs on matches, entities, and patterns — model-derived, clearly labeled.",
  },
  {
    icon: Camera,
    title: "Pitch recorder",
    body: "Record voice-over tactical discussions synced to board state, then replay them frame by frame.",
  },
  {
    icon: Network,
    title: "Entity graph & dossiers",
    body: "Every player, club, and match is a node in a connected truth graph — click through relationships and lineage.",
  },
  {
    icon: ShieldCheck,
    title: "Truth & lineage tagging",
    body: "Every data point is honestly labeled: real, derived, model-estimated, or unavailable. No silent guessing.",
  },
]

export function FeaturesSection() {
  return (
    <section id="features" className="relative border-t border-border/60 px-6 py-24 md:px-10">
      <div className="mx-auto max-w-6xl">
        <div className="mx-auto max-w-2xl text-center">
          <span className="font-mono text-xs uppercase tracking-[0.3em] text-primary/80">Inside the platform</span>
          <h2 className="mt-3 text-balance text-3xl font-semibold text-foreground md:text-4xl">
            Every intelligence layer, one command bar
          </h2>
        </div>

        <div className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f) => (
            <div key={f.title} className="rounded-2xl border border-border/60 bg-card p-6">
              <div className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <f.icon className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="mt-4 text-base font-semibold text-foreground">{f.title}</h3>
              <p className="mt-2 text-pretty text-sm leading-relaxed text-muted-foreground">{f.body}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
