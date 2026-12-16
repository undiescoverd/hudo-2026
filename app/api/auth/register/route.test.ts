/**
 * Unit tests for registration API route validation and rate limiting logic.
 *
 * Tests the pure validatePassword function and rate limit key/constant expectations.
 * Uses the Node.js built-in test runner (node --test) — no extra dependency needed.
 *
 * Run: npx tsx --test app/api/auth/register/route.test.ts
 */

import { validatePassword } from '../../../../lib/auth-validation'
import { AUTH_RATE_LIMIT, AUTH_RATE_WINDOW } from '../../../../lib/rate-limit'
import { NEUTRAL_RESPONSE_FLOOR_MS, noticeLimitKey } from '../../../../lib/existing-account-notice'
import assert from 'node:assert/strict'
import { afterEach, before, describe, it } from 'node:test'
import { randomBytes } from 'node:crypto'
import type { NextRequest } from 'next/server'

describe('validatePassword', () => {
  it('rejects passwords shorter than 8 characters', () => {
    assert.match(validatePassword('Short1') ?? '', /at least 8 characters/)
  })

  it('rejects passwords without an uppercase letter', () => {
    assert.match(validatePassword('lowercase1') ?? '', /uppercase/)
  })

  it('rejects passwords without a lowercase letter', () => {
    assert.match(validatePassword('UPPERCASE1') ?? '', /lowercase/)
  })

  it('rejects passwords without a number', () => {
    assert.match(validatePassword('NoNumberHere') ?? '', /number/)
  })

  it('accepts a valid password', () => {
    assert.equal(validatePassword('ValidPass1'), null)
  })

  it('accepts a password with special characters', () => {
    assert.equal(validatePassword('Valid@Pass1!'), null)
  })
})

describe('register rate limiting — key format', () => {
  it('IP key follows auth:register:ip:{ip} pattern', () => {
    const ip = '10.0.0.1'
    const key = `auth:register:ip:${ip}`
    assert.equal(key, 'auth:register:ip:10.0.0.1')
  })

  it('email key follows auth:register:email:{normalizedEmail} pattern', () => {
    const email = '  User@Test.COM  '
    const key = `auth:register:email:${email.trim().toLowerCase()}`
    assert.equal(key, 'auth:register:email:user@test.com')
  })
})

describe('register rate limiting — constants', () => {
  it('limit is 5 attempts per window', () => {
    assert.equal(AUTH_RATE_LIMIT, 5)
  })

  it('window is 900 seconds (15 minutes)', () => {
    assert.equal(AUTH_RATE_WINDOW, 900)
  })

  it('Retry-After header value matches window', () => {
    assert.equal(String(AUTH_RATE_WINDOW), '900')
  })
})

// ---------------------------------------------------------------------------
// Handler behaviour — Supabase REST/Auth and Upstash are stubbed at the fetch layer
// ---------------------------------------------------------------------------

type Handler = (url: URL, init: RequestInit) => { status: number; body?: unknown }

const SB = 'https://sb.register.test'
const REDIS = 'https://redis.register.test'
const USER_ID = '11111111-2222-4333-8444-555555555555'
const DEFAULT_EMAIL = 'jane@stellar.test'
const realFetch = globalThis.fetch

let calls: { method: string; url: URL; body: unknown }[] = []
let rateLimited = false
let noticeLimited = false
let noticeHits = new Map<string, number>()
let noticeStateful = false
let resendStatus = 200
let resendCalls: { method: string; pathname: string; body: Record<string, unknown> }[] = []
let handlers: { slug: Handler; signup: Handler; rpc: Handler; del: Handler; users: Handler }
let POST: (req: NextRequest) => Promise<Response>

function freshHandlers() {
  handlers = {
    slug: () => ({ status: 200, body: [] }),
    signup: () => ({
      status: 200,
      body: {
        id: USER_ID,
        email: 'a@b.co',
        identities: [{ id: 'x' }],
        aud: 'authenticated',
        created_at: new Date().toISOString(),
      },
    }),
    users: () => ({ status: 200, body: [] }),
    rpc: () => ({ status: 200, body: '"agency-id"' }),
    del: () => ({ status: 200, body: {} }),
  }
}

function installFetch() {
  globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
    const method = (init.method ?? 'GET').toUpperCase()
    let body: unknown = undefined
    if (typeof init.body === 'string') {
      try {
        body = JSON.parse(init.body)
      } catch {
        body = init.body
      }
    }
    if (url.origin === REDIS) {
      // INCR returns 1 (allowed) or 99 (over the limit). The per-address notice cap can be
      // exhausted on its own without tripping the register limiter.
      // Match the notice cap by the exact key the route builds for the default test address
      // (hashed, lowercased), so the stub follows the real key shape rather than a substring.
      const noticeKey = noticeLimitKey(DEFAULT_EMAIL)
      // Upstash sends ["incr", key] (or a pipeline of such arrays): compare the exact element.
      const isNoticeKey = (Array.isArray(body) ? body.flat(2) : []).includes(noticeKey)
      const n = Array.isArray(body) ? body.length : 1
      let result: number
      if (isNoticeKey && noticeStateful) {
        // Behave like a real INCR counter so a second request in the window sees the cap.
        const hits = (noticeHits.get(noticeKey) ?? 0) + 1
        noticeHits.set(noticeKey, hits)
        result = hits
      } else {
        const over = isNoticeKey ? noticeLimited : rateLimited
        result = over ? 99 : 1
      }
      const items = Array.from({ length: n }, () => ({ result }))
      return Response.json(Array.isArray(body) ? items : items[0])
    }
    if (url.origin === 'https://api.resend.com') {
      resendCalls.push({ method, pathname: url.pathname, body: body as Record<string, unknown> })
      return resendStatus === 200
        ? Response.json({ id: 'email-id' })
        : Response.json({ name: 'application_error', message: 'boom' }, { status: resendStatus })
    }
    calls.push({ method, url, body })
    let r: { status: number; body?: unknown }
    if (url.pathname === '/rest/v1/agencies') r = handlers.slug(url, init)
    else if (url.pathname === '/rest/v1/users') r = handlers.users(url, init)
    else if (url.pathname === '/auth/v1/signup') r = handlers.signup(url, init)
    else if (url.pathname === '/rest/v1/rpc/create_agency_with_owner') r = handlers.rpc(url, init)
    else if (url.pathname.startsWith('/auth/v1/admin/users/')) r = handlers.del(url, init)
    else r = { status: 404, body: { message: `unexpected ${method} ${url.pathname}` } }
    const payload =
      typeof r.body === 'string' ? r.body : r.body === undefined ? null : JSON.stringify(r.body)
    return new Response(payload, {
      status: r.status,
      headers: { 'content-type': 'application/json' },
    })
  }) as typeof fetch
}

function req(overrides: Record<string, unknown> = {}) {
  const body = {
    fullName: 'Jane Owner',
    agencyName: 'Stellar Talent',
    email: DEFAULT_EMAIL,
    password: `Aa1!${randomBytes(12).toString('hex')}`,
    ...overrides,
  }
  return new Request('http://localhost:3000/api/auth/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }) as unknown as NextRequest
}

const callsTo = (p: string) => calls.filter((c) => c.url.pathname.startsWith(p))

describe('register handler — agency + owner at sign-up', () => {
  before(async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = SB
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = `anon-${randomBytes(8).toString('hex')}`
    process.env.SUPABASE_SERVICE_ROLE_KEY = `svc-${randomBytes(8).toString('hex')}`
    process.env.UPSTASH_REDIS_REST_URL = REDIS
    process.env.UPSTASH_REDIS_REST_TOKEN = randomBytes(8).toString('hex')
    process.env.NEXT_PUBLIC_SITE_URL = 'https://app.register.test'
    process.env.RESEND_API_KEY = `re_${randomBytes(8).toString('hex')}`
    process.env.RESEND_FROM_EMAIL = 'noreply@hudoapp.register.test'
    ;({ POST } = await import('./route'))
  })

  afterEach(() => {
    globalThis.fetch = realFetch
  })

  function setup() {
    calls = []
    rateLimited = false
    noticeLimited = false
    noticeStateful = false
    noticeHits = new Map()
    resendStatus = 200
    resendCalls = []
    freshHandlers()
    installFetch()
  }

  it('rejects a missing agency name with 400', async () => {
    setup()
    const res = await POST(req({ agencyName: undefined }))
    assert.equal(res.status, 400)
    assert.equal(calls.length, 0)
  })

  it('rejects a blank, symbol-only or over-long agency name with 400', async () => {
    setup()
    for (const agencyName of ['   ', '!!!', 'x'.repeat(101)]) {
      assert.equal((await POST(req({ agencyName }))).status, 400, agencyName)
    }
    assert.equal(calls.length, 0)
  })

  it('still returns 429 + Retry-After when rate limited', async () => {
    setup()
    rateLimited = true
    const res = await POST(req())
    assert.equal(res.status, 429)
    assert.equal(res.headers.get('Retry-After'), String(AUTH_RATE_WINDOW))
    assert.equal(calls.length, 0)
  })

  it('returns 409 and never calls signUp when the slug is taken', async () => {
    setup()
    handlers.slug = () => ({ status: 200, body: [{ id: 'existing' }] })
    const res = await POST(req())
    assert.equal(res.status, 409)
    assert.match(((await res.json()) as { error: string }).error, /agency/i)
    assert.equal(callsTo('/auth/v1/signup').length, 0)
    assert.equal(callsTo('/rest/v1/rpc').length, 0)
  })

  it('maps RPC unique_violation (race) to 409 and deletes the auth user', async () => {
    setup()
    handlers.rpc = () => ({
      status: 409,
      body: {
        code: '23505',
        message: 'duplicate key value violates unique constraint "agencies_slug_key"',
      },
    })
    const res = await POST(req())
    assert.equal(res.status, 409)
    const del = callsTo('/auth/v1/admin/users/')
    assert.equal(del.length, 1)
    assert.equal(del[0].method, 'DELETE')
    assert.ok(del[0].url.pathname.endsWith(USER_ID))
  })

  it('maps a 23505 on another constraint to 500 and still deletes the fresh auth user', async () => {
    setup()
    handlers.rpc = () => ({
      status: 409,
      body: {
        code: '23505',
        message: 'duplicate key value violates unique constraint "users_email_key"',
      },
    })
    const res = await POST(req())
    assert.equal(res.status, 500)
    assert.equal(callsTo('/auth/v1/admin/users/').length, 1)
  })

  it('unconfirmed repeat sign-up (existing users row): generic success, no RPC, no delete', async () => {
    setup()
    handlers.users = () => ({ status: 200, body: [{ id: USER_ID }] })
    const res = await POST(req())
    assert.equal(res.status, 200)
    assert.deepEqual(await res.json(), { success: true, session: false })
    assert.equal(callsTo('/rest/v1/rpc').length, 0)
    assert.equal(callsTo('/auth/v1/admin/users/').length, 0)
  })

  it('users lookup error: 500, no RPC, no delete', async () => {
    setup()
    handlers.users = () => ({ status: 500, body: { code: 'XX000', message: 'boom' } })
    const res = await POST(req())
    assert.equal(res.status, 500)
    assert.equal(callsTo('/rest/v1/rpc').length, 0)
    assert.equal(callsTo('/auth/v1/admin/users/').length, 0)
  })

  it('RPC error for an auth user older than the request: no delete', async () => {
    setup()
    handlers.signup = () => ({
      status: 200,
      body: {
        id: USER_ID,
        email: 'a@b.co',
        identities: [{ id: 'x' }],
        aud: 'authenticated',
        created_at: new Date(Date.now() - 10 * 60_000).toISOString(),
      },
    })
    handlers.rpc = () => ({ status: 400, body: { code: 'XX000', message: 'boom' } })
    const res = await POST(req())
    assert.equal(res.status, 500)
    assert.equal(callsTo('/auth/v1/admin/users/').length, 0)
  })

  it('rejects a full name over 100 characters with 400 before any network call', async () => {
    setup()
    const res = await POST(req({ fullName: 'x'.repeat(101) }))
    assert.equal(res.status, 400)
    assert.equal(calls.length, 0)
  })

  it('maps any other RPC error to 500 and deletes the auth user', async () => {
    setup()
    handlers.rpc = () => ({ status: 400, body: { code: 'XX000', message: 'boom' } })
    const res = await POST(req())
    assert.equal(res.status, 500)
    assert.equal(callsTo('/auth/v1/admin/users/').length, 1)
  })

  it('existing email (empty identities): no RPC, no delete, generic success', async () => {
    setup()
    handlers.signup = () => ({
      status: 200,
      body: { id: USER_ID, email: 'a@b.co', identities: [], aud: 'authenticated' },
    })
    const res = await POST(req())
    assert.equal(res.status, 200)
    assert.deepEqual(await res.json(), { success: true, session: false })
    assert.equal(callsTo('/rest/v1/rpc').length, 0)
    assert.equal(callsTo('/auth/v1/admin/users/').length, 0)
  })

  describe('already-registered address: notice to its owner (S4-AUTH-001)', () => {
    const EXISTING = () => ({
      status: 200,
      body: { id: USER_ID, email: 'a@b.co', identities: [], aud: 'authenticated' },
    })

    it('emails the address once, from the configured sender, with sign-in and reset links', async () => {
      setup()
      handlers.signup = EXISTING
      const res = await POST(req({ email: 'Jane@Stellar.Test' }))
      assert.equal(res.status, 200)
      assert.equal(resendCalls.length, 1)
      assert.equal(resendCalls[0].method, 'POST')
      assert.equal(resendCalls[0].pathname, '/emails')
      const sent = resendCalls[0].body
      assert.deepEqual(sent.to, ['Jane@Stellar.Test'])
      assert.equal(sent.from, 'noreply@hudoapp.register.test')
      const html = String(sent.html)
      assert.match(html, /https:\/\/app\.register\.test\/auth\/signin/)
      assert.match(html, /https:\/\/app\.register\.test\/auth\/forgot-password/)
    })

    it('answers exactly like a fresh sign-up (same status, same body)', async () => {
      setup()
      const fresh = await POST(req())
      const freshBody = await fresh.json()
      const freshStatus = fresh.status

      setup()
      handlers.signup = EXISTING
      const existing = await POST(req())
      assert.equal(existing.status, freshStatus)
      assert.deepEqual(await existing.json(), freshBody)
      assert.equal(existing.headers.get('content-type'), fresh.headers.get('content-type'))
    })

    it("never puts the registrant's name or agency name in the email", async () => {
      setup()
      handlers.signup = EXISTING
      await POST(req({ fullName: 'Totally Evil Person', agencyName: 'Evil Phishing Agency' }))
      assert.equal(resendCalls.length, 1)
      const blob = JSON.stringify(resendCalls[0].body)
      assert.doesNotMatch(blob, /Evil/i)
    })

    it('sends exactly one email for two attempts in the same window (real counter)', async () => {
      setup()
      handlers.signup = EXISTING
      noticeStateful = true
      const first = await POST(req())
      const second = await POST(req({ email: 'JANE@stellar.test' })) // same mailbox, other case
      assert.equal(first.status, 200)
      assert.equal(second.status, 200)
      assert.deepEqual(await first.json(), await second.json())
      assert.equal(resendCalls.length, 1)
    })

    it('links are bare paths on the configured origin: no token or query string', async () => {
      setup()
      handlers.signup = EXISTING
      await POST(req())
      const html = String(resendCalls[0].body.html)
      const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1])
      assert.deepEqual(hrefs.sort(), [
        'https://app.register.test/auth/forgot-password',
        'https://app.register.test/auth/signin',
      ])
    })

    it('sends nothing once the per-address cap is used, and still answers the same', async () => {
      setup()
      handlers.signup = EXISTING
      noticeLimited = true
      const res = await POST(req())
      assert.equal(res.status, 200)
      assert.deepEqual(await res.json(), { success: true, session: false })
      assert.equal(resendCalls.length, 0)
    })

    it('still answers the same when the email provider fails, and logs no address', async () => {
      setup()
      handlers.signup = EXISTING
      resendStatus = 500
      const logged: string[] = []
      const saved = { error: console.error, warn: console.warn, log: console.log }
      console.error = (...a: unknown[]) => void logged.push(a.join(' '))
      console.warn = (...a: unknown[]) => void logged.push(a.join(' '))
      console.log = (...a: unknown[]) => void logged.push(a.join(' '))
      let res: Response
      try {
        res = await POST(req({ email: 'private.person@stellar.test' }))
      } finally {
        Object.assign(console, saved)
      }
      assert.equal(res.status, 200)
      assert.deepEqual(await res.json(), { success: true, session: false })
      assert.ok(
        logged.some((line) => line.includes('existing-account notice not sent')),
        'the failure should be logged without the address'
      )
      assert.doesNotMatch(logged.join('\n'), /private\.person|stellar\.test/i)
    })

    it('does not respond faster than the neutral-response floor', async () => {
      setup()
      handlers.signup = EXISTING
      const started = Date.now()
      await POST(req())
      const elapsed = Date.now() - started
      assert.ok(elapsed >= NEUTRAL_RESPONSE_FLOOR_MS - 50, `responded in ${elapsed}ms`)
    })

    it('builds the email links from configured origin, never from a spoofed Host', async () => {
      setup()
      handlers.signup = EXISTING
      const savedSite = process.env.NEXT_PUBLIC_SITE_URL
      const savedVercel = process.env.VERCEL_URL
      delete process.env.NEXT_PUBLIC_SITE_URL
      delete process.env.VERCEL_URL
      try {
        const spoofed = new Request('http://evil.example/api/auth/register', {
          method: 'POST',
          headers: { 'content-type': 'application/json', host: 'evil.example' },
          body: JSON.stringify({
            fullName: 'Jane Owner',
            agencyName: 'Stellar Talent',
            email: 'jane@stellar.test',
            password: `Aa1!${randomBytes(12).toString('hex')}`,
          }),
        }) as unknown as NextRequest
        await POST(spoofed)
      } finally {
        if (savedSite !== undefined) process.env.NEXT_PUBLIC_SITE_URL = savedSite
        if (savedVercel !== undefined) process.env.VERCEL_URL = savedVercel
      }
      assert.equal(resendCalls.length, 1)
      const html = String(resendCalls[0].body.html)
      assert.doesNotMatch(html, /evil\.example/)
      assert.match(html, /http:\/\/localhost:3000\/auth\/signin/)
    })

    it('a new sign-up sends no notice of ours (Supabase sends its own confirmation)', async () => {
      setup()
      await POST(req())
      assert.equal(resendCalls.length, 0)
    })

    it('an unconfirmed repeat sign-up sends no notice either (Supabase re-sends the confirmation)', async () => {
      setup()
      handlers.users = () => ({ status: 200, body: [{ id: USER_ID }] })
      await POST(req())
      assert.equal(resendCalls.length, 0)
    })

    it('an unconfirmed repeat sign-up is also padded to the floor', async () => {
      setup()
      handlers.users = () => ({ status: 200, body: [{ id: USER_ID }] })
      const started = Date.now()
      const res = await POST(req())
      const elapsed = Date.now() - started
      assert.deepEqual(await res.json(), { success: true, session: false })
      assert.ok(elapsed >= NEUTRAL_RESPONSE_FLOOR_MS - 50, `responded in ${elapsed}ms`)
    })
  })

  it('success without a session: calls the RPC with slug and reports session=false', async () => {
    setup()
    const res = await POST(req())
    assert.equal(res.status, 200)
    assert.deepEqual(await res.json(), { success: true, session: false })
    const rpc = callsTo('/rest/v1/rpc/create_agency_with_owner')
    assert.equal(rpc.length, 1)
    assert.deepEqual(rpc[0].body, {
      p_user_id: USER_ID,
      p_email: 'jane@stellar.test',
      p_full_name: 'Jane Owner',
      p_agency_name: 'Stellar Talent',
      p_slug: 'stellar-talent',
    })
    assert.equal(callsTo('/auth/v1/admin/users/').length, 0)
  })

  it('success with a session: reports session=true and never returns tokens', async () => {
    setup()
    handlers.signup = () => ({
      status: 200,
      body: {
        access_token: 'at',
        refresh_token: 'rt',
        token_type: 'bearer',
        expires_in: 3600,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: { id: USER_ID, email: 'a@b.co', identities: [{ id: 'x' }], aud: 'authenticated' },
      },
    })
    const res = await POST(req())
    assert.equal(res.status, 200)
    assert.deepEqual(await res.json(), { success: true, session: true })
  })

  it('sends emailRedirectTo with next=/dashboard', async () => {
    setup()
    await POST(req())
    const signup = callsTo('/auth/v1/signup')[0]
    assert.match(
      decodeURIComponent(signup.url.searchParams.get('redirect_to') ?? ''),
      /\/auth\/callback\?next=\/dashboard$/
    )
  })
})
