import { Brain, Camera, Film, Network, ShieldCheck, Swords } from "lucide-react"

const FEATURES = [
  {
    icon: Swords,
    title: "Tactical board",
    body: "Read the 2D board. Editing and the 3D stadium are on the Professional tier. The shape is a reconstruction until an optical feed is connected.",
  },
  {
    icon: Film,
    title: "Match theatre",
    body: "An account opens the theatre, a multiview of chosen fixtures, and a scrubber over the assertion log.",
  },
  {
    icon: Brain,
    title: "Hypothesis desk",
    body: "A local brief on the board, labelled HYPOTHESIS. It stays on the Professional tier.",
  },
  {
    icon: Camera,
    title: "Pitch recorder",
    body: "Records board frames, and a microphone when you allow one, then replays those frames. It is on the Professional tier.",
  },
  {
    icon: Network,
    title: "Fixture graph",
    body: "God View draws the fixtures on the public list. A node is a match. Opening one reads that fixture.",
  },
  {
    icon: ShieldCheck,
    title: "Labels",
    body: "A published score, a derived count, a model estimate, and a missing feed each keep their own label.",
  },
]

export function FeaturesSection() {
  return (
    <section id="features" className="relative border-t border-border/60 px-6 py-24 md:px-10">
      <div className="mx-auto max-w-6xl">
        <div className="mx-auto max-w-2xl text-center">
          <span className="font-mono text-xs uppercase tracking-[0.3em] text-primary/80">In the app</span>
          <h2 className="mt-3 text-balance text-3xl font-semibold text-foreground md:text-4xl">Tools on the command bar</h2>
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
