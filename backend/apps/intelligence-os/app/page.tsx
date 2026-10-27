import { LandingNav } from "@/components/landing/landing-nav"
import { LandingHero } from "@/components/landing/landing-hero"
import { FeaturesSection } from "@/components/landing/features-section"
import { TierSection } from "@/components/landing/tier-section"
import { LandingFooter } from "@/components/landing/landing-footer"

export default function LandingPage() {
  return (
    <main className="min-h-screen bg-background">
      <LandingNav />
      <LandingHero />
      <FeaturesSection />
      <TierSection />
      <LandingFooter />
    </main>
  )
}
