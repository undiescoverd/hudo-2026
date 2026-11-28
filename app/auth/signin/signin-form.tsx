'use client'

import { useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { safeRedirect } from '@/lib/auth-validation'
import { cn } from '@/lib/utils'
import { AuthSplitLayout } from '@/app/auth/_components/AuthSplitLayout'

type FieldError = { email?: string; password?: string }

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// Carries the typed email to /auth/forgot-password without putting it in the URL.
const PREFILL_EMAIL_KEY = 'hudo:prefill-email'

function validate(email: string, password: string): FieldError {
  const errors: FieldError = {}
  if (!email) {
    errors.email = 'Email is required'
  } else if (!EMAIL_RE.test(email)) {
    errors.email = 'Please enter a valid email address'
  }
  if (!password) errors.password = 'Password is required'
  return errors
}

/** An `email` query param is only used to prefill the field when it looks like an email. */
export function prefillEmail(raw: string | null): string {
  const value = raw?.trim() ?? ''
  return EMAIL_RE.test(value) ? value : ''
}

/** The current URL without the `email` param (keeps path, `redirect` and anything else). */
export function urlWithoutEmail(pathname: string, search: string): string {
  const params = new URLSearchParams(search)
  params.delete('email')
  const qs = params.toString()
  return qs ? `${pathname}?${qs}` : pathname
}

export function SignInFooter() {
  return (
    <div className="space-y-1 text-center text-sm text-muted-foreground">
      <p>
        New agency?{' '}
        <Link href="/auth/register" className="underline underline-offset-4 hover:text-foreground">
          Create an account
        </Link>
      </p>
      <p>Talent: ask your agent for an invite</p>
    </div>
  )
}

export default function SignInForm() {
  const searchParams = useSearchParams()
  const redirect = safeRedirect(searchParams.get('redirect'))

  const [email, setEmail] = useState(() => prefillEmail(searchParams.get('email')))
  const [password, setPassword] = useState('')
  const [fieldErrors, setFieldErrors] = useState<FieldError>({})
  const [serverError, setServerError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  // The email was only needed to prefill the field: keep it out of the address bar,
  // history and any URL-capturing tooling.
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has('email')) return
    window.history.replaceState(
      window.history.state,
      '',
      urlWithoutEmail(window.location.pathname, window.location.search)
    )
  }, [])

  function handleForgotPasswordClick() {
    const trimmedEmail = email.trim()
    if (!trimmedEmail) return
    try {
      sessionStorage.setItem(PREFILL_EMAIL_KEY, trimmedEmail)
    } catch {
      // storage unavailable (private mode / quota) — navigate without prefill
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setServerError(null)

    const trimmedEmail = email.trim()
    const errors = validate(trimmedEmail, password)
    setFieldErrors(errors)
    if (Object.keys(errors).length > 0) return

    setLoading(true)
    try {
      const res = await fetch('/api/auth/signin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: trimmedEmail, password }),
      })
      const data = await res.json()
      if (!res.ok) {
        setServerError(data.error ?? 'Sign in failed. Please try again.')
      } else {
        window.location.href = redirect
      }
    } catch {
      setServerError('An unexpected error occurred. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthSplitLayout>
      <div className="space-y-6">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold">Sign in</h1>
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div className="space-y-1">
            <label htmlFor="email" className="text-sm font-medium">
              Email
            </label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-describedby={fieldErrors.email ? 'email-error' : undefined}
              className={cn(
                'w-full rounded-md border bg-surface-2 px-3 py-2 text-sm outline-none',
                'focus:ring-2 focus:ring-ring focus:ring-offset-2',
                fieldErrors.email ? 'border-destructive' : 'border-input'
              )}
            />
            {fieldErrors.email && (
              <p id="email-error" className="text-xs text-destructive">
                {fieldErrors.email}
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
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-describedby={fieldErrors.password ? 'password-error' : undefined}
              className={cn(
                'w-full rounded-md border bg-surface-2 px-3 py-2 text-sm outline-none',
                'focus:ring-2 focus:ring-ring focus:ring-offset-2',
                fieldErrors.password ? 'border-destructive' : 'border-input'
              )}
            />
            {fieldErrors.password && (
              <p id="password-error" className="text-xs text-destructive">
                {fieldErrors.password}
              </p>
            )}
            <p className="text-right">
              <Link
                href="/auth/forgot-password"
                onClick={handleForgotPasswordClick}
                className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
              >
                Forgot password?
              </Link>
            </p>
          </div>

          {serverError && (
            <p role="alert" className="text-sm text-destructive">
              {serverError}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            {loading ? 'Signing in...' : 'Sign in'}
          </button>
        </form>

        <SignInFooter />
      </div>
    </AuthSplitLayout>
  )
}
