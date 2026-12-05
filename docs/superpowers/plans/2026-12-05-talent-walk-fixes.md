# Talent click-through fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the real bugs found by the 2026-12-05 talent click-through on hudo-dev, and record why the remaining findings are not bugs.

**Architecture:** Four small PRs. Access gates move into the root `middleware.ts`, so a blocked page gets a real 307 before any HTML streams. Sentry's browser transport gets a consent gate that covers every envelope type. Timeline markers get accessible names. Upload gets Cancel plus a best-effort thumbnail. The upload work stacks on PR #276, which rewrites the upload page.

**Tech Stack:** Next.js 14 App Router, TypeScript strict, `@sentry/nextjs`, node:test via `tsx --test`, Playwright (live checks only).

**Spec:** The talent click-through report from this session (no separate doc). The findings and how this plan handles each:

| # | Finding | Handling |
|---|---|---|
| 1 | Talent can open `/settings/billing` (placeholder shown; the flag-off branch runs before any role check) | Task 1 |
| 2 | `/videos`, `/settings/team`, `/talent` return 200, then redirect client-side | Task 1. The pages already call `redirect()`, but `app/(dashboard)/loading.tsx` creates a Suspense boundary that flushes a 200 shell first, so the redirect arrives client-side. |
| 3 | No Cancel during upload | Task 4 (after #276 merges) |
| 4 | "Back to videos" on the talent video page | Already fixed by open PR #276 (back link goes to Dashboard for talent). No task. |
| 5 | No bottom tab bar on the video page at 390px | By design: `lib/nav-rules.ts:45` hides it on `/videos/*` because it would cover the sticky comment input. No task; decision D2 asks to confirm. |
| 6 | Black dashboard thumbnails | Task 5. Two causes. (a) `lib/thumbnail.ts` (`captureVideoThumbnail`, `uploadThumbnail`) exists, but nothing calls it, so every `thumbnail_r2_key` is null and the `bg-stage` box shows. (b) Even with a key, every `<img src="/api/videos/:id/thumbnail">` (`TrackerRow.tsx:38`, `NeedsYouStrip.tsx:63`, `VideoTable.tsx:116`, `videos/page.tsx`) would break: the GET returns JSON `{url}`, not an image, and CSP `img-src` (`next.config.js:19`) does not allow R2. |
| 7a | Timeline marker buttons have no accessible name | Task 3 |
| 7b | User menu items lack `role=menuitem` | Not a bug: `TalentNameMenu` (`components/layout/AppHeader.tsx:156`) is a disclosure (`aria-expanded` + `aria-controls`) with links, a valid WAI-ARIA pattern. No task. |
| 8 | Sentry envelope sent after cookies were declined | Task 2. `beforeSend` and `beforeSendTransaction` drop events, but session and client-report envelopes bypass both hooks. |
| 9 | "Failed to fetch" console noise on interrupted navigation | Not a bug: un-aborted fetches logged when navigation cancels them. No functional effect. No task. |
| 10 | Reply to a deleted parent stayed visible until reload | Seen once and not reproduced. Re-test after #279 merges, since that PR changes how delete events merge. No task. |
| 11 | Unknown video id shows an error panel with 403s | Expected behaviour. No task. |
| — | `/auth/signin` while signed in does not redirect | Decision D3. |
| 12 | Ian (2026-12-05): new comments and replies aren't coming up. Core feature: must be rock solid. | Task 6. A two-browser repro on the local server (running PR #279's realtime fix) passed: talent and agent comments and replies all appear on both sides in about 3s and persist after reload. No comment from Ian reached the dev or staging DB since 2026-12-04, so his test ran somewhere else; where is still to be confirmed. |

## Decisions (answered by Ian 2026-12-05)

Answers: D1 = capture in the browser. D2 = keep the tab bar hidden. D3 = redirect to `/dashboard` (built into the Task 1 branch). Tasks 4–5 wait for Ian to merge #276 and #277.


- **D1 Thumbnails:** capture the frame in the browser from the local file right after upload (recommended: no CORS issues, no server work), or leave the placeholder and design a server-side pipeline later.
- **D2 Tab bar on the video page:** keep it hidden (recommended, matches the comment input design), or show it.
- **D3 Signed-in user on `/auth/signin`:** redirect to `/dashboard` (recommended), or leave as is. Check first that the invite-accept flow never sends a signed-in user to `/auth/signin` on purpose (`app/auth/invite/[token]`).

## Global Constraints

- CLAUDE.md Critical Architecture Rules apply. In particular, deletes go only through the purge functions. There is no new delete path for cancelled uploads. `purge_empty_drafts` (`0026`) sweeps drafts older than 24h, but only from the daily `storage-purge` cron. Vercel crons fire only on the production deployment, so nothing sweeps drafts on dev or staging. Empty drafts must therefore be hidden in every list, not just the talent dashboard (Task 4).
- Middleware role checks use explicit role sets, never `roleAtLeast` (it fails open on unknown roles; Failure Log 2026-10-24).
- Middleware must keep failing closed: a memberships query error redirects or 403s, never passes.
- Every redirect from middleware goes through the existing `withSessionCookies` wrapper.
- Tests must be behavioural (render, call the function, assert the result). Source-regex tests get rejected in review.
- No new dependencies.
- Security review (`hudo-security-reviewer`) is required for Tasks 1, 2 and 4/5: middleware/auth, consent code and upload code are security surfaces.
- Branches are cut from `origin/main`: `chore/talent-access-gates`, `chore/sentry-consent-transport`, `chore/timeline-marker-a11y`, `chore/upload-cancel-thumbnail` (cut after #276 merges).
- Before every push: `pnpm format:check && pnpm type-check && pnpm lint && pnpm test`. Run `pnpm build` in a worktree or temp copy, never in the main checkout, because the dev server (tmux `hudo2`) uses its `.next`.
- Builders do NOT touch `SESSIONNOTES.md` (parallel same-spot conflicts, Failure Log 2026-11-21); the orchestrator adds the entries. Tasks 1 and 4 also update their `docs/flows/inventory.md` rows (F18/F24 for Task 1, F9 for Task 4).

## Review Focus

1. **A user with mixed roles** (agent in one agency, talent in another) must still reach `/videos` and `/settings/team`. The gate passes if ANY membership holds an allowed role. Test in Task 1.
2. **`/videos/<id>` must stay open to talent.** Only the exact `/videos` list path is gated. Test in Task 1.
3. **A memberships query error** on a gated settings path must not let the page through. Test in Task 1.
4. **Consent granted mid-session** must start sending immediately, with no reload. The transport reads consent on each `send`. Test in Task 2.
5. **Cancel during a multipart upload** must call the abort route once and leave no "Upload failed" state behind. A Cancel just as the upload completes must not leave a broken page. Tests in Task 4.

---

### Task 1: Server-side page gates in middleware (PR `chore/talent-access-gates`)

**Files:**
- Modify: `middleware.ts` (add `pageRedirectFor`, extend the gated branch at ~l.164)
- Modify: `app/(dashboard)/settings/billing/page.tsx` (role check before the flag check)
- Test: `middleware.test.ts`; billing page test if one exists (`app/(dashboard)/settings/billing/page.test.tsx`), otherwise cover the new helper only

**Interfaces:**
- Produces: `export function pageRedirectFor(pathname: string, roles: string[]): string | null` in `middleware.ts`. It returns `'/dashboard'` when the user must leave, otherwise `null`. Rules (exact paths, using `hasPrefix` except where noted):
  - `/videos`, exact match only (`pathname === '/videos'`): allowed roles `AGENT_ROLES` (`owner`, `admin_agent`, `agent`).
  - `/settings/team`: allowed roles `AGENT_ROLES`. These are exactly the roles `canInvite` accepts. Use the set, not `canInvite`, to avoid its prototype-key lookup.
  - `/settings/billing`: allowed roles `owner`, `admin_agent`. The page still checks `can_manage_billing`.
  - `/talent`: always `'/dashboard'`.
  - A user with no memberships gets `'/dashboard'` for the first three.

- [ ] **Step 1: Failing tests in `middleware.test.ts`**
  - `pageRedirectFor('/videos', ['talent'])` returns `'/dashboard'`.
  - `pageRedirectFor('/videos', ['talent', 'agent'])` returns `null`.
  - `pageRedirectFor('/videos/abc', ['talent'])` returns `null`.
  - `pageRedirectFor('/settings/team', ['talent'])` returns `'/dashboard'`.
  - `pageRedirectFor('/settings/team', ['owner'])` returns `null`.
  - `pageRedirectFor('/settings/billing', ['talent'])` and `(…, ['agent'])` return `'/dashboard'`.
  - `pageRedirectFor('/settings/billing', ['admin_agent'])` returns `null`.
  - `pageRedirectFor('/settings/billingx', ['talent'])` returns `null`.
  - `pageRedirectFor('/talent', ['owner'])` returns `'/dashboard'`.
  - `pageRedirectFor('/dashboard', [])` returns `null`.
  - `pageRedirectFor('/settings/team', [])` returns `'/dashboard'`.
  - Drive `middleware()` itself (the file already dynamic-imports it, with env vars set first) using a mocked supabase whose memberships query errors. A request for `/settings/billing` gets a 307 to `/dashboard` (Review Focus 3).
- [ ] **Step 2:** Run `pnpm exec tsx --test middleware.test.ts`. Expect FAIL (`pageRedirectFor` not exported). Add it to the file's dynamic import list.
- [ ] **Step 3: Implement.** Add `pageRedirectFor`. In `middleware()`, query memberships when `requiredRolesFor(pathname) !== null || isUploadPath || pageGated(pathname)`. Order the checks: `uploadRedirectFor`, then `pageRedirectFor`, then `isForbidden`. On a memberships error, gated page paths redirect to `/dashboard`, matching the upload fail-closed behaviour. Keep `/talent` out of the memberships query: redirect it before the query.
- [ ] **Step 4:** In `settings/billing/page.tsx`, resolve the user and the owner/admin_agent membership first, and `redirect('/dashboard')` when there is none. Only then show the flag-off placeholder. The page currently sends the no-membership case to `/settings/notifications` (~l.66); update any test that pins that. In `settings/team/page.tsx` (~l.46), change the non-inviter `redirect('/videos')` to `/dashboard` to remove the double hop. Middleware is the primary gate; these are defence in depth.
- [ ] **Step 5:** Run the middleware tests, then `pnpm test`. Expect all to pass.
- [ ] **Step 6: Live check.** As `talent@hudo-dev.test`, use `curl` with the saved session cookie, or Playwright with redirects off. `/videos`, `/settings/team`, `/settings/billing` and `/talent` must each return 307 to `/dashboard`. As `agent@`, `/videos` must return 200. Sign in once and reuse the state (rate limit: 5 tries per 15 min).
- [ ] **Step 7:** Security review (`hudo-security-reviewer`), then commit and open the PR.

### Task 2: Consent-gated Sentry browser transport (PR `chore/sentry-consent-transport`)

**Files:**
- Create: `lib/sentry-consent-transport.ts`
- Create: `lib/sentry-consent-transport.test.ts`
- Modify: `instrumentation-client.ts` (pass `transport` to `Sentry.init`)

**Interfaces:**
- Produces: `export function makeConsentGatedTransport(hasConsent: () => boolean, base: typeof makeFetchTransport = makeFetchTransport): typeof makeFetchTransport`. The returned transport's `send(envelope)` forwards to `base` only when `hasConsent()` is true at call time. Otherwise it resolves `{}` without any network request. `flush` delegates.
- Import `makeFetchTransport` from `@sentry/nextjs` (10.39.0; it re-exports it). Do NOT import the `BrowserTransportOptions` or `Transport` types: neither `@sentry/nextjs` nor `@sentry/browser` exports them, and `@sentry/core` is not a direct dependency. Derive types with `Parameters<typeof makeFetchTransport>[0]` and `ReturnType<typeof makeFetchTransport>`.
- Why the leak happens (verified in `@sentry/core` `client.js`): `sendSession` and `_flushOutcomes` call `sendEnvelope` directly, never reaching `beforeSend`. Every event that `beforeSend` drops also queues a `client_report`, so the current consent gate itself generates envelopes. A transport gate covers all of these, and also covers consent granted mid-session. Server and edge Sentry need no change; they don't carry browser-consent traffic.

- [ ] **Step 1: Confirm the cause first.** With Playwright on localhost, decline cookies, load `/dashboard`, and record any request to `*.ingest*.sentry.io`. Decode the envelope's item header type (`session`, `client_report` or other). Note the result in the PR. If no request appears, stop and report back instead of building the fix.
- [ ] **Step 2: Failing tests** in `lib/sentry-consent-transport.test.ts`, using a fake base transport that records calls:
  - no consent: `send` is called and the base is not;
  - consent: the base is called once with the same envelope;
  - consent flips false to true between two sends: the first is dropped and the second forwarded (Review Focus 4);
  - `flush` delegates.
- [ ] **Step 3:** Run `pnpm exec tsx --test lib/sentry-consent-transport.test.ts`. Expect FAIL.
- [ ] **Step 4:** Implement it. Wire `transport: makeConsentGatedTransport(hasConsent)` into `Sentry.init` in `instrumentation-client.ts`. Keep the existing `beforeSend` and `beforeSendTransaction` (defence in depth and scrubbing). The comment in `instrumentation-client.ts` says it cannot import `lib/posthog.ts`. The new lib file must import nothing from posthog or other browser-only modules.
- [ ] **Step 5:** `pnpm test` passes. Live: repeat Step 1. With cookies declined, no Sentry request goes out. After accepting, an envelope is sent.
- [ ] **Step 6:** Security review, then commit and open the PR.

### Task 3: Accessible names for timeline markers (PR `chore/timeline-marker-a11y`)

**Files:**
- Modify: `components/player/TimelineBadge.tsx`
- Test: `components/player/TimelineBadge.test.tsx` (create if missing; render-test style as in other `*.test.tsx`)

**Interfaces:**
- Consumes: `formatTimecode(seconds: number): string` from `lib/format-time.ts`.

- [ ] **Step 1: Failing render tests.**
  - A point comment at 75s with content "Great energy here" renders a button whose `aria-label` is `Comment at ${formatTimecode(75)}: Great energy here`.
  - A range comment from 10 to 20 renders `Comment from ${formatTimecode(10)} to ${formatTimecode(20)}: …`.
  - Content longer than 50 characters is cut at 50, the same as the existing `title`.
  - A resolved comment's label ends with ` (resolved)`.
- [ ] **Step 2:** Run the test. Expect FAIL.
- [ ] **Step 3:** Add `aria-label` to both buttons. Keep `title`.
- [ ] **Step 4:** Run the tests and `pnpm test`. Expect PASS. Commit and open the PR (not a security surface; code review only).

### Task 4: Cancel an upload in progress (PR `chore/upload-cancel-thumbnail`, cut after #276 AND #277 merge)

**Files:**
- Modify: `lib/upload-client.ts` (`networkFetch` ~l.47, `withRetry` and its `sleep`, `putFileWithXhr` ~l.197, the main upload function ~l.260, the multipart loop ~l.300)
- Modify: the upload page and `components/upload/UploadProgress.tsx` as they stand after #276 merges
- Modify: `lib/dashboard.ts` and `app/(dashboard)/videos/page.tsx`: hide empty drafts (status `draft` with no versions), the same rule as `lib/talent-dashboard.ts:~110`. #277 rewrites `lib/dashboard.ts`, hence the wait.
- Test: `lib/upload-client.test.ts`, `components/upload/UploadProgress.render.test.ts`, `lib/dashboard.test.ts`

**Interfaces:**
- Produces: an optional `signal?: AbortSignal` on the main upload function's options and on `putFileWithXhr`. When the signal aborts, the call rejects with `export class UploadCancelledError extends Error` (in `lib/upload-client.ts`).
- `UploadProgress` gets `onCancel?: () => void`. A "Cancel upload" button renders only while bytes are uploading and `onCancel` is set. It is hidden from the moment the `/complete` call starts.

- [ ] **Step 1: Failing tests in `lib/upload-client.test.ts`:**
  - single PUT: aborting the signal calls `xhr.abort()` and rejects with `UploadCancelledError` (fake XHR). This needs `xhr.onabort`: `abort()` does not fire `onerror`, so without it the promise hangs.
  - multipart, aborting while a part PUT is in flight: that request is aborted, no further part or `multipart-url` requests are made, the injected `abortMultipart` is called exactly once, and the call rejects with `UploadCancelledError` (Review Focus 5).
  - an aborted request is NOT retried, even though `networkFetch` normally wraps fetch errors as retryable `UploadHttpError`; a pending `withRetry` backoff sleep ends immediately on abort.
  - a signal that is already aborted rejects before the presign request.
  - `/complete` is never passed the signal: aborting after complete has started does not abort it, and the call resolves normally.
- [ ] **Step 2: Failing render tests in `UploadProgress.render.test.ts`:**
  - "Cancel upload" shows while uploading and calls `onCancel` on click;
  - it is absent once complete has started, once complete, and on the failed state.
- [ ] **Step 3: Failing test in `lib/dashboard.test.ts`:** an empty draft (status `draft`, no versions) is excluded from the agent dashboard data. A draft with a version is kept.
- [ ] **Step 4:** Run all three. Expect FAIL.
- [ ] **Step 5: Implement the client.**
  - Pass the signal to presign, `multipart-url` and part-PUT requests, and to the `withRetry` sleep.
  - Map an abort to `UploadCancelledError` before any retry wrapping.
  - Do not pass it to `/complete`.
  - `abortMultipartUpload` keeps its own `AbortSignal.timeout(5000)`, not the cancelled signal.
- [ ] **Step 6: Implement the page.**
  - Hold an `AbortController` plus a per-run token for the active upload.
  - Cancel calls `abort()`, removes the before-unload guard, and returns to the file picker.
  - A stale run's `catch`/`finally` must not touch state once its token is superseded, so a quick second upload isn't flipped to `uploading=false` and no "Upload failed" shows.
  - `UploadCancelledError` is not an error state.
  - Abort on unmount as well, because SPA navigation doesn't fire `beforeunload`.
  - The draft row from presign stays (see Global Constraints): it is hidden in every list.
- [ ] **Step 7: Implement the agent-side draft filter** in `lib/dashboard.ts` and `videos/page.tsx`. `pnpm test` passes.
- [ ] **Step 8: Live check** as talent on localhost.
  - Throttle the R2 PUT (Playwright route delay), click Cancel, and expect: the picker is back, no error is shown, and the dashboard shows no new video.
  - Repeat with a file over 50MB (multipart) and confirm the abort route returned 200.

### Task 5: Thumbnails that actually render, plus a neutral placeholder (same PR as Task 4; needs D1)

**Files:**
- Modify: `app/api/videos/[videoId]/thumbnail/route.ts` GET: respond `302` to the signed URL instead of JSON `{url}`. Respond `404` when there is no thumbnail. Keep the auth and membership checks.
  - The 302 must carry `Cache-Control: private, max-age=600`. Signed URLs live 900s (`SIGNED_URL_EXPIRY_SECONDS`), so a cached redirect never points at an expired URL. Without it, every `<img>` render is one API hit.
  - Raise `THUMBNAIL_GET_RATE_LIMIT` from 60 to 300 per minute. A talent dashboard can list 100 rows, and `router.refresh()` re-renders it, so 60 would 429 the tail of a big list.
  - Same exposure as `playback-url` (a short-lived signed URL, never the bare R2 URL). Ask the security reviewer to confirm this against the "Direct R2 URL never returned" rule.
- Modify: `next.config.js`: add `https://*.r2.cloudflarestorage.com` to `img-src` (the same host `media-src` allows, l.20).
- Modify: `next.config.test.ts`: assert the R2 host is in `img-src`.
- Create: `lib/upload-thumbnail.ts` and `lib/upload-thumbnail.test.ts`.
- Modify: the upload page (`runUpload`, right after the upload resolves).
- Modify: `components/dashboard/talent/TrackerRow.tsx`, `components/dashboard/NeedsYouStrip.tsx`, `components/dashboard/VideoTable.tsx`: neutral placeholder when `thumbnail_r2_key` is null. Only the existing `<img>` changes; the GET route fix makes it work.
- Test: the thumbnail route test (GET), `TrackerRow` render test.

**Interfaces:**
- Consumes: `captureVideoThumbnail(videoSrc: string, options?: CaptureOptions): Promise<Blob>` and `uploadThumbnail(videoId: string, blob: Blob): Promise<{ success: boolean }>` from `lib/thumbnail.ts`.
- Produces: `export async function captureAndUploadThumbnail(file: File, videoId: string, deps?: { capture?: typeof captureVideoThumbnail; upload?: typeof uploadThumbnail }): Promise<boolean>` in `lib/upload-thumbnail.ts`. It creates an object URL from `file`, captures, uploads, and always revokes the URL. It returns `false` on any failure, including the capture timeout, and never throws.

The POST route is already fine: talent owner allowed, 20 per hour per user, jpeg/png only, 2 MB cap. A local `blob:` URL is same-origin, so the canvas is not tainted, and CSP `media-src` already allows `blob:`. Codecs the browser can't decode (for example HEVC `.mov` in Chrome) make capture reject, so those videos keep the placeholder. That is accepted; say so in the PR.

- [ ] **Step 1: Failing tests:**
  - GET returns `302` with `Location` = the signed URL and `Cache-Control: private, max-age=600` when the video has a key, `404` with none, and keeps the existing auth/403 behaviour;
  - `next.config.test.ts` finds the R2 host in `img-src`;
  - `captureAndUploadThumbnail` calls capture with a `blob:` URL and upload with the video id, and returns `true`;
  - when capture throws or times out, it returns `false`, upload is not called, and the URL is revoked;
  - when upload throws, it returns `false` and the URL is revoked;
  - `TrackerRow` with `thumbnail_r2_key: null` renders the placeholder (an `aria-hidden` film icon from the existing icon set), and with a key renders the `<img>`.
- [ ] **Step 2:** Run the tests. Expect FAIL.
- [ ] **Step 3: Implement.** Call `captureAndUploadThumbnail` without awaiting it, inside `runUpload` right after the upload resolves (before the metadata form or Sent screen), for first uploads and new versions. It must never delay the UI. A new version overwrites the same key. Give every thumbnail `<img>` (`TrackerRow`, `VideoTable`, `NeedsYouStrip`) a cache-busting `?v=<latest_version>` query. All three rows already carry `latest_version`.
- [ ] **Step 4:** `pnpm test` passes. Live: upload as talent. The talent dashboard row shows a real frame after reload, the agent dashboard shows it too, and the console has no CSP violations.
- [ ] **Step 5:** Security review of Tasks 4 and 5 together (upload code, an API route, and a CSP change). Then commit, open the PR, and update the F9 inventory row.

### Task 6: Comments and replies always show up (core feature) (PR `chore/comment-loop-guard`)

**Root cause (found 2026-12-05):**
- Ian tested on localhost:3000. His symptoms: nothing on his own screen, nothing on the other side, and the Reply box not working. The dev log shows zero comment requests from him.
- The page never hydrated. On 2026-11-29 a `git push` without `--no-verify` ran the pre-push hook's `pnpm build` (`.husky/pre-push:88`) in the main checkout, overwriting `.next` under the running dev server.
- Every `/_next/static/*` request then 404'd. The QA walk saw this and restarted the server. HTML rendered, but no client JS ran, so Post and Reply did nothing.
- After the restart, a two-browser test (talent and agent, comments and replies in both directions) passes. Both sides see each item in about 3s, and all persist after reload.
- App code was not the cause, but the app is still exposed: missed realtime events are fixed by PR #279 (unmerged), and nothing checks this loop live.

**Files:**
- Modify: `next.config.js`: `distDir: process.env.NEXT_DIST_DIR || '.next'`.
- Modify: `.husky/pre-push`: run the build as `NEXT_DIST_DIR=.next-prepush pnpm build`, so it can never overwrite a running dev server's `.next`.
- Modify: `.gitignore`: add `.next-prepush/`. Also check `tsconfig.json` `include`/`exclude` and ESLint ignores, so the new folder isn't type-checked or linted.
- Modify: `next.config.test.ts`: the default `distDir` stays `.next` when the env var is unset (Vercel relies on it).
- Create: `tests/e2e/smoke/comments-live.spec.ts`, a two-user live loop. Contexts are talent and agent from the existing smoke fixtures (`tests/e2e/fixtures/smoke.ts`), each signing in once. It covers:
  - talent posts a comment: talent sees it at once, agent sees it within 10s without reloading;
  - agent posts a comment: talent sees it within 10s;
  - agent replies to talent's comment: talent sees the reply within 10s;
  - talent replies to agent's comment: agent sees it within 10s;
  - both reload and all four are still there;
  - clean-up through the UI delete control.
  Reuse the locators from `/tmp/cmt-repro/repro.mjs`. A comment item is `div.group`, the composer is the textbox named "Comment", reply buttons are named `Reply to <name>`, and the submit buttons are "Post" and "Reply".
- Modify: `.claude/skills/live-smoke-test/SKILL.md`: add the two-user comment loop to its checklist.

- [ ] **Step 1:** `next.config.test.ts`: `distDir` is `.next` by default and `.next-prepush` when `NEXT_DIST_DIR` is set. Watch it fail, then implement.
- [ ] **Step 2:** Prove the hook fix. Start a dev server from the worktree, run `NEXT_DIST_DIR=.next-prepush pnpm build`, and confirm the dev server still serves `/_next/static/*` with 200 and that the page hydrates (a Playwright click on a button works).
- [ ] **Step 3:** Write `comments-live.spec.ts`. Run it against a local dev server started from the worktree (`PLAYWRIGHT_TEST_URL=http://localhost:<port>`) with the dev seed users. It must pass. Mind the sign-in rate limit: one sign-in per user per run.
- [ ] **Step 4:** Run the full checks, then commit. Security review is required: it touches a `.husky` hook and `next.config.js`.
- [ ] **Step 5 (orchestrator):** merge PR #279. Re-run the spec against a Preview URL.

### Task 7: The cookie banner must never cover the page's controls (PR `chore/consent-banner-no-overlap`)

**Found 2026-12-05:** `components/cookie-consent-banner.tsx` is `fixed bottom-0 left-0 right-0 z-50`. It renders from `app/layout.tsx` and `app/guest/[token]/layout.tsx` and sits over the sticky comment composer. With consent unanswered (any fresh profile), `elementFromPoint` at the centre of **Post** hits the banner at 1440×780 and 1512×860, and hits the banner's **Accept** button at 1280×720 and 390×844. At 390×844 the **Reply** submit is covered by Accept too. So clicking Post either does nothing or accepts cookies without the user meaning to (a consent problem). This is a second likely cause of finding 12.

**Acceptance:**
- With the banner visible, at 1440×780, 1512×860, 1280×720 and 390×844, `elementFromPoint` at the centre of each control hits that control itself, never the banner. Controls checked: the video page's Post, the Reply submit, the play button, and the authed upload page's main button. Also the guest page's player controls.
- The banner stays visible and fully keyboard-reachable until answered. Accept and Decline behave exactly as today. PostHog and Sentry consent gating are unchanged.
- No layout jump once answered: the reserved space goes away with the banner.

**Approach (builder decides the mechanics, within this):** the page must reserve the banner's space instead of sitting under it. For example, the banner measures its height (ResizeObserver) into a CSS variable `--consent-banner-h` on `<html>`, and full-height layouts (`h-screen`, `100dvh`, sticky bottoms) subtract it. Find every full-height container under `app/` and `components/`. Keep the change minimal.

**Tests:**
- A render or unit test that the variable is set while the banner is visible and cleared when answered.
- A live Playwright check, the `/tmp/cmt-repro/banner.mjs` approach, at all four viewports, before and after. Don't sign in: reuse a saved storageState, or check public pages plus `/guest/[token]` with a seeded token. Security review required (consent surface).

---

## Execution order

1. Ian answers D1–D3.
2. Tasks 1 and 2 in parallel, each in its own worktree (max two agents; symlink `node_modules` as step 0, per the Failure Log).
3. Task 3.
4. Tasks 4 and 5, once #276 and #277 have merged.
5. After all PRs: a re-walk of the talent flow (Playwright, signing in once) to confirm findings 1, 2, 3, 6, 7a and 8 are gone, plus a re-test of finding 10 once #279 has merged.
