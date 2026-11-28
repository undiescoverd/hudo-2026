import { createSupabaseServerClient } from '@/lib/supabase-server'

export type SessionUser = { id: string; email: string }

/**
 * The verified signed-in user for this request, or null for an anonymous visitor.
 * Uses auth.getUser() (checked against the auth server), never the unverified cookie session.
 * Any failure reads as anonymous: callers only use this to protect a signed-in user from
 * accepting an invite meant for someone else, and invites always attach to the invited email.
 */
export async function getSessionUser(): Promise<SessionUser | null> {
  return sessionDeps.lookup()
}

async function lookupSessionUser(): Promise<SessionUser | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !anonKey) return null
  try {
    const supabase = await createSupabaseServerClient(url, anonKey)
    const { data, error } = await supabase.auth.getUser()
    if (error || !data.user?.email) return null
    return { id: data.user.id, email: data.user.email }
  } catch {
    return null
  }
}

/**
 * TEST-ONLY SEAM: production code must never reassign `lookup`.
 * Route tests swap it because next/headers `cookies()` needs a live request and the
 * esbuild-compiled exports of next/headers and this module are getter-only (unpatchable).
 * Seam so route tests can stand in for the cookie session (next/headers needs a live request). */
export const sessionDeps: { lookup: () => Promise<SessionUser | null> } = {
  lookup: lookupSessionUser,
}

export { sameEmail } from '@/lib/invite-client'
