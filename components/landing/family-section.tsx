import Link from "next/link"

type Member = {
  name: string
  line: string
  note: string
  href: string
  action: string
}

const FAMILY: Member[] = [
  {
    name: "Standread Live",
    line: "Scores and the clock",
    note: "The public list supplies the score and the clock. A hypothesis appears only before kickoff.",
    href: "/app?context=live",
    action: "Open Standread Live",
  },
  {
    name: "Standread Reality",
    line: "The match workspace",
    note: "Sign-up opens this desk. The 3D stadium is on the Professional tier. A headset or a room session uses that stadium when this browser can start one.",
    href: "/app?context=reality",
    action: "Open Standread Reality",
  },
  {
    name: "Standread Scout",
    line: "The public list, ranked",
    note: "The price on the card is the Fantasy price. The gap is a season count.",
    href: "/app?context=scout",
    action: "Open Standread Scout",
  },
  {
    name: "Standread Reel",
    line: "Player cards",
    note: "Move through the cards and download the image.",
    href: "/app?context=reel",
    action: "Open Standread Reel",
  },
  {
    name: "Standread Play",
    line: "Night League",
    note: "The squad, the pitch, and the kick. No account needed.",
    href: "/app?context=league",
    action: "Open Standread Play",
  },
  {
    name: "Standread Agents",
    line: "Four readers",
    note: "Live reader, scout, studio, and the pro seat. Each reading comes from that desk.",
    href: "/app?context=agents",
    action: "Open Standread Agents",
  },
  {
    name: "Standread Studio",
    line: "The tactics board",
    note: "A score bug from the public list, and a lower third you write.",
    href: "/app?context=studio",
    action: "Open Standread Studio",
  },
  {
    name: "Standread Pro",
    line: "The club desk",
    note: "Club, analyst, and player manager. This desk is separate from the Professional tier.",
    href: "/app?context=pro",
    action: "Open Standread Pro",
  },
]

export function FamilySection() {
  return (
    <section id="family" className="relative border-t border-border/60 px-6 py-24 md:px-10">
      <div className="mx-auto max-w-6xl">
        <div className="mx-auto max-w-2xl text-center">
          <span className="font-mono text-xs uppercase tracking-[0.3em] text-primary/80">Standread</span>
          <h2 className="mt-3 text-balance text-3xl font-semibold text-foreground md:text-4xl">Eight desks</h2>
          <p className="mt-3 text-pretty text-sm leading-relaxed text-muted-foreground md:text-base">
            Live, Reality, Scout, Reel, Play, Agents, Studio, and Pro. A published score, a Fantasy price, and a placed
            mark stay what they are.
          </p>
        </div>

        <div className="mt-14 grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
          {FAMILY.map((member) => (
            <article key={member.name} className="flex flex-col rounded-2xl border border-border/60 bg-card p-6">
              <h3 className="text-base font-semibold text-foreground">{member.name}</h3>
              <p className="mt-1 text-sm text-foreground/80">{member.line}</p>
              <p className="mt-3 flex-1 text-pretty text-sm leading-relaxed text-muted-foreground">{member.note}</p>
              <Link
                href={member.href}
                className="mt-5 inline-flex text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                {member.action}
              </Link>
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}
