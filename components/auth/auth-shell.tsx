import { Glass } from "@/components/os/ui"
import Link from "next/link"
import type { ReactNode } from "react"

export function AuthShell({
  title,
  subtitle,
  wide,
  children,
}: {
  title: string
  subtitle?: string
  wide?: boolean
  children: ReactNode
}) {
  return (
    <main className="grain relative flex min-h-screen items-center justify-center overflow-hidden bg-background px-4 py-10">
      {/* Signature neon horizon */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-px neon-tube"
        style={{ background: "var(--neon)" }}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-1/3 -z-10 h-[40rem] w-[40rem] -translate-x-1/2 rounded-full opacity-20 blur-3xl"
        style={{ background: "radial-gradient(circle, var(--neon) 0%, transparent 60%)" }}
      />

      <div className={wide ? "w-full max-w-3xl" : "w-full max-w-md"}>
        <div className="mb-6 text-center">
          <div className="mb-2 inline-flex items-center gap-2">
            <Link
              href="/"
              title="Back to the Standread landing page"
              className="neon-text font-mono text-xs uppercase tracking-[0.22em] transition-opacity hover:opacity-80"
            >
              Standread
            </Link>
          </div>
          <h1 className="text-balance text-2xl font-semibold tracking-tight">{title}</h1>
          {subtitle && <p className="mt-1 text-pretty text-sm text-muted-foreground">{subtitle}</p>}
        </div>
        <Glass strong className="p-6">
          {children}
        </Glass>
      </div>
    </main>
  )
}
