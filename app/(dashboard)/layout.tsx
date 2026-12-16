import { AppHeader } from '@/components/layout/AppHeader'
import { isTalentRole } from '@/lib/nav-rules'
import { TalentTabBar } from '@/components/layout/TalentTabBar'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { getCurrentUserRole } from '@/lib/auth-helpers'
import { getUserBillingAccess } from '@/lib/billing-access'

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createSupabaseServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )

  const { user, role } = await getCurrentUserRole(supabase)

  const { hasAccess } = user ? await getUserBillingAccess(supabase, user.id) : { hasAccess: false }

  const meta = user?.user_metadata as Record<string, string> | undefined
  const displayName = meta?.full_name ?? meta?.name ?? user?.email?.split('@')[0] ?? 'User'
  const isTalent = isTalentRole(role)

  return (
    <div className="min-h-screen flex flex-col">
      <AppHeader displayName={displayName} role={role} hasBillingAccess={hasAccess} />
      <div className="flex-1">{children}</div>
      {/* Talent phones: fixed bottom tab bar (it brings its own spacer). */}
      {isTalent && <TalentTabBar role={role} />}
    </div>
  )
}
