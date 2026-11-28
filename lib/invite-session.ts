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

/** Seam so route tests can stand in for the cookie session (next/headers needs a live request). */
export const sessionDeps: { lookup: () => Promise<SessionUser | null> } = {
  lookup: lookupSessionUser,
}

/** Case-insensitive email comparison. */
export function sameEmail(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase()
}
