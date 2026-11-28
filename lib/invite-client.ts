import { HOME_PATH } from '@/lib/landing'

export type InviteInfo = {
  valid: boolean
  email?: string
  role?: string
  agencyName?: string
  userExists?: boolean
  /** Email of the visitor's current session, when signed in. */
  signedInEmail?: string | null
}

/** Case-insensitive, whitespace-trimmed email comparison (shared by client and server). */
export function sameEmail(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase()
}

export type InviteMode = 'mismatch' | 'signed-in' | 'new-user' | 'existing-user'

/** Which version of the invite page to show. */
export function getInviteMode(inv: InviteInfo): InviteMode {
  if (inv.signedInEmail) {
    return inv.email && sameEmail(inv.signedInEmail, inv.email) ? 'signed-in' : 'mismatch'
  }
  return inv.userExists ? 'existing-user' : 'new-user'
}

/** Sign-in URL with the email prefilled, landing on the dashboard afterwards. */
export function signInFallbackUrl(email: string): string {
  return `/auth/signin?email=${encodeURIComponent(email)}&redirect=${HOME_PATH}`
}

export const ACCOUNT_INCOMPLETE_MESSAGE =
  "We couldn't finish setting up your account. Sign out and accept the invite again, or contact support."

export type AcceptOutcome =
  | { kind: 'signed-in'; to: string }
  | { kind: 'fallback'; to: string }
  | { kind: 'invalid' }
  | { kind: 'error'; message: string; code?: string }

/**
 * Accept an invite, then sign the new talent straight in.
 * The password is held in memory only: it goes to /api/invitations/accept (which creates
 * the account) and /api/auth/signin (which sets the session cookie), nowhere else.
 * If the session already belongs to the invitee, or sign-in can't happen, no password is sent.
 */
export async function acceptInvite(opts: {
  token: string
  invitation: InviteInfo
  fullName: string
  password: string
  fetchFn?: typeof fetch
}): Promise<AcceptOutcome> {
  const { token, invitation, fullName, password } = opts
  const fetchFn = opts.fetchFn ?? fetch
  const email = invitation.email ?? ''
  const mode = getInviteMode(invitation)
  if (mode === 'mismatch') {
    return { kind: 'error', message: 'This invitation is for a different account.' }
  }

  const res = await fetchFn('/api/invitations/accept', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, ...(mode === 'new-user' ? { password, fullName } : {}) }),
  })
  const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string }
  if (!res.ok) {
    if (res.status === 410) return { kind: 'invalid' }
    // Signed in as the invitee but with no profile row: the server asks for new-user details.
    if (mode === 'signed-in' && res.status === 400) {
      return { kind: 'error', message: ACCOUNT_INCOMPLETE_MESSAGE, code: 'account_incomplete' }
    }
    return {
      kind: 'error',
      message: data.error ?? 'Failed to accept invitation.',
      code: data.code,
    }
  }

  if (mode === 'signed-in') return { kind: 'signed-in', to: HOME_PATH }
  if (mode === 'existing-user') return { kind: 'fallback', to: signInFallbackUrl(email) }

  // New account: sign in with the password they just chose.
  try {
    const signIn = await fetchFn('/api/auth/signin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    })
    if (signIn.ok) return { kind: 'signed-in', to: HOME_PATH }
  } catch {
    // fall through to the manual sign-in
  }
  return { kind: 'fallback', to: signInFallbackUrl(email) }
}
