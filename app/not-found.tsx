import Link from 'next/link'

export default function NotFound() {
  return <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center gap-5 px-6"><p className="text-xs uppercase tracking-[0.3em] text-primary">Standread · 404</p><h1 className="text-3xl font-semibold">This page is off the pitch.</h1><p className="text-muted-foreground">The address may have changed. Return to Night League or open the training stadium.</p><div className="flex flex-wrap gap-3"><Link href="/play" className="rounded-xl bg-primary px-5 py-3 text-primary-foreground focus-visible:outline-2 focus-visible:outline-primary">Open training</Link><Link href="/app?context=league" className="rounded-xl border border-border px-5 py-3 focus-visible:outline-2 focus-visible:outline-primary">Night League</Link></div></main>
}
