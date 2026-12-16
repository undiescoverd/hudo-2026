/**
 * Invite accept flow (client side): accept -> auto sign-in -> /dashboard, with fallbacks.
 *
 * Run: pnpm exec tsx --test lib/invite-client.test.ts
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { randomBytes } from 'node:crypto'
import {
  ACCOUNT_INCOMPLETE_MESSAGE,
  acceptInvite,
  sameEmail,
  getInviteMode,
  signInFallbackUrl,
  type InviteInfo,
} from './invite-client'
import { safeRedirect } from './auth-validation'

// Generated per run: no credential literal in source (public repo).
const PASSWORD = `Aa1!${randomBytes(8).toString('hex')}`
const TOKEN = 'ab'.repeat(32)

const newUser: InviteInfo = { valid: true, email: 'talent@example.com', userExists: false }

type Call = { url: string; body: Record<string, unknown> }

function fakeFetch(responses: Record<string, { status: number; body?: unknown } | 'throw'>) {
  const calls: Call[] = []
  const fn = (async (url: string, init?: { body?: string }) => {
    calls.push({ url, body: JSON.parse(init?.body ?? '{}') })
    const r = responses[url]
    if (!r || r === 'throw') throw new Error('network')
    return new Response(JSON.stringify(r.body ?? {}), { status: r.status })
  }) as unknown as typeof fetch
  return { fn, calls }
}

describe('getInviteMode', () => {
  it('anonymous: new vs existing user', () => {
    assert.equal(getInviteMode(newUser), 'new-user')
    assert.equal(getInviteMode({ ...newUser, userExists: true }), 'existing-user')
  })
  it('signed in as the invitee (case-insensitive) vs someone else', () => {
    assert.equal(getInviteMode({ ...newUser, signedInEmail: 'Talent@Example.com' }), 'signed-in')
    assert.equal(getInviteMode({ ...newUser, signedInEmail: 'other@example.com' }), 'mismatch')
  })
})

describe('acceptInvite', () => {
  it('new user: accepts, signs in with the chosen password, lands on /dashboard', async () => {
    const f = fakeFetch({
      '/api/invitations/accept': { status: 200 },
      '/api/auth/signin': { status: 200 },
    })
    const out = await acceptInvite({
      token: TOKEN,
      invitation: newUser,
      fullName: 'T Alent',
      password: PASSWORD,
      fetchFn: f.fn,
    })
    assert.deepEqual(out, { kind: 'signed-in', to: '/dashboard' })
    assert.deepEqual(
      f.calls.map((c) => c.url),
      ['/api/invitations/accept', '/api/auth/signin']
    )
    assert.deepEqual(f.calls[1].body, { email: 'talent@example.com', password: PASSWORD })
  })

  it('the password only goes to the accept and sign-in endpoints', async () => {
    const f = fakeFetch({
      '/api/invitations/accept': { status: 200 },
      '/api/auth/signin': { status: 401 },
    })
    const out = await acceptInvite({
      token: TOKEN,
      invitation: newUser,
      fullName: 'T',
      password: PASSWORD,
      fetchFn: f.fn,
    })
    assert.ok(f.calls.every((c) => ['/api/invitations/accept', '/api/auth/signin'].includes(c.url)))
    assert.ok(!JSON.stringify(out).includes(PASSWORD))
  })

  for (const [name, signin] of [
    ['rejects', { status: 401 }],
    ['throws', 'throw'],
  ] as const) {
    it(`auto sign-in ${name}: falls back to prefilled sign-in with redirect=/dashboard`, async () => {
      const f = fakeFetch({
        '/api/invitations/accept': { status: 200 },
        '/api/auth/signin': signin,
      })
      const out = await acceptInvite({
        token: TOKEN,
        invitation: newUser,
        fullName: 'T',
        password: PASSWORD,
        fetchFn: f.fn,
      })
      assert.deepEqual(out, {
        kind: 'fallback',
        to: '/auth/signin?email=talent%40example.com&redirect=/dashboard',
      })
    })
  }

  it('existing user not signed in: accepts without a password, then goes to prefilled sign-in', async () => {
    const f = fakeFetch({ '/api/invitations/accept': { status: 200 } })
    const out = await acceptInvite({
      token: TOKEN,
      invitation: { ...newUser, userExists: true },
      fullName: '',
      password: '',
      fetchFn: f.fn,
    })
    assert.equal(out.kind, 'fallback')
    assert.equal(f.calls.length, 1)
    assert.deepEqual(f.calls[0].body, { token: TOKEN })
  })

  it('already signed in as the invitee: accepts with no password and no second sign-in', async () => {
    const f = fakeFetch({ '/api/invitations/accept': { status: 200 } })
    const out = await acceptInvite({
      token: TOKEN,
      invitation: { ...newUser, userExists: true, signedInEmail: 'talent@example.com' },
      fullName: '',
      password: '',
      fetchFn: f.fn,
    })
    assert.deepEqual(out, { kind: 'signed-in', to: '/dashboard' })
    assert.deepEqual(f.calls, [{ url: '/api/invitations/accept', body: { token: TOKEN } }])
  })

  it('signed in as someone else: never calls the server', async () => {
    const f = fakeFetch({})
    const out = await acceptInvite({
      token: TOKEN,
      invitation: { ...newUser, signedInEmail: 'other@example.com' },
      fullName: 'T',
      password: PASSWORD,
      fetchFn: f.fn,
    })
    assert.equal(out.kind, 'error')
    assert.equal(f.calls.length, 0)
  })

  it('server mismatch (403) is surfaced as an error and no sign-in is attempted', async () => {
    const f = fakeFetch({
      '/api/invitations/accept': {
        status: 403,
        body: { error: 'This invitation is for a different account.', code: 'email_mismatch' },
      },
    })
    const out = await acceptInvite({
      token: TOKEN,
      invitation: newUser,
      fullName: 'T',
      password: PASSWORD,
      fetchFn: f.fn,
    })
    assert.equal(out.kind, 'error')
    assert.equal(f.calls.length, 1)
  })

  it('410 reads as an invalid invitation', async () => {
    const f = fakeFetch({ '/api/invitations/accept': { status: 410 } })
    const out = await acceptInvite({
      token: TOKEN,
      invitation: newUser,
      fullName: 'T',
      password: PASSWORD,
      fetchFn: f.fn,
    })
    assert.deepEqual(out, { kind: 'invalid' })
  })
})

describe('signed-in edge cases', () => {
  it('trims and lowercases when comparing emails', () => {
    assert.equal(sameEmail(' Talent@Example.com ', 'talent@example.com'), true)
    assert.equal(getInviteMode({ ...newUser, signedInEmail: ' TALENT@example.com ' }), 'signed-in')
    assert.equal(sameEmail('a@b.co', 'c@b.co'), false)
  })

  it('matching session with no profile row (server 400) gets a friendly message', async () => {
    const f = fakeFetch({
      '/api/invitations/accept': {
        status: 400,
        body: { error: 'Password is required for new users' },
      },
    })
    const out = await acceptInvite({
      token: TOKEN,
      invitation: { ...newUser, signedInEmail: 'talent@example.com' },
      fullName: '',
      password: '',
      fetchFn: f.fn,
    })
    assert.deepEqual(out, {
      kind: 'error',
      message: ACCOUNT_INCOMPLETE_MESSAGE,
      code: 'account_incomplete',
    })
    assert.match(ACCOUNT_INCOMPLETE_MESSAGE, /Sign out and accept the invite again/)
  })
})

describe('fallback redirect safety', () => {
  it('the fallback URL passes the open-redirect check as /dashboard', () => {
    const url = new URL(signInFallbackUrl('a+b@example.com'), 'http://localhost')
    assert.equal(url.searchParams.get('email'), 'a+b@example.com')
    assert.equal(safeRedirect(url.searchParams.get('redirect')), '/dashboard')
  })
  it('malicious redirect values are rejected', () => {
    for (const bad of ['//evil.com', 'https://evil.com', '/\\evil.com']) {
      assert.equal(safeRedirect(bad), '/dashboard')
    }
  })
})
