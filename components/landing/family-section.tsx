import Link from "next/link"

type Member = {
  name: string
  line: string
  status: "Open" | "In part" | "Named"
  note: string
  href?: string
  action?: string
}

const FAMILY: Member[] = [
  {
    name: "Standread Live",
    line: "Live scores and match intelligence",
    status: "Open",
    note: "God View opens the live fixture list. Published scores sit on the Night League desk.",
    href: "/app",
    action: "Open God View",
  },
  {
    name: "Standread Reality",
    line: "Immersive 3D, VR and AR",
    status: "In part",
    note: "Reality Engine has the 3D stadium and the tactical board, and it asks for an account. VR and AR are not in this build.",
    href: "/sign-up",
    action: "Sign up for Reality Engine",
  },
  {
    name: "Standread Scout",
    line: "AI scouting and player valuation",
    status: "Named",
    note: "Not in this build. The season gap is a count from the public list, not a valuation.",
  },
  {
    name: "Standread Reel",
    line: "Player video and marketing studio",
    status: "Named",
    note: "Not in this build. The pitch recorder stores a voice-over on the board. It is not a video studio.",
  },
  {
    name: "Standread Play",
    line: "Gaming, fantasy and challenges",
    status: "Open",
    note: "Night League is the squad, the pitch, and the kick. No account needed.",
    href: "/app?context=league",
    action: "Open Night League",
  },
  {
    name: "Standread Agents",
    line: "AI-native agent selection",
    status: "Named",
    note: "Not in this build.",
  },
  {
    name: "Standread Studio",
    line: "Tactics and broadcast creation",
    status: "In part",
    note: "The tactics board is a tab inside Night League. Broadcast creation is not in this build.",
  },
  {
    name: "Standread Pro",
    line: "Clubs, analysts and player managers",
    status: "Named",
    note: "Not a separate desk, and not the Professional access tier. Reality Engine and Investigation are the analyst workspaces.",
  },
]

export function FamilySection() {
  return (
    <section id="family" className="relative border-t border-border/60 px-6 py-24 md:px-10">
      <div className="mx-auto max-w-6xl">
        <div className="mx-auto max-w-2xl text-center">
          <span className="font-mono text-xs uppercase tracking-[0.3em] text-primary/80">Standread</span>
          <h2 className="mt-3 text-balance text-3xl font-semibold text-foreground md:text-4xl">
            How the product family could look
          </h2>
          <p className="mt-3 text-pretty text-sm leading-relaxed text-muted-foreground md:text-base">
            Eight names. Open means you can enter that surface now. In part means one piece of the line is already in
            the app. Named means the seat is reserved and the desk is not built.
          </p>
        </div>

        <div className="mt-14 grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
          {FAMILY.map((member) => (
            <article key={member.name} className="flex flex-col rounded-2xl border border-border/60 bg-card p-6">
              <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-primary/80">{member.status}</p>
              <h3 className="mt-3 text-base font-semibold text-foreground">{member.name}</h3>
              <p className="mt-1 text-sm text-foreground/80">{member.line}</p>
              <p className="mt-3 flex-1 text-pretty text-sm leading-relaxed text-muted-foreground">{member.note}</p>
              {member.href && member.action ? (
                <Link
                  href={member.href}
                  className="mt-5 inline-flex text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  {member.action}
                </Link>
              ) : null}
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}
