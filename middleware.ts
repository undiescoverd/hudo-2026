import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { safeRedirect } from '@/lib/auth-validation'
import { HOME_PATH } from '@/lib/landing'

/**
 * Public paths that do not require authentication.
 */
const PUBLIC_PATHS = [
  '/auth/signin',
  '/auth/register',
  '/auth/invite',
  '/auth/forgot-password',
  '/auth/reset-password',
  '/auth/callback',
  '/guest',
  // Legal pages (app/(public)/) — drafted copy, awaiting legal review.
  '/terms',
  '/privacy',
  '/dpa',
  '/offline',
]

// Validate at module load time so a missing env var surfaces on the first
// request with a clear message. Note this fails EVERY matched request
// (including public /guest and /auth pages), not just protected ones.
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  throw new Error(
    'Missing required Supabase environment variables: NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY'
  )
}

/** Roles that can access /admin routes. */
const ADMIN_ROLES = new Set(['owner', 'admin_agent'])

/** Roles that can access /agent routes. */
const AGENT_ROLES = new Set(['owner', 'admin_agent', 'agent'])

// Explicit role sets rather than lib/auth roleAtLeast(): an unknown role string
// has indexOf -1 there, which would pass the check (fail open).
// /talent is not role-gated here: it is a bare redirect to /dashboard (#249),
// handled early in middleware(), so a user with no memberships gets the redirect, not a 403.
const GATED_PREFIXES: Array<[string, Set<string>]> = [
  ['/admin', ADMIN_ROLES],
  ['/agent', AGENT_ROLES],
]

/** True when pathname is `base` itself or a sub-path of it (not `/basex`). */
function hasPrefix(pathname: string, base: string): boolean {
  return pathname === base || pathname.startsWith(base + '/')
}

/** True when the pathname is public (exact match or a sub-path of a public entry). */
export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some((p) => hasPrefix(pathname, p))
}

/**
 * Returns the set of roles required for a given pathname, or null if no
 * role restriction applies (authenticated users of any role may access it).
 */
export function requiredRolesFor(pathname: string): Set<string> | null {
  return GATED_PREFIXES.find(([base]) => hasPrefix(pathname, base))?.[1] ?? null
}

/**
 * True when a signed-in user holding `roles` (across all their agencies) may
 * not open `pathname`. We do not enforce a specific agency context here.
 */
export function isForbidden(pathname: string, roles: string[]): boolean {
  const required = requiredRolesFor(pathname)
  return required !== null && !roles.some((role) => required.has(role))
}

/**
 * /upload is talent-only (S5-NAV-006: Hudo is review-only for agents). Unlike the
 * /admin and /agent gates, a non-talent is REDIRECTED to /dashboard rather than
 * shown a 403, and that includes a signed-in user with no memberships at all.
 * Returns the redirect target, or null when the user may open the page. Any
 * talent membership is enough (mixed-role users are deferred); the upload API
 * re-checks the role per agency.
 */
export function uploadRedirectFor(pathname: string, roles: string[]): string | null {
  if (!hasPrefix(pathname, '/upload')) return null
  return roles.includes('talent') ? null : '/dashboard'
}

/**
 * Page-level gates that redirect the wrong role to /dashboard with a real 307, before
 * any HTML streams. Without this, the (dashboard) loading.tsx Suspense boundary flushes
 * a 200 shell first and the page's own redirect() arrives client-side. Explicit role
 * sets, never roleAtLeast (fails open on unknown roles). The gate passes when ANY
 * membership holds an allowed role, so a mixed-role user keeps access.
 * - /videos (the list only; /videos/<id> stays open to talent): owner, admin_agent, agent
 * - /settings/team: owner, admin_agent, agent (the roles that can invite)
 * - /settings/billing: owner, admin_agent (the page still checks can_manage_billing)
 * Returns '/dashboard' when the user must leave, otherwise null. A user with no
 * memberships is redirected from the role-gated pages.
 */
export function pageRedirectFor(pathname: string, roles: string[]): string | null {
  const allowed = pageRolesFor(pathname)
  if (allowed === null) return null
  return roles.some((role) => allowed.has(role)) ? null : '/dashboard'
}

/** Roles allowed on a role-gated page path, or null when the path is not page-gated. */
function pageRolesFor(rawPathname: string): Set<string> | null {
  // Trailing slash is the same page (`/videos/`), but `/videos/<id>` stays open.
  const pathname = rawPathname.length > 1 ? rawPathname.replace(/\/+$/, '') || '/' : rawPathname
  if (pathname === '/videos') return AGENT_ROLES
  if (hasPrefix(pathname, '/settings/team')) return AGENT_ROLES
  if (hasPrefix(pathname, '/settings/billing')) return ADMIN_ROLES
  return null
}

/**
 * Next.js middleware for route protection (static files and /api are excluded
 * by the matcher below; API routes do their own auth).
 *
 * - Public paths pass straight through. /guest/* is public because guests are
 *   authenticated via signed tokens in API routes, not via Supabase Auth.
 * - Otherwise refreshes the Supabase session cookie, so Server Components see
 *   the session without a client-side hydration step.
 * - Redirects unauthenticated users to /auth/signin?redirect=<path>.
 * - Enforces role-based access on /admin and /agent by querying the
 *   memberships table. Returns 403 for insufficient role.
 * - /upload is talent-only: anyone without a talent membership is redirected
 *   to /dashboard (307), fail-closed on a memberships error.
 * - /videos (list), /settings/team, /settings/billing redirect the wrong role to
 *   /dashboard (307); see pageRedirectFor. /talent always redirects there.
 * - Fails closed: a getUser failure redirects to sign-in, a memberships failure
 *   returns 403 (/admin, /agent) or redirects to /dashboard (/upload, page gates).
 */
export async function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl
  // /auth/signin is public, but a signed-in visitor is sent on to their Dashboard.
  // Only GET/HEAD: the sign-out form's POST redirect also lands on this path.
  const isSignInPage =
    pathname === '/auth/signin' && (request.method === 'GET' || request.method === 'HEAD')
  if (isPublicPath(pathname) && !isSignInPage) {
    return NextResponse.next()
  }

  let response = NextResponse.next({ request })

  // Cookie handling pattern from @supabase/ssr docs: mutating request.cookies
  // alongside response.cookies is required so both server components and the
  // response cookie header stay in sync within the same request lifecycle.
  const supabase = createServerClient(SUPABASE_URL!, SUPABASE_ANON_KEY!, {
    cookies: {
      getAll() {
        return request.cookies.getAll()
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
        response = NextResponse.next({
          request,
        })
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options)
        )
      },
    },
  })

  // getUser() may refresh and rotate the session tokens via setAll above. Any
  // response other than `response` must carry those cookies too, or the browser
  // keeps a stale refresh token and the session can be revoked as reused.
  // Must read `response` at call time: setAll reassigns it.
  const withSessionCookies = (res: NextResponse) => {
    response.cookies.getAll().forEach((cookie) => res.cookies.set(cookie))
    return res
  }
  const forbidden = () => withSessionCookies(new NextResponse('Forbidden', { status: 403 }))
  const toSignIn = (redirectTo?: string) => {
    const signInUrl = request.nextUrl.clone()
    signInUrl.pathname = '/auth/signin'
    signInUrl.search = ''
    if (redirectTo) signInUrl.searchParams.set('redirect', redirectTo)
    return withSessionCookies(NextResponse.redirect(signInUrl))
  }
  const errMessage = (err: unknown) => (err as { message?: string })?.message ?? 'Unknown error'

  let user = null
  try {
    const { data } = await supabase.auth.getUser()
    user = data.user
  } catch (err) {
    console.error('[middleware] supabase.auth.getUser() failed:', errMessage(err))
    // Never block sign-in on an error: serve the page.
    return isSignInPage ? response : toSignIn()
  }

  if (isSignInPage) {
    // A failure message (?error=, from /auth/callback) must stay visible.
    if (!user || request.nextUrl.searchParams.has('error')) return response
    // Same-origin path only (safeRedirect); never loop back to sign-in itself.
    const target = new URL(
      safeRedirect(request.nextUrl.searchParams.get('redirect'), HOME_PATH),
      request.url
    )
    if (target.pathname === '/auth/signin') {
      target.pathname = HOME_PATH
      target.search = ''
    }
    return withSessionCookies(NextResponse.redirect(target))
  }

  if (!user) {
    // Preserve the intended destination, query included (e.g. a ?t= deep link).
    return toSignIn(pathname + search)
  }

  const toDashboard = () => {
    // Not nextUrl.clone(): NextURL keeps a request's trailing slash (`/videos/` would
    // redirect to `/dashboard/`).
    const dashboardUrl = new URL('/dashboard', request.url)
    return withSessionCookies(NextResponse.redirect(dashboardUrl))
  }

  // /talent redirects everyone, so it needs no memberships query.
  if (hasPrefix(pathname, '/talent')) return toDashboard()

  const isUploadPath = hasPrefix(pathname, '/upload')
  const isPageGated = pageRolesFor(pathname) !== null
  if (requiredRolesFor(pathname) !== null || isUploadPath || isPageGated) {
    try {
      const { data, error } = await supabase
        .from('memberships')
        .select('role')
        .eq('user_id', user.id)
      if (error) throw error

      const roles = (data ?? []).map((m: { role: string }) => m.role)
      if (uploadRedirectFor(pathname, roles) !== null) {
        return toDashboard()
      }
      if (pageRedirectFor(pathname, roles) !== null) {
        return toDashboard()
      }
      if (isForbidden(pathname, roles)) {
        return forbidden()
      }
    } catch (err) {
      console.error('[middleware] memberships query failed:', errMessage(err))
      return isUploadPath || isPageGated ? toDashboard() : forbidden()
    }
  }

  return response
}

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimisation)
     * - favicon.ico
     * - api routes (handled individually)
     * - named root static files (/icons/*, robots.txt, sitemap.xml, /sw.js,
     *   /manifest.webmanifest). Listed by name, not by extension, so a page
     *   path like /talent/x.png can never skip the auth check.
     */
    '/((?!_next/static|_next/image|favicon\\.ico$|api/|icons/|robots\\.txt$|sitemap\\.xml$|sw\\.js$|manifest\\.webmanifest$).*)',
  ],
}
