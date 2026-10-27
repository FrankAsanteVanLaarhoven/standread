import type { Metadata, Viewport } from 'next'
import Link from 'next/link'
import { PlayTraining } from '@/components/os/league/play-training'

export const metadata: Metadata = { title: 'Standread Play — 3D Training', description: 'Control original footballers in a synthetic training stadium with shared 2D and 3D views and verified replay.', icons: { icon: '/standread-play.svg' }, robots: { index: false, follow: false } }
export const viewport: Viewport = { userScalable: true, maximumScale: 5 }

export default function PlayPage() {
  return <main className="mx-auto flex max-w-7xl flex-col gap-5 px-3 py-6 sm:px-6"><header className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs uppercase tracking-[0.3em] text-primary">Standread · Play</p><h1 className="mt-2 text-2xl font-semibold sm:text-3xl">Don’t just watch. Enter the game.</h1></div><Link href="/app?context=league" className="rounded-xl border border-border px-4 py-3 text-sm hover:border-primary focus-visible:outline-2 focus-visible:outline-primary">Back to Night League</Link></header><PlayTraining /></main>
}
