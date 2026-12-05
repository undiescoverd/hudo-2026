/**
 * Behavioural tests for GET /api/videos/:videoId/thumbnail.
 *
 * The real handler runs end to end with Supabase REST/Auth and Upstash stubbed at the fetch
 * layer and the Next request scope (cookies()) supplied via AsyncLocalStorage, the same approach
 * as the status route test. R2 URL signing is real (local, no network).
 *
 * Run: pnpm exec tsx "app/api/videos/[videoId]/thumbnail/route.behavior.test.ts"
 */

import assert from 'node:assert/strict'
import type { NextRequest } from 'next/server'
import { afterEach, before, describe, it } from 'node:test'

const SB = 'https://sb.thumb-route.test'
const REDIS = 'https://redis.thumb-route.test'
const AGENCY = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const USER = '11111111-1111-4111-8111-111111111111'
const VIDEO = '22222222-2222-4222-8222-222222222222'
const KEY = `${AGENCY}/${VIDEO}/thumbnail.jpg`
const realFetch = globalThis.fetch

let GET: (req: NextRequest, ctx: { params: { videoId: string } }) => Promise<Response>
let runInScope: <T>(fn: () => Promise<T>) => Promise<T>

let signedIn = true
let thumbnailKey: string | null = KEY
let videoExists = true
let isMember = true
let role = 'talent'
let ownerId = USER
let redisCount = 1
let redisLimits: number[] = []

function installFetch() {
  globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
    let body: unknown
    if (typeof init.body === 'string') {
      try {
        body = JSON.parse(init.body)
      } catch {
        body = init.body
      }
    }
    if (url.origin === REDIS) {
      const n = Array.isArray(body) ? body.length : 1
      const items = Array.from({ length: n }, () => ({ result: redisCount }))
      redisLimits.push(JSON.stringify(body).length)
      return Response.json(Array.isArray(body) ? items : items[0])
    }
    const json = (status: number, b: unknown) =>
      new Response(JSON.stringify(b), {
        status,
        headers: { 'content-type': 'application/json' },
      })
    // PostgREST returns an object for .single()/.maybeSingle() requests, an array otherwise.
    const wantsObject = new Headers(init.headers).get('accept')?.includes('pgrst.object')
    const rows = (list: unknown[]) =>
      wantsObject
        ? list.length
          ? json(200, list[0])
          : json(406, { code: 'PGRST116', message: 'no rows', details: '', hint: null })
        : json(200, list)

    if (url.pathname === '/auth/v1/user') {
      if (!signedIn) return json(401, { message: 'no session' })
      return json(200, {
        id: USER,
        aud: 'authenticated',
        role: 'authenticated',
        email: 'talent@thumb-route.test',
        app_metadata: {},
        user_metadata: {},
        created_at: new Date().toISOString(),
      })
    }
    if (url.pathname === '/rest/v1/videos') {
      return rows(
        videoExists
          ? [{ id: VIDEO, agency_id: AGENCY, thumbnail_r2_key: thumbnailKey, talent_id: ownerId }]
          : []
      )
    }
    if (url.pathname === '/rest/v1/memberships') {
      return rows(isMember ? [{ role }] : [])
    }
    return json(404, { message: `unexpected ${url.pathname}` })
  }) as typeof fetch
}

function get(videoId = VIDEO) {
  installFetch()
  const req = new Request(`http://localhost:3000/api/videos/${videoId}/thumbnail`, {
    method: 'GET',
    // Documents the intent: a browser <img> follows the redirect itself.
    redirect: 'manual',
  }) as unknown as NextRequest
  return runInScope(() => GET(req, { params: { videoId } }))
}

before(async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = SB
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-thumb-route-test'
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'svc-thumb-route-test'
  process.env.UPSTASH_REDIS_REST_URL = REDIS
  process.env.UPSTASH_REDIS_REST_TOKEN = 'redis-thumb-route-test'
  process.env.R2_ACCESS_KEY_ID = 'r2-key-id-thumb-test'
  process.env.R2_SECRET_ACCESS_KEY = 'r2-secret-thumb-test'
  process.env.R2_ACCOUNT_ID = 'acct123'
  process.env.R2_BUCKET_NAME = 'thumb-bucket'
  const { AsyncLocalStorage } = await import('node:async_hooks')
  ;(globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage = AsyncLocalStorage
  const { requestAsyncStorage } =
    await import('next/dist/client/components/request-async-storage.external')
  const session = {
    access_token: 'access-thumb-route-test',
    refresh_token: 'refresh-thumb-route-test',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: { id: USER, aud: 'authenticated' },
  }
  const cookieList = [{ name: 'sb-sb-auth-token', value: JSON.stringify(session) }]
  const cookies = { getAll: () => cookieList, set: () => {}, get: () => undefined }
  runInScope = (fn) =>
    requestAsyncStorage.run({ cookies, mutableCookies: cookies } as never, fn) as Promise<never>
  ;({ GET } = await import('./route'))
})

afterEach(() => {
  globalThis.fetch = realFetch
  signedIn = true
  thumbnailKey = KEY
  videoExists = true
  isMember = true
  role = 'talent'
  ownerId = USER
  redisCount = 1
  redisLimits = []
})

describe('GET /api/videos/:videoId/thumbnail', () => {
  it('302-redirects to a short-lived signed R2 URL, cacheable privately for 600s', async () => {
    const res = await get()
    assert.equal(res.status, 302)
    assert.equal(res.headers.get('cache-control'), 'private, max-age=600')
    const location = new URL(res.headers.get('location') as string)
    // Virtual-hosted style (bucket.account.r2...), matching the CSP img-src wildcard host.
    assert.equal(location.host, 'thumb-bucket.acct123.r2.cloudflarestorage.com')
    assert.equal(location.pathname, `/${KEY}`)
    assert.ok(location.searchParams.get('X-Amz-Signature'), 'URL is signed')
    assert.equal(location.searchParams.get('X-Amz-Expires'), '900')
  })

  it("403s a talent reading another talent's thumbnail, with no redirect", async () => {
    ownerId = '99999999-9999-4999-8999-999999999999'
    const res = await get()
    assert.equal(res.status, 403)
    assert.equal(res.headers.get('location'), null)
  })

  it('lets a talent read their own thumbnail (302)', async () => {
    const res = await get()
    assert.equal(res.status, 302)
  })

  it("still lets an agent in the agency read any talent's thumbnail (302)", async () => {
    role = 'agent'
    ownerId = '99999999-9999-4999-8999-999999999999'
    const res = await get()
    assert.equal(res.status, 302)
  })

  it('404s when the video has no thumbnail', async () => {
    thumbnailKey = null
    const res = await get()
    assert.equal(res.status, 404)
    assert.equal(res.headers.get('location'), null)
  })

  it('403s an unknown video id (no existence oracle)', async () => {
    videoExists = false
    const res = await get()
    assert.equal(res.status, 403)
    assert.equal(res.headers.get('location'), null)
  })

  it('403s a caller with no membership in the video agency, with no redirect', async () => {
    isMember = false
    const res = await get()
    assert.equal(res.status, 403)
    assert.equal(res.headers.get('location'), null)
  })

  it('401s an unauthenticated caller', async () => {
    signedIn = false
    const res = await get()
    assert.equal(res.status, 401)
    assert.equal(res.headers.get('location'), null)
  })

  it('400s a malformed video id', async () => {
    const res = await get('not-a-uuid')
    assert.equal(res.status, 400)
  })

  it('429s with Retry-After when the rate limit is exceeded', async () => {
    redisCount = 100_000
    const res = await get()
    assert.equal(res.status, 429)
    assert.ok(res.headers.get('retry-after'))
  })

  it('allows a 100-row dashboard render: up to 300 reads per minute are under the limit', async () => {
    // The limiter is called with the per-minute cap; a count of 300 is still allowed.
    redisCount = 300
    const res = await get()
    assert.equal(res.status, 302)
    redisCount = 301
    const over = await get()
    assert.equal(over.status, 429)
  })
})
