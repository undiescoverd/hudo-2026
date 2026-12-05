/**
 * Live two-user comment and reply loop (the core feature).
 *
 * Two real browsers, an agent and a talent, open the same video. The spec checks, with strict
 * assertions, that every comment and reply shows up for its author at once and for the OTHER
 * user within 10s WITHOUT a reload, and that all four are still there after both reload.
 *
 * Self-contained: it seeds its own throwaway agency (an agent, a talent, one video with one
 * version) through the service role, then purges it with cleanupRun (purge_agency). It needs
 * only the env vars the smoke suite already uses (see tests/e2e/fixtures/smoke.ts); a missing
 * one fails the run, it never skips. The video file does not exist in R2 (comments do not need
 * it), so nothing is uploaded and the purge only queues an empty prefix.
 *
 * Why it exists: a build under a running dev server once left the page un-hydrated, so Post and
 * Reply silently did nothing and the mocked unit suite stayed green.
 */
import { test, expect, type Browser, type Page } from '@playwright/test'
import { createServerClient } from '@supabase/ssr'
import { newRun, cleanupRun, requireEnv, type SmokeRun } from '../fixtures/smoke'

const OTHER_USER_MS = 10_000

async function seedAgency(run: SmokeRun): Promise<void> {
  const { admin } = run
  async function createUser(email: string, fullName: string): Promise<string> {
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password: run.password,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    })
    if (error || !data.user) throw new Error(`seed: createUser ${email}: ${error?.message}`)
    // Recorded at once so cleanup removes the account even if a later seed step fails.
    run.authUserIds = [...(run.authUserIds ?? []), data.user.id]
    return data.user.id
  }

  const agentId = await createUser(run.ownerEmail, run.ownerName)
  const talentId = await createUser(run.talentEmail, run.talentName)
  run.ownerId = agentId

  // Agency + users row + owner membership in one go (same RPC the register route uses).
  const { data: agencyId, error: agencyError } = await admin.rpc('create_agency_with_owner', {
    p_user_id: agentId,
    p_email: run.ownerEmail,
    p_full_name: run.ownerName,
    p_agency_name: run.agencyName,
    p_slug: `smoke-${run.runId}`,
  })
  if (agencyError || !agencyId) throw new Error(`seed: agency: ${agencyError?.message}`)
  run.agencyId = agencyId as string

  // The reviewing user is a plain agent, not the owner.
  const demote = await admin
    .from('memberships')
    .update({ role: 'agent' })
    .eq('user_id', agentId)
    .eq('agency_id', agencyId)
  if (demote.error) throw new Error(`seed: agent role: ${demote.error.message}`)

  const talentRow = await admin
    .from('users')
    .insert({ id: talentId, email: run.talentEmail, full_name: run.talentName })
  if (talentRow.error) throw new Error(`seed: talent row: ${talentRow.error.message}`)
  const talentMember = await admin
    .from('memberships')
    .insert({ user_id: talentId, agency_id: agencyId, role: 'talent' })
  if (talentMember.error) throw new Error(`seed: talent membership: ${talentMember.error.message}`)

  const video = await admin
    .from('videos')
    .insert({
      agency_id: agencyId,
      talent_id: talentId,
      title: `Smoke comments ${run.runId}`,
      status: 'in_review',
    })
    .select('id')
    .single()
  if (video.error || !video.data) throw new Error(`seed: video: ${video.error?.message}`)
  const videoId = video.data.id as string

  // Deliberate service-role test seed: a brand-new video with a fixed v1, so there is no version
  // race and create_video_version (which also bumps storage usage) is not needed.
  const version = await admin
    .from('video_versions')
    .insert({
      video_id: videoId,
      agency_id: agencyId,
      version_number: 1,
      r2_key: `smoke/${run.runId}/v1.mp4`,
      file_size_bytes: 1024,
      duration_seconds: 10,
      uploaded_by: talentId,
    })
    .select('id')
    .single()
  if (version.error || !version.data) throw new Error(`seed: version: ${version.error?.message}`)
  run.videoId = videoId
  run.versionId = version.data.id as string
  const active = await admin
    .from('videos')
    .update({ active_version_id: run.versionId })
    .eq('id', videoId)
  if (active.error) throw new Error(`seed: active version: ${active.error.message}`)
}

/**
 * Resolves once Supabase Realtime reports "Subscribed to PostgreSQL" for this version's channel:
 * a `system` frame with extension postgres_changes and status ok, sent after the join reply,
 * when the database change feed is actually live. Matched on the version id (in the topic), not
 * on the topic prefix. Must be attached BEFORE goto.
 */
function watchRealtimeJoin(page: Page, versionId: string): Promise<void> {
  return new Promise((resolve) => {
    page.on('websocket', (ws) => {
      ws.on('framereceived', (frame) => {
        const data = typeof frame.payload === 'string' ? frame.payload : ''
        if (
          data.includes(versionId) &&
          data.includes('"extension":"postgres_changes"') &&
          data.includes('"status":"ok"')
        ) {
          resolve()
        }
      })
    })
  })
}

function composer(page: Page) {
  return page.getByRole('textbox', { name: 'Comment', exact: true })
}

/** The comment panel: the "Comments · N" heading's grandparent (header div, then panel root). */
function panel(page: Page) {
  return page.getByRole('heading', { name: /^Comments/ }).locator('xpath=../..')
}

async function openVideo(page: Page, run: SmokeRun): Promise<void> {
  const joined = watchRealtimeJoin(page, run.versionId!)
  await page.goto(`/videos/${run.videoId}`)
  await expect(composer(page)).toBeVisible({ timeout: 30_000 })
  // The consent banner is fixed to the bottom and covers the Post button in a short viewport.
  const decline = page.getByRole('button', { name: 'Decline', exact: true })
  if (await decline.isVisible()) await decline.click()
  await expect(decline).toBeHidden()
  await Promise.race([
    joined,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('realtime channel never joined within 20s')), 20_000)
    ),
  ])
}

/** Exactly one element in the comment panel shows this text. A duplicate fails here. */
function shown(page: Page, text: string) {
  return panel(page).getByText(text, { exact: true })
}

/** Click, then require the comments POST to come back 201 (persisted, not just optimistic). */
async function submitAndAwaitCreated(page: Page, submit: () => Promise<void>): Promise<void> {
  const created = page.waitForResponse(
    (r) =>
      r.request().method() === 'POST' &&
      /\/api\/videos\/[^/]+\/versions\/[^/]+\/comments$/.test(new URL(r.url()).pathname),
    { timeout: OTHER_USER_MS }
  )
  await submit()
  expect((await created).status()).toBe(201)
}

async function postComment(page: Page, text: string): Promise<void> {
  await composer(page).fill(text)
  await submitAndAwaitCreated(page, () =>
    page.getByRole('button', { name: 'Post', exact: true }).click()
  )
  await expect(shown(page, text)).toHaveCount(1, { timeout: OTHER_USER_MS })
}

async function postReply(page: Page, parentText: string, text: string): Promise<void> {
  const parent = panel(page).locator('div.group').filter({ hasText: parentText }).last()
  await parent
    .getByRole('button', { name: /^Reply to / })
    .first()
    .click()
  await page.getByRole('textbox', { name: /^Reply to / }).fill(text)
  await submitAndAwaitCreated(page, () =>
    page.getByRole('button', { name: 'Reply', exact: true }).click()
  )
  await expect(shown(page, text)).toHaveCount(1, { timeout: OTHER_USER_MS })
}

/**
 * Signs a user in from Node and returns the cookies the app reads, so the browser never calls
 * /api/auth/signin (rate limited to 5 per 15 min per IP, which the rest of the smoke suite
 * already uses up). @supabase/ssr produces the exact cookie format the middleware expects.
 * The service-role key is accepted as the API key for the password grant; the session that
 * comes back belongs to the user, so no anon-key env var is needed.
 */
async function signInCookies(
  email: string,
  password: string
): Promise<{ name: string; value: string }[]> {
  const jar = new Map<string, string>()
  const supabase = createServerClient(
    requireEnv('SMOKE_SUPABASE_URL'),
    requireEnv('SMOKE_SUPABASE_SERVICE_ROLE_KEY'),
    {
      cookies: {
        getAll: () => [...jar].map(([name, value]) => ({ name, value })),
        setAll: (list) => {
          for (const { name, value, options } of list) {
            if (!value || options?.maxAge === 0) jar.delete(name)
            else jar.set(name, value)
          }
        },
      },
      auth: { persistSession: true, autoRefreshToken: false },
    }
  )
  const { error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) throw new Error(`sign-in for ${email} failed: ${error.message}`)
  // The cookie write happens from an auth-state callback; wait for it rather than sleeping.
  await expect.poll(() => jar.size, { timeout: 5_000 }).toBeGreaterThan(0)
  return [...jar].map(([name, value]) => ({ name, value }))
}

async function signedInPage(browser: Browser, email: string, password: string) {
  const ctx = await browser.newContext()
  const baseURL = requireEnv('PLAYWRIGHT_TEST_URL')
  const cookies = await signInCookies(email, password)
  await ctx.addCookies(cookies.map(({ name, value }) => ({ name, value, url: baseURL })))
  const page = await ctx.newPage()
  return { ctx, page }
}

// A covered or disabled button fails in 15s instead of waiting out the whole test timeout.
test.use({ actionTimeout: 15_000 })

let run: SmokeRun | undefined
let testPassed = false

// Cleanup has its own hook and timeout, so a slow or failing purge cannot hide the real
// failure: its error is logged, and rethrown only when the test itself passed.
test.afterAll(async () => {
  test.setTimeout(120_000)
  if (!run) return
  try {
    await cleanupRun(run)
  } catch (e) {
    console.error('comments-live cleanup failed:', e instanceof Error ? e.message : e)
    if (testPassed) throw e
  }
})

test('two users see each other comments and replies live, and after reload', async ({
  browser,
}) => {
  test.setTimeout(180_000)
  const r = (run = newRun())
  const contexts: { close(): Promise<void> }[] = []
  try {
    await seedAgency(r)
    // Both users are signed in from Node; the browsers must never hit /api/auth/signin.
    const talentSide = await signedInPage(browser, r.talentEmail, r.password)
    contexts.push(talentSide.ctx)
    const agentSide = await signedInPage(browser, r.ownerEmail, r.password)
    contexts.push(agentSide.ctx)
    const talent = talentSide.page
    const agent = agentSide.page

    const signInRequests: string[] = []
    for (const page of [talent, agent]) {
      page.on('request', (req) => {
        if (new URL(req.url()).pathname === '/api/auth/signin') signInRequests.push(req.url())
      })
    }

    await openVideo(talent, r)
    await openVideo(agent, r)

    const talentTop = `Talent comment ${r.runId}`
    const agentTop = `Agent comment ${r.runId}`
    const agentReply = `Agent reply ${r.runId}`
    const talentReply = `Talent reply ${r.runId}`

    await test.step('talent comment reaches the agent live', async () => {
      await postComment(talent, talentTop)
      await expect(shown(agent, talentTop)).toHaveCount(1, { timeout: OTHER_USER_MS })
    })

    await test.step('agent comment reaches the talent live', async () => {
      await postComment(agent, agentTop)
      await expect(shown(talent, agentTop)).toHaveCount(1, { timeout: OTHER_USER_MS })
    })

    await test.step('agent reply to the talent comment reaches the talent live', async () => {
      await postReply(agent, talentTop, agentReply)
      await expect(shown(talent, agentReply)).toHaveCount(1, { timeout: OTHER_USER_MS })
    })

    await test.step('talent reply to the agent comment reaches the agent live', async () => {
      await postReply(talent, agentTop, talentReply)
      await expect(shown(agent, talentReply)).toHaveCount(1, { timeout: OTHER_USER_MS })
    })

    await test.step('all four persist for both users after a reload', async () => {
      for (const page of [talent, agent]) {
        await page.reload()
        await expect(composer(page)).toBeVisible({ timeout: 30_000 })
        for (const text of [talentTop, agentTop, agentReply, talentReply]) {
          await expect(shown(page, text)).toHaveCount(1, { timeout: OTHER_USER_MS })
        }
      }
    })

    expect(signInRequests, 'the browsers must not call /api/auth/signin').toEqual([])
    testPassed = true
  } finally {
    for (const c of contexts) await c.close().catch(() => undefined)
  }
})
