/**
 * GET /api/invitations/validate returns the caller's own session email (signedInEmail).
 *
 * Run: pnpm exec tsx app/api/invitations/validate/route.test.ts
 */
import assert from 'node:assert/strict'
import { describe, it, before, beforeEach, after } from 'node:test'
import { createRequire } from 'node:module'
import { NextRequest } from 'next/server'

const TOKEN = 'cd'.repeat(32)

let sessionEmail: string | null = null

function fakeFrom(table: string) {
  const data =
    table === 'invitations'
      ? {
          id: 'inv-1',
          email: 'talent@example.com',
          role: 'talent',
          agency_id: 'agency-1',
          expires_at: new Date(Date.now() + 86_400_000).toISOString(),
          accepted_at: null,
        }
      : table === 'agencies'
        ? { name: 'Acme' }
        : null
  const builder: Record<string, unknown> = {
    select: () => builder,
    eq: () => builder,
    limit: () => builder,
    single: () => Promise.resolve({ data, error: null }),
    then: (resolve: (r: unknown) => unknown) =>
      resolve({ data: table === 'users' ? [{ id: 'u1' }] : data, error: null }),
  }
  return builder
}

const realFetch = globalThis.fetch
const saved: Record<string, string | undefined> = {}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let supabaseJs: any
let realCreateClient: unknown
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let sessionModule: any
let realLookup: unknown
let GET: (req: NextRequest) => Promise<Response>

const call = () =>
  GET(
    new NextRequest(`http://localhost/api/invitations/validate?token=${TOKEN}`, {
      headers: { 'x-forwarded-for': '203.0.113.20' },
    })
  )

describe('GET /api/invitations/validate — signedInEmail', () => {
  before(async () => {
    for (const k of [
      'NEXT_PUBLIC_SUPABASE_URL',
      'SUPABASE_SERVICE_ROLE_KEY',
      'UPSTASH_REDIS_REST_URL',
      'UPSTASH_REDIS_REST_TOKEN',
    ]) {
      saved[k] = process.env[k]
    }
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://fake.supabase.co'
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'fake-service-role'
    process.env.UPSTASH_REDIS_REST_URL = 'https://fake.upstash.io'
    process.env.UPSTASH_REDIS_REST_TOKEN = 'fake_token'
    globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
      const sent = JSON.parse(String(init?.body ?? '[]'))
      const payload = Array.isArray(sent[0]) ? sent.map(() => ({ result: 1 })) : { result: 1 }
      return new Response(JSON.stringify(payload), { status: 200 })
    }) as typeof fetch

    const req = createRequire(import.meta.url)
    supabaseJs = req('@supabase/supabase-js')
    realCreateClient = supabaseJs.createClient
    supabaseJs.createClient = () => ({ from: fakeFrom })
    sessionModule = req('../../../../lib/invite-session')
    realLookup = sessionModule.sessionDeps.lookup
    sessionModule.sessionDeps.lookup = async () =>
      sessionEmail ? { id: 'session-user', email: sessionEmail } : null
    ;({ GET } = await import('./route'))
  })

  after(() => {
    globalThis.fetch = realFetch
    supabaseJs.createClient = realCreateClient
    sessionModule.sessionDeps.lookup = realLookup
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
  })

  beforeEach(() => {
    sessionEmail = null
  })

  it('returns the caller own email when signed in', async () => {
    sessionEmail = 'me@example.com'
    const body = (await (await call()).json()) as Record<string, unknown>
    assert.equal(body.valid, true)
    assert.equal(body.signedInEmail, 'me@example.com')
  })

  it('returns null when signed out', async () => {
    const body = (await (await call()).json()) as Record<string, unknown>
    assert.equal(body.valid, true)
    assert.equal(body.signedInEmail, null)
  })
})
