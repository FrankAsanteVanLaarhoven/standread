import { TierProvider } from "@/components/auth/tier-context"
import { OsShell } from "@/components/os/os-shell"
import { SoundProvider } from "@/components/os/sound-engine"
import { getSessionInfo } from "@/lib/session"

export default async function Page() {
  const s = await getSessionInfo()

  return (
    <TierProvider
      viewer={{
        authed: s.authed,
        configured: s.configured,
        name: s.name,
        email: s.email,
        tier: s.tier,
        role: s.role,
      }}
    >
      <SoundProvider>
        <OsShell />
      </SoundProvider>
    </TierProvider>
  )
}
