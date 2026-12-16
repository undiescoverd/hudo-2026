import { before, test } from 'node:test'
import assert from 'node:assert/strict'
import { NextRequest } from 'next/server'
import type * as MiddlewareModule from './middleware'

process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://127.0.0.1:1'
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'dummy-anon-key'

type Mw = typeof MiddlewareModule
let config: Mw['config']
let isPublicPath: Mw['isPublicPath']
let requiredRolesFor: Mw['requiredRolesFor']
let isForbidden: Mw['isForbidden']
let uploadRedirectFor: Mw['uploadRedirectFor']
let pageRedirectFor: Mw['pageRedirectFor']
let middleware: Mw['middleware']
let matcher: RegExp

// Dynamic import so the env vars above are set before the module-level check runs.
before(async () => {
  ;({
    config,
    isPublicPath,
    requiredRolesFor,
    isForbidden,
    uploadRedirectFor,
    pageRedirectFor,
    middleware,
  } = await import('./middleware'))
  // Approximation of Next's compiled matcher (it also allows an optional
  // /_next/data/<build> prefix, .json suffix and trailing slash). Verified to
  // agree with getMiddlewareMatchers() on every path tested below.
  matcher = new RegExp('^' + config.matcher[0] + '$')
})

test('matcher matches app pages', () => {
  for (const p of [
    '/',
    '/dashboard',
    '/videos/123e4567-e89b-12d3-a456-426614174000',
    '/talent',
    '/settings/billing',
    '/auth/signin',
    // A file-like extension on a page path must not skip the auth check.
    '/talent/x.png',
    '/videos/abc.json',
    '/admin/x.js',
    '/favicon.icox',
  ]) {
    assert.ok(matcher.test(p), `should match ${p}`)
  }
})

test('matcher skips api, internals and static files', () => {
  for (const p of [
    '/api/webhooks/stripe',
    '/api/cron/storage-reconcile',
    '/api/videos/x/playback-url',
    '/_next/static/chunks/a.js',
    '/_next/image',
    '/favicon.ico',
    '/sw.js',
    '/manifest.webmanifest',
    '/icons/icon-192.png',
    '/robots.txt',
    '/sitemap.xml',
  ]) {
    assert.ok(!matcher.test(p), `should not match ${p}`)
  }
})

test('isPublicPath: public pages', () => {
  for (const p of [
    '/auth/signin',
    '/auth/register',
    '/auth/invite/abc123',
    '/auth/forgot-password',
    '/auth/reset-password',
    '/auth/callback',
    '/guest/abc',
    '/guest/invalid',
    '/terms',
    '/privacy',
    '/dpa',
    '/offline',
  ]) {
    assert.equal(isPublicPath(p), true, p)
  }
})

test('isPublicPath: protected and prefix-confusion paths', () => {
  for (const p of [
    '/dashboard',
    '/videos',
    '/talent',
    '/',
    '/guestx',
    '/termsfoo',
    '/auth/signinx',
  ]) {
    assert.equal(isPublicPath(p), false, p)
  }
})

test('requiredRolesFor', () => {
  assert.deepEqual([...requiredRolesFor('/admin')!].sort(), ['admin_agent', 'owner'])
  assert.deepEqual([...requiredRolesFor('/agent/x')!].sort(), ['admin_agent', 'agent', 'owner'])
  // /talent is a bare redirect to /dashboard (#249), so it carries no role gate.
  assert.equal(requiredRolesFor('/talent'), null)
  assert.equal(requiredRolesFor('/dashboard'), null)
  assert.equal(requiredRolesFor('/administrator'), null)
})

test('isForbidden role rules', () => {
  assert.equal(isForbidden('/admin', ['owner']), false)
  assert.equal(isForbidden('/admin/x', ['admin_agent']), false)
  assert.equal(isForbidden('/admin', ['agent']), true)
  assert.equal(isForbidden('/admin', ['talent']), true)
  assert.equal(isForbidden('/agent', ['agent']), false)
  assert.equal(isForbidden('/agent', ['talent']), true)
  assert.equal(isForbidden('/talent', ['talent']), false)
  assert.equal(isForbidden('/talent', ['agent']), false)
  // A user with no memberships reaches the /talent → /dashboard redirect, not a 403.
  assert.equal(isForbidden('/talent', []), false)
  assert.equal(isForbidden('/agent', ['talent', 'agent']), false)
  assert.equal(isForbidden('/dashboard', []), false)
  assert.equal(isForbidden('/videos', ['talent']), false)
})

test('middleware redirects signed-out requests to sign-in with ?redirect=', async () => {
  for (const [path, expected] of [
    ['/dashboard', '/dashboard'],
    ['/talent', '/talent'],
    // Query goes into ?redirect=, not onto the sign-in URL itself.
    ['/videos/abc?t=30', '/videos/abc?t=30'],
  ]) {
    const res = await middleware(new NextRequest('http://localhost' + path))
    assert.ok([302, 307].includes(res.status), `${path}: status ${res.status}`)
    const loc = new URL(res.headers.get('location')!)
    assert.equal(loc.pathname, '/auth/signin', path)
    assert.equal(loc.searchParams.get('redirect'), expected, path)
    assert.equal(loc.searchParams.get('t'), null, path)
  }
})

test('middleware lets public paths through', async () => {
  const res = await middleware(new NextRequest('http://localhost/guest/abc'))
  assert.equal(res.headers.get('location'), null)
  assert.equal(res.status, 200)
})

test('middleware lets signed-out requests reach the legal pages (/terms, /privacy, /dpa)', async () => {
  for (const path of ['/terms', '/privacy', '/dpa']) {
    const res = await middleware(new NextRequest('http://localhost' + path))
    assert.equal(res.headers.get('location'), null, path)
    assert.equal(res.status, 200, path)
  }
})

test('middleware serves /offline without auth (no sign-in redirect)', async () => {
  const res = await middleware(new NextRequest('http://localhost/offline'))
  assert.equal(res.headers.get('location'), null)
  assert.equal(res.status, 200)
})

test('uploadRedirectFor: /upload is talent only, everyone else goes to /dashboard', () => {
  for (const path of ['/upload', '/upload/', '/upload/anything']) {
    assert.equal(uploadRedirectFor(path, ['talent']), null, path)
    // Mixed-role users pass with any talent membership.
    assert.equal(uploadRedirectFor(path, ['agent', 'talent']), null, path)
    for (const roles of [
      ['agent'],
      ['admin_agent'],
      ['owner'],
      ['owner', 'agent'],
      [],
      ['bogus'],
    ]) {
      assert.equal(uploadRedirectFor(path, roles), '/dashboard', `${path} ${roles.join()}`)
    }
  }
  // Other paths are untouched, including prefix look-alikes.
  for (const path of ['/dashboard', '/uploads', '/uploadx', '/videos/1', '/talent']) {
    assert.equal(uploadRedirectFor(path, []), null, path)
  }
})

test('uploadRedirectFor does not change the /admin and /agent 403 gates', () => {
  assert.equal(isForbidden('/upload', []), false)
  assert.equal(isForbidden('/admin', ['talent']), true)
  assert.equal(isForbidden('/agent', ['talent']), true)
})

// Signed-in behaviour: Supabase auth + REST stubbed at the fetch layer.
// Number of /rest/v1/memberships requests made by the most recent signedInMiddleware call.
let membershipQueries = 0
async function signedInMiddleware(
  path: string,
  memberships: Array<{ role: string }> | 'error',
  method = 'GET'
) {
  const realFetch = globalThis.fetch
  membershipQueries = 0
  const json = (status: number, b: unknown) =>
    new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } })
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
    if (url.pathname === '/auth/v1/user') {
      return json(200, {
        id: 'u1',
        aud: 'authenticated',
        role: 'authenticated',
        email: 'u@mw.test',
        app_metadata: {},
        user_metadata: {},
        created_at: new Date().toISOString(),
      })
    }
    if (url.pathname === '/rest/v1/memberships') {
      membershipQueries++
      return memberships === 'error'
        ? json(500, { code: 'XX000', message: 'boom', details: null, hint: null })
        : json(200, memberships)
    }
    return json(404, { message: 'unexpected ' + url.pathname })
  }) as typeof fetch
  const session = {
    access_token: 'a',
    refresh_token: 'r',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: { id: 'u1', aud: 'authenticated' },
  }
  const req = new NextRequest('http://localhost' + path, {
    method,
    headers: { cookie: `sb-127-auth-token=${encodeURIComponent(JSON.stringify(session))}` },
  })
  const origError = console.error
  console.error = () => {}
  try {
    return await middleware(req)
  } finally {
    globalThis.fetch = realFetch
    console.error = origError
  }
}

test('middleware: /upload redirects non-talent to /dashboard (307), not 403', async () => {
  for (const [label, memberships] of [
    ['agent', [{ role: 'agent' }]],
    ['admin_agent', [{ role: 'admin_agent' }]],
    ['owner', [{ role: 'owner' }]],
    ['zero memberships', []],
  ] as const) {
    for (const path of ['/upload', '/upload/anything']) {
      const res = await signedInMiddleware(path, [...memberships])
      assert.equal(res.status, 307, `${label} ${path}`)
      assert.equal(new URL(res.headers.get('location')!).pathname, '/dashboard', `${label} ${path}`)
    }
  }
})

test('middleware: /upload passes any user with a talent membership', async () => {
  for (const memberships of [[{ role: 'talent' }], [{ role: 'agent' }, { role: 'talent' }]]) {
    const res = await signedInMiddleware('/upload', memberships)
    assert.equal(res.status, 200)
    assert.equal(res.headers.get('location'), null)
  }
})

test('middleware: /upload fails closed to /dashboard when the memberships query errors', async () => {
  const res = await signedInMiddleware('/upload', 'error')
  assert.equal(res.status, 307)
  assert.equal(new URL(res.headers.get('location')!).pathname, '/dashboard')
})

test('middleware: /admin still returns 403 for a non-admin (gate untouched)', async () => {
  const res = await signedInMiddleware('/admin', [{ role: 'talent' }])
  assert.equal(res.status, 403)
})

test('pageRedirectFor: /videos list is agent-only, /videos/<id> stays open', () => {
  assert.equal(pageRedirectFor('/videos', ['talent']), '/dashboard')
  assert.equal(pageRedirectFor('/videos', []), '/dashboard')
  assert.equal(pageRedirectFor('/videos', ['bogus']), '/dashboard')
  assert.equal(pageRedirectFor('/videos', ['talent', 'agent']), null)
  for (const r of ['owner', 'admin_agent', 'agent']) {
    assert.equal(pageRedirectFor('/videos', [r]), null, r)
  }
  assert.equal(pageRedirectFor('/videos/abc', ['talent']), null)
  assert.equal(pageRedirectFor('/videos/abc', []), null)
})

test('pageRedirectFor: /settings/team is agent-only', () => {
  assert.equal(pageRedirectFor('/settings/team', ['talent']), '/dashboard')
  assert.equal(pageRedirectFor('/settings/team', []), '/dashboard')
  assert.equal(pageRedirectFor('/settings/team', ['owner']), null)
  assert.equal(pageRedirectFor('/settings/team', ['talent', 'agent']), null)
  assert.equal(pageRedirectFor('/settings/team/x', ['talent']), '/dashboard')
})

test('pageRedirectFor: /settings/billing is owner and admin_agent only', () => {
  assert.equal(pageRedirectFor('/settings/billing', ['talent']), '/dashboard')
  assert.equal(pageRedirectFor('/settings/billing', ['agent']), '/dashboard')
  assert.equal(pageRedirectFor('/settings/billing', []), '/dashboard')
  assert.equal(pageRedirectFor('/settings/billing', ['admin_agent']), null)
  assert.equal(pageRedirectFor('/settings/billing', ['owner']), null)
  assert.equal(pageRedirectFor('/settings/billingx', ['talent']), null)
})

test('pageRedirectFor: a trailing slash is the same page', () => {
  assert.equal(pageRedirectFor('/videos/', ['talent']), '/dashboard')
  assert.equal(pageRedirectFor('/videos/', ['agent']), null)
  assert.equal(pageRedirectFor('/videos/abc/', ['talent']), null)
  assert.equal(pageRedirectFor('/settings/team/', ['talent']), '/dashboard')
  assert.equal(pageRedirectFor('/settings/billing/', ['talent']), '/dashboard')
  assert.equal(pageRedirectFor('/', []), null)
})

test('pageRedirectFor: other paths untouched (/talent is handled earlier in middleware)', () => {
  assert.equal(pageRedirectFor('/talent', ['owner']), null)
  assert.equal(pageRedirectFor('/dashboard', []), null)
  assert.equal(pageRedirectFor('/settings/notifications', ['talent']), null)
})

test('middleware: gated pages 307 to /dashboard for the wrong role', async () => {
  for (const [path, memberships] of [
    ['/videos', [{ role: 'talent' }]],
    ['/settings/team', [{ role: 'talent' }]],
    ['/settings/billing', [{ role: 'talent' }]],
    ['/settings/billing', [{ role: 'agent' }]],
    ['/videos', []],
  ] as const) {
    const res = await signedInMiddleware(path, [...memberships])
    assert.equal(res.status, 307, path)
    assert.equal(new URL(res.headers.get('location')!).pathname, '/dashboard', path)
  }
})

test('middleware: /talent and sub-paths 307 to /dashboard without a memberships query', async () => {
  for (const path of ['/talent', '/talent/', '/talent/x']) {
    for (const memberships of [[{ role: 'owner' }], [{ role: 'talent' }], []] as const) {
      const res = await signedInMiddleware(path, [...memberships])
      assert.equal(res.status, 307, path)
      assert.equal(new URL(res.headers.get('location')!).pathname, '/dashboard', path)
      assert.equal(membershipQueries, 0, path)
    }
  }
})

test('middleware: a trailing slash cannot bypass the page gates', async () => {
  for (const path of ['/videos/', '/settings/team/', '/settings/billing/']) {
    const res = await signedInMiddleware(path, [{ role: 'talent' }])
    assert.equal(res.status, 307, path)
    assert.equal(new URL(res.headers.get('location')!).pathname, '/dashboard', path)
    assert.equal(membershipQueries, 1, path)
  }
  const open = await signedInMiddleware('/videos/abc/', [{ role: 'talent' }])
  assert.equal(open.status, 200)
  assert.equal(membershipQueries, 0)
})

test('middleware: gated pages pass for allowed roles, including mixed-role users', async () => {
  for (const [path, memberships] of [
    ['/videos', [{ role: 'agent' }]],
    ['/videos', [{ role: 'talent' }, { role: 'agent' }]],
    ['/videos/abc', [{ role: 'talent' }]],
    ['/settings/team', [{ role: 'talent' }, { role: 'owner' }]],
    ['/settings/billing', [{ role: 'admin_agent' }]],
    ['/settings/billing', [{ role: 'talent' }, { role: 'owner' }]],
    ['/settings/notifications', [{ role: 'talent' }]],
  ] as const) {
    const res = await signedInMiddleware(path, [...memberships])
    assert.equal(res.status, 200, path)
    assert.equal(res.headers.get('location'), null, path)
  }
})

test('middleware: gated pages fail closed when the memberships query errors', async () => {
  for (const path of ['/videos', '/settings/team', '/settings/billing']) {
    const res = await signedInMiddleware(path, 'error')
    assert.equal(res.status, 307, path)
    assert.equal(new URL(res.headers.get('location')!).pathname, '/dashboard', path)
  }
  // /videos/<id> is not gated, so it must not trigger a memberships query failure redirect.
  const open = await signedInMiddleware('/videos/abc', 'error')
  assert.equal(open.status, 200)
})

// /auth/signin for a signed-in user (Ian's decision: send them to their Dashboard).
// Memberships are 'error' on purpose: the signin path must never query them.
test('middleware: signed-in /auth/signin 307s to /dashboard without a memberships query', async () => {
  const res = await signedInMiddleware('/auth/signin', 'error')
  assert.equal(res.status, 307)
  assert.equal(new URL(res.headers.get('location')!).pathname, '/dashboard')
  assert.equal(membershipQueries, 0)
})

test('middleware: HEAD /auth/signin redirects like GET', async () => {
  const res = await signedInMiddleware('/auth/signin', 'error', 'HEAD')
  assert.equal(res.status, 307)
  assert.equal(new URL(res.headers.get('location')!).pathname, '/dashboard')
  assert.equal(membershipQueries, 0)
})

test('middleware: signed-in /auth/signin?error=… serves the page so the message stays visible', async () => {
  for (const path of ['/auth/signin?error=auth', '/auth/signin?error=auth&redirect=/videos/abc']) {
    const res = await signedInMiddleware(path, 'error')
    assert.equal(res.status, 200, path)
    assert.equal(res.headers.get('location'), null, path)
    assert.equal(membershipQueries, 0, path)
  }
})

test('middleware: signed-in /auth/signin honours a safe ?redirect=', async () => {
  const res = await signedInMiddleware('/auth/signin?redirect=/videos/abc?t=30', 'error')
  assert.equal(res.status, 307)
  const loc = new URL(res.headers.get('location')!)
  assert.equal(loc.origin, 'http://localhost')
  assert.equal(loc.pathname, '/videos/abc')
  assert.equal(loc.search, '?t=30')
})

test('middleware: signed-in /auth/signin ignores unsafe or looping ?redirect=', async () => {
  for (const target of [
    '//evil.com',
    'https://evil.com',
    '/\\evil.com',
    'javascript:alert(1)',
    '/auth/signin',
    '/auth/signin?redirect=/x',
  ]) {
    const res = await signedInMiddleware(
      '/auth/signin?redirect=' + encodeURIComponent(target),
      'error'
    )
    assert.equal(res.status, 307, target)
    const loc = new URL(res.headers.get('location')!)
    assert.equal(loc.origin, 'http://localhost', target)
    assert.equal(loc.pathname, '/dashboard', target)
  }
})

test('middleware: signed-out /auth/signin and a getUser failure serve the page', async () => {
  const realFetch = globalThis.fetch
  try {
    for (const mode of ['no-session', 'server-error', 'throws'] as const) {
      globalThis.fetch = (async () => {
        if (mode === 'throws') throw new Error('network down')
        return new Response(JSON.stringify({ message: 'x' }), {
          status: mode === 'server-error' ? 500 : 401,
          headers: { 'content-type': 'application/json' },
        })
      }) as typeof fetch
      const session = {
        access_token: 'a',
        refresh_token: 'r',
        token_type: 'bearer',
        expires_in: 3600,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: { id: 'u1', aud: 'authenticated' },
      }
      const headers =
        mode === 'no-session'
          ? undefined
          : { cookie: `sb-127-auth-token=${encodeURIComponent(JSON.stringify(session))}` }
      const origError = console.error
      console.error = () => {}
      let res
      try {
        res = await middleware(new NextRequest('http://localhost/auth/signin', { headers }))
      } finally {
        console.error = origError
      }
      assert.equal(res.status, 200, mode)
      assert.equal(res.headers.get('location'), null, mode)
    }
  } finally {
    globalThis.fetch = realFetch
  }
})

test('middleware: other /auth pages are unaffected for a signed-in user', async () => {
  for (const path of ['/auth/register', '/auth/forgot-password', '/auth/invite/abc']) {
    const res = await signedInMiddleware(path, 'error')
    assert.equal(res.status, 200, path)
    assert.equal(res.headers.get('location'), null, path)
  }
})

test('middleware: POST /auth/signin is not redirected (sign-out form posts land here)', async () => {
  const res = await signedInMiddleware('/auth/signin', [], 'POST')
  assert.equal(res.status, 200)
})
