'use client'

import { useEffect, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { cn } from '@/lib/utils'
import { validatePassword } from '@/lib/auth-validation'
import { AuthSplitLayout } from '@/app/auth/_components/AuthSplitLayout'
import { InviteSessionNotice } from '@/app/auth/invite/_components/invite-session-notice'
import { acceptInvite, getInviteMode, type InviteInfo } from '@/lib/invite-client'

type InvitationData = InviteInfo

type FieldError = { fullName?: string; password?: string }

function validateFields(fullName: string, password: string, isNewUser: boolean): FieldError {
  if (!isNewUser) return {}
  const errors: FieldError = {}
  if (!fullName.trim()) errors.fullName = 'Full name is required'
  const passwordError = !password ? 'Password is required' : validatePassword(password)
  if (passwordError) errors.password = passwordError
  return errors
}

export default function InviteAcceptPage() {
  const params = useParams<{ token: string }>()
  const token = params.token
  const router = useRouter()

  const [state, setState] = useState<'loading' | 'valid' | 'invalid'>('loading')
  const [invitation, setInvitation] = useState<InvitationData | null>(null)
  const [fullName, setFullName] = useState('')
  const [password, setPassword] = useState('')
  const [fieldErrors, setFieldErrors] = useState<FieldError>({})
  const [serverError, setServerError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [needsSignOut, setNeedsSignOut] = useState(false)

  useEffect(() => {
    async function validate() {
      try {
        const res = await fetch(`/api/invitations/validate?token=${encodeURIComponent(token)}`)
        const data: InvitationData = await res.json()
        setInvitation(data)
        setState(data.valid ? 'valid' : 'invalid')
      } catch {
        setState('invalid')
      }
    }
    validate()
  }, [token])

  async function handleAccept(e: React.FormEvent) {
    e.preventDefault()
    setServerError(null)

    const isNewUser = !!invitation && getInviteMode(invitation) === 'new-user'
    const errors = validateFields(fullName, password, isNewUser)
    setFieldErrors(errors)
    if (Object.keys(errors).length > 0 || !invitation) return

    setLoading(true)
    try {
      const outcome = await acceptInvite({ token, invitation, fullName, password })
      if (outcome.kind === 'signed-in') {
        router.replace(outcome.to)
        router.refresh()
        return
      }
      if (outcome.kind === 'fallback') {
        router.replace(outcome.to)
        return
      }
      if (outcome.kind === 'invalid') setState('invalid')
      else {
        setServerError(outcome.message)
        setNeedsSignOut(outcome.code === 'account_incomplete')
      }
    } catch {
      setServerError('An unexpected error occurred. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  async function handleSignOut() {
    setSigningOut(true)
    try {
      await fetch('/api/auth/signout', { method: 'POST' })
    } finally {
      window.location.reload()
    }
  }

  if (state === 'loading') {
    return (
      <AuthSplitLayout>
        <p className="text-sm text-muted-foreground">Validating invitation...</p>
      </AuthSplitLayout>
    )
  }

  if (state === 'invalid') {
    return (
      <AuthSplitLayout>
        <div className="space-y-4 text-center">
          <h1 className="text-2xl font-semibold">Invalid invitation</h1>
          <p className="text-sm text-muted-foreground">
            This invitation link is invalid or has expired. Please ask your agency admin to send a
            new invitation.
          </p>
          <Link
            href="/auth/signin"
            className="inline-block text-sm underline underline-offset-4 hover:text-foreground"
          >
            Go to sign in
          </Link>
        </div>
      </AuthSplitLayout>
    )
  }

  const mode = invitation ? getInviteMode(invitation) : 'new-user'
  const isNewUser = mode === 'new-user'
  const signedInEmail = invitation?.signedInEmail ?? ''

  return (
    <AuthSplitLayout>
      <div className="space-y-6">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold">
            {isNewUser ? 'Create your account' : 'Accept invitation'}
          </h1>
          <p className="text-sm text-muted-foreground">
            You&apos;ve been invited to join <strong>{invitation?.agencyName}</strong> as a{' '}
            <strong>{invitation?.role?.replaceAll('_', ' ')}</strong>.
          </p>
        </div>

        {(mode === 'signed-in' || mode === 'mismatch') && (
          <InviteSessionNotice
            mode={mode}
            signedInEmail={signedInEmail}
            inviteEmail={invitation?.email ?? ''}
            onSignOut={handleSignOut}
            signingOut={signingOut}
          />
        )}

        {mode !== 'mismatch' && (
          <form onSubmit={handleAccept} noValidate className="space-y-4">
            <div className="space-y-1">
              <label className="text-sm font-medium">Email</label>
              <input
                type="email"
                value={invitation?.email ?? ''}
                disabled
                className="w-full rounded-md border border-input bg-muted px-3 py-2 text-sm"
              />
            </div>

            {isNewUser && (
              <>
                <div className="space-y-1">
                  <label htmlFor="fullName" className="text-sm font-medium">
                    Full name
                  </label>
                  <input
                    id="fullName"
                    type="text"
                    autoComplete="name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    aria-describedby={fieldErrors.fullName ? 'fullName-error' : undefined}
                    className={cn(
                      'w-full rounded-md border bg-surface-2 px-3 py-2 text-sm outline-none',
                      'focus:ring-2 focus:ring-ring focus:ring-offset-2',
                      fieldErrors.fullName ? 'border-destructive' : 'border-input'
                    )}
                  />
                  {fieldErrors.fullName && (
                    <p id="fullName-error" className="text-xs text-destructive">
                      {fieldErrors.fullName}
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <label htmlFor="password" className="text-sm font-medium">
                    Password
                  </label>
                  <input
                    id="password"
                    type="password"
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    aria-describedby={fieldErrors.password ? 'password-error' : 'password-hint'}
                    className={cn(
                      'w-full rounded-md border bg-surface-2 px-3 py-2 text-sm outline-none',
                      'focus:ring-2 focus:ring-ring focus:ring-offset-2',
                      fieldErrors.password ? 'border-destructive' : 'border-input'
                    )}
                  />
                  {fieldErrors.password ? (
                    <p id="password-error" className="text-xs text-destructive">
                      {fieldErrors.password}
                    </p>
                  ) : (
                    <p id="password-hint" className="text-xs text-muted-foreground">
                      Min 8 characters with uppercase, lowercase, and a number.
                    </p>
                  )}
                </div>
              </>
            )}

            {serverError && (
              <p role="alert" className="text-sm text-destructive">
                {serverError}
              </p>
            )}
            {needsSignOut && (
              <button
                type="button"
                onClick={handleSignOut}
                disabled={signingOut}
                className="w-full rounded-md border border-input px-4 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50"
              >
                {signingOut ? 'Signing out...' : 'Sign out'}
              </button>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {loading ? 'Accepting...' : isNewUser ? 'Create account & join' : 'Accept invitation'}
            </button>
          </form>
        )}
      </div>
    </AuthSplitLayout>
  )
}
