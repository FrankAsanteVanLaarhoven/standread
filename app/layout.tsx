import { Analytics } from '@vercel/analytics/next'
import type { Metadata, Viewport } from 'next'
import { Space_Grotesk, Geist_Mono } from 'next/font/google'
import './globals.css'

// Space Grotesk: a technical, geometric grotesque with a distinct engineering
// feel — the closest open alternative to the squared-off, control-room type
// used by Palantir / Tesla interfaces. Paired with Geist Mono for telemetry,
// coordinates, and other data readouts.
const displaySans = Space_Grotesk({ subsets: ['latin'], variable: '--font-display-sans' })
const geistMono = Geist_Mono({ subsets: ['latin'], variable: '--font-geist-mono' })

export const metadata: Metadata = {
  title: 'NQ-FIN — Football Reality Engine',
  description:
    'The Football Operating System. Live truth graphs, evidence provenance, tactical intelligence and explainable decisions in one operational workspace.',
  generator: 'v0.app',
}

export const viewport: Viewport = {
  colorScheme: 'dark',
  themeColor: '#0a0b10',
  userScalable: false,
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en" className={`dark ${displaySans.variable} ${geistMono.variable}`}>
      <body className="bg-background text-foreground font-sans antialiased">
        {children}
        {process.env.NODE_ENV === 'production' && <Analytics />}
      </body>
    </html>
  )
}
