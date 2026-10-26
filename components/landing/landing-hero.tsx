import Link from "next/link"
import { ArrowRight } from "lucide-react"
import { TrailerDemo } from "@/components/landing/trailer-demo"

export function LandingHero() {
  return (
    <section className="relative px-6 pt-28 pb-16 md:px-10 md:pt-36">
      <div className="mx-auto max-w-6xl">
        <div className="mx-auto max-w-3xl text-center">
          <p className="font-mono text-[11px] uppercase leading-relaxed tracking-[0.14em] text-primary sm:tracking-[0.16em]">
            <span className="block sm:inline">Football Intelligence</span>
            <span className="hidden sm:inline"> · </span>
            <span className="block sm:inline">Live Experiences</span>
            <span className="hidden sm:inline"> · </span>
            <span className="block sm:inline">Immersive Reality</span>
          </p>
          <h1 className="mt-5 text-balance text-4xl font-semibold leading-[1.05] text-foreground md:text-6xl">
            Feel the game.
            <span className="block">Read the game.</span>
          </h1>
          <p className="mt-5 text-pretty text-base leading-relaxed text-muted-foreground md:text-lg">
            Standread keeps a published score, a labelled hypothesis, and the Night League game as different kinds of
            information. The walkthrough below plays the tactical board, the 3D stadium, the pitch recorder, and the
            intelligence desk.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/sign-up"
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
            >
              Sign up free
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link
              href="/app"
              className="inline-flex items-center gap-2 rounded-lg border border-border/70 px-5 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-accent"
            >
              Explore God View, no account needed
            </Link>
          </div>
        </div>

        <div className="mt-16">
          <TrailerDemo />
        </div>
      </div>
    </section>
  )
}
