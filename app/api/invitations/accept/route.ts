import { type NextRequest, NextResponse } from 'next/server'
import * as Sentry from '@sentry/nextjs'
import { validatePassword } from '@/lib/auth-validation'
import crypto from 'crypto'
import { getClientIp } from '@/lib/rate-limit'
import { checkRateLimit } from '@/lib/api-helpers'
import { createAdminClient } from '@/lib/supabase-admin'
import { getSessionUser, sameEmail } from '@/lib/invite-session'

// auth-js has no getUserByEmail: page through listUsers for an exact (case-insensitive) match.
async function findAuthUserByEmail(
  admin: ReturnType<typeof createAdminClient>,
  email: string
): Promise<{ id: string } | null> {
  const perPage = 200
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage })
    if (error) {
      console.error('[invitations/accept] listUsers failed:', error.message)
      return null
    }
    const match = data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase())
    if (match) return { id: match.id }
    if (data.users.length < perPage) return null
  }
  console.error('[invitations/accept] findAuthUserByEmail hit page cap without a match')
  return null
}

/**
 * POST /api/invitations/accept
 *
 * Accepts an invitation. For new users, creates auth user + public.users record.
 * For existing users, creates the membership only.
 * Marks the invitation as accepted and logs to audit_log.
 */
export async function POST(request: NextRequest) {
  // Rate limit: 10 accepts per IP per hour.
  // Fail-closed on Redis error: unauthenticated account-creation surface
  // (see lib/api-helpers.ts) — returns 503, not a silent allow.
  const ip = getClientIp(request)
  const rl = await checkRateLimit(
    `invitation:accept:ip:${ip}`,
    10,
    3600,
    'invitations/accept',
    'Too many requests. Please try again later.',
    'fail-closed'
  )
  if (rl) return rl

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
  }

  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
  }

  const { token, password, fullName } = body as Record<string, unknown>

  if (typeof token !== 'string' || token.length !== 64) {
    return NextResponse.json({ error: 'Invalid or expired invitation' }, { status: 410 })
  }

  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    console.error('[invitations/accept] Missing Supabase environment variables')
    return NextResponse.json({ error: 'Server configuration error' }, { status: 500 })
  }

  const tokenHash = crypto.createHash('sha256').update(Buffer.from(token, 'hex')).digest('hex')

  const admin = createAdminClient()

  // Read-only lookup first: a failed attempt must not burn the token.
  const { data: found, error: lookupError } = await admin
    .from('invitations')
    .select('id, email, role, agency_id, accepted_at, expires_at')
    .eq('token_hash', tokenHash)
    .limit(1)

  if (lookupError) {
    console.error('[invitations/accept] lookup failed:', lookupError.message)
    return NextResponse.json({ error: 'Failed to process invitation' }, { status: 500 })
  }

  const candidate = found?.[0]
  if (!candidate || candidate.accepted_at || new Date(candidate.expires_at) < new Date()) {
    return NextResponse.json({ error: 'Invalid or expired invitation' }, { status: 410 })
  }

  // A signed-in visitor may only accept an invite addressed to their own email. Checked
  // before the claim so a mismatch never consumes the token. (The membership always goes to
  // the invited email's account, never to the session user.)
  const sessionUser = await getSessionUser()
  if (sessionUser && !sameEmail(sessionUser.email, candidate.email)) {
    return NextResponse.json(
      { error: 'This invitation is for a different account.', code: 'email_mismatch' },
      { status: 403 }
    )
  }

  // Check if user already exists
  const { data: existingUsers } = await admin
    .from('users')
    .select('id')
    .eq('email', candidate.email)
    .limit(1)

  const userExists = (existingUsers?.length ?? 0) > 0

  if (!userExists) {
    // New user — require password and fullName (validated before the claim)
    if (typeof password !== 'string' || !password) {
      return NextResponse.json({ error: 'Password is required for new users' }, { status: 400 })
    }
    const passwordError = validatePassword(password)
    if (passwordError) {
      return NextResponse.json({ error: passwordError }, { status: 400 })
    }
    if (typeof fullName !== 'string' || !fullName.trim()) {
      return NextResponse.json({ error: 'Full name is required for new users' }, { status: 400 })
    }
  }

  // Atomically claim the invitation: UPDATE only if not already accepted and not expired.
  // This prevents TOCTOU race conditions where two concurrent requests could both
  // read accepted_at IS NULL, then both proceed to create memberships.
  // PostgREST correctly casts ISO 8601 strings to timestamptz for comparison.
  // .gte() intentionally includes the exact expiry moment (invitations valid until expiry).
  const now = new Date().toISOString()
  const { data: claimed, error: claimError } = await admin
    .from('invitations')
    .update({ accepted_at: now })
    .eq('token_hash', tokenHash)
    .is('accepted_at', null)
    .gte('expires_at', now)
    .select('id, email, role, agency_id')

  if (claimError) {
    console.error('[invitations/accept] claim failed:', claimError.message)
    return NextResponse.json({ error: 'Failed to process invitation' }, { status: 500 })
  }

  const invitation = claimed?.[0]
  if (!invitation) {
    return NextResponse.json({ error: 'Invalid or expired invitation' }, { status: 410 })
  }

  // Any failure after the claim releases it so the same token can be retried.
  const releaseClaim = async () => {
    const { error } = await admin
      .from('invitations')
      .update({ accepted_at: null })
      .eq('id', invitation.id)
      .eq('accepted_at', now)
    if (error) {
      console.error('[invitations/accept] claim release failed:', error.message)
    }
  }

  // Set once the membership exists; a later throw must not release the claim.
  let succeeded = false

  try {
    let userId: string

    if (!userExists) {
      // Create auth user via admin (password/fullName already validated above)
      const { data: authData, error: authError } = await admin.auth.admin.createUser({
        email: invitation.email,
        password: password as string,
        email_confirm: true, // Auto-confirm since they were invited
      })

      // Only a freshly created auth user is deleted on a later failure; a reconciled
      // orphan (auth user with no public.users row) is left in place for the next retry.
      let createdAuthUser = true

      if (authError) {
        const alreadyRegistered =
          authError.code === 'email_exists' || /already (been )?registered/i.test(authError.message)
        // Orphaned auth user (earlier cleanup failed): reuse it, but only on an exact email match.
        const orphan = alreadyRegistered ? await findAuthUserByEmail(admin, invitation.email) : null
        if (!orphan) {
          console.error('[invitations/accept] createUser failed:', authError.message)
          await releaseClaim()
          return NextResponse.json({ error: 'Failed to create account' }, { status: 500 })
        }
        userId = orphan.id
        createdAuthUser = false
        // The orphan may have been pre-registered by someone else: take it over with the
        // invitee's password so no earlier credential keeps working.
        const { error: updateError } = await admin.auth.admin.updateUserById(orphan.id, {
          password: password as string,
          email_confirm: true,
        })
        if (updateError) {
          console.error(
            '[invitations/accept] orphan credential update failed:',
            updateError.message
          )
          await releaseClaim()
          return NextResponse.json({ error: 'Failed to create account' }, { status: 500 })
        }
      } else {
        userId = authData.user.id
      }

      // Create public.users record
      const { error: insertError } = await admin.from('users').insert({
        id: userId,
        email: invitation.email,
        full_name: (fullName as string).trim(),
      })

      if (insertError) {
        console.error('[invitations/accept] users insert failed:', insertError.message)
        Sentry.captureException(insertError)
        if (createdAuthUser) {
          // Remove the orphan auth user so a retry doesn't hit "already registered"
          const { error: deleteError } = await admin.auth.admin.deleteUser(userId)
          if (deleteError) {
            console.error(
              '[invitations/accept] orphan auth user cleanup failed:',
              deleteError.message
            )
          }
        }
        await releaseClaim()
        return NextResponse.json({ error: 'Failed to create account' }, { status: 500 })
      }
    } else {
      userId = existingUsers![0].id
    }

    // Create membership
    const { error: membershipError } = await admin.from('memberships').insert({
      user_id: userId,
      agency_id: invitation.agency_id,
      role: invitation.role,
    })

    if (membershipError) {
      // Could be duplicate membership (UNIQUE constraint)
      if (membershipError.code === '23505') {
        await releaseClaim()
        return NextResponse.json(
          { error: 'You are already a member of this agency' },
          { status: 409 }
        )
      }
      console.error('[invitations/accept] membership insert failed:', membershipError.message)
      await releaseClaim()
      return NextResponse.json({ error: 'Failed to add to agency' }, { status: 500 })
    }

    succeeded = true

    // Insert audit log entry (invitation already marked accepted by the atomic claim above)
    const { data: inviter } = await admin
      .from('users')
      .select('full_name')
      .eq('id', userId)
      .single()

    const { error: auditError } = await admin.from('audit_log').insert({
      agency_id: invitation.agency_id,
      actor_id: userId,
      actor_name: inviter?.full_name ?? 'Unknown',
      action: 'invitation_accepted',
      resource_type: 'membership',
      resource_id: invitation.id,
      metadata: { email: invitation.email, role: invitation.role },
    })

    if (auditError) {
      // Log but don't fail — membership is already created, audit is non-critical
      console.error('[invitations/accept] audit_log insert failed:', auditError.message)
    }

    return NextResponse.json({ success: true })
  } catch (err) {
    console.error('[invitations/accept] unexpected failure:', err)
    if (succeeded) return NextResponse.json({ success: true })
    try {
      await releaseClaim()
    } catch (releaseErr) {
      console.error('[invitations/accept] claim release threw:', releaseErr)
    }
    return NextResponse.json({ error: 'Failed to process invitation' }, { status: 500 })
  }
}
