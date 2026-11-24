import { AppHeader, isStaffRole } from '@/components/layout/AppHeader'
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
  const isTalent = !isStaffRole(role)

  return (
    <div className="min-h-screen flex flex-col">
      <AppHeader displayName={displayName} role={role} hasBillingAccess={hasAccess} />
      {/* Talent phones get a fixed bottom tab bar: pad the content so it never covers it. */}
      <div
        className={
          isTalent ? 'flex-1 pb-[calc(3.5rem+env(safe-area-inset-bottom))] md:pb-0' : 'flex-1'
        }
      >
        {children}
      </div>
      {isTalent && <TalentTabBar />}
    </div>
  )
}
