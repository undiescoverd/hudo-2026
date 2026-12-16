# Hudo — Session Notes

Running log of build events, errors, gotchas, and fixes. Append-only; newest entries at the top. Distil recurring gotchas into `CLAUDE.md → Failure Log` once they're stable.

## Format

See CLAUDE.md → "SESSIONNOTES.md log".

---

## 2026-07-05 — Comment realtime INSERT-echo self-clobber (follow-up to the display fixes)

- **Task:** Follow-up on the commenting bug-check (commit `6f8eaa6`). The prior fix merged author fields on `handleUpdate` but not `handleInsert`, and the earlier note wrongly concluded the INSERT case was "by design, out of scope."
- **Models:** planner=opus, fix=opus.
- **Outcome:** done. `handleInsert` now merges on id collision (same `?? existing` pattern as `handleUpdate`) instead of replace-or-keep. Test added; suite green.
- **Gotcha (if any):** The Realtime INSERT **echo of your OWN just-posted comment** (raw row → `authorName` null) races the POST response (named). Both share the `id`, so the dedup-by-id guard keeps one — and when the raw echo won, the canonical named copy was dropped and the author saw "Unknown" on their _own_ comment until refresh. This is distinct from another user's INSERT (which legitimately has no prior row to preserve). Rule: the INSERT and UPDATE realtime handlers for an embed-bearing list MUST be **symmetric** — merge preferring the copy that has the embed fields; fixing only UPDATE leaves the self-echo race live. Now distilled in CLAUDE.md → Failure Log and the wiki page `concepts/realtime-payload-missing-embed-fields`.

## 2026-07-05 — Commenting bug-check + display fixes (all user types)

- **Task:** App-wide comment bug-check. Fixed: authed comments showed no author name (only 2-char UUID initials) and no created-at time; four duplicate hour-blind `formatTime` copies (`1:23:45` rendered `83:45`); no per-version count header on the authed panel; guest timecodes non-clickable.
- **Models:** planner=opus, executor=sonnet, review=hudo-security-reviewer + pr-review-toolkit:code-reviewer, fixes=opus.
- **Outcome:** done (pending live smoke). Added `lib/format-time.ts` (single source of truth: `formatTimecode` hour-aware + `formatRelativeTime`); joined `users!comments_user_id_fkey(full_name, avatar_url)` into the comments GET+POST selects; added `authorName`/`authorAvatarUrl` to the `Comment` type + `rowToComment` (array-or-object embed safe); deduped the realtime mapper onto the shared `rowToComment`; rendered name + relative time in `CommentItem`; labeled per-version count header in `CommentPanel`; wired guest click-to-seek via a new `GuestReview` client wrapper sharing a `videoRef`. Threaded `currentUserName` (from `user.user_metadata.full_name`) so the author's own optimistic comment shows their name pre-POST. type-check/lint/build clean; full suite 1137/1137; security review clean.
- **Gotcha (if any):** Code review caught a live-only regression the mocked suite missed — a realtime UPDATE (resolve/soft-delete) broadcasts a bare `comments` row with NO `users` embed, so `rowToComment(payload.new)` yields `authorName: null`; `handleUpdate`'s full-object replace then flipped an already-named comment to "Unknown" for every other subscriber until refresh. Fix: `handleUpdate` now merges `authorName: updated.authorName ?? c.authorName` (same for avatar). Realtime INSERT of another user's comment still shows "Unknown until refresh" by design (no prior row to preserve from; enrichment map is out of scope).

## 2026-07-02 — Live smoke test PASSED on preview (post-#131 code)

- **Task:** live-smoke-test walkthrough (per `.claude/skills/live-smoke-test/SKILL.md`) on the `chore/audit-run-wrapup` preview, covering all 16 merged audit PRs.
- **Models:** planner=fable (drove Playwright MCP directly).
- **Outcome:** done — all steps pass. Sign-in (owner@hudo.test) → `/videos`; `/dashboard` renders both seed videos with statuses/comment counts; crown-jewel `55c07ab0…` plays (`readyState 4`, `error null`, signed `hudo-staging` R2 URL, `currentTime` 0→2.16s); comment thread + input mounted AND the new #129 CommentTimeline marker renders on the seek bar; guest link minted → guest page plays (`readyState 4`, 0→2.19s) + comments render + view-count RPC incremented ("Views: 1") → link revoked → token returns 404. Console clean of `media-src` violations on both authed + guest pages (only the benign vercel.live preview-feedback CSP block + favicon 404).
- **Gotcha (if any):** **A paused (INACTIVE) Supabase project surfaces as "Invalid email or password" (401) on sign-in** — hudo-staging had auto-paused from inactivity, and the first smoke-test attempt looked like a credentials bug. Check `get_project` status (or the dashboard) before debugging auth against staging after idle periods; MCP `execute_sql` also just times out ("Connection terminated") on a paused project.

## 2026-07-02 — Codebase improvement plan: 16 PRs (#115–#131) across security/CI/UX/refactor waves

- **Task:** Full execution of the approved codebase-improvement plan (audit → 4 waves). Wave 1 security: S3-SEC-005 privilege escalation (#119), S3-SEC-001 fail-closed rate limiting (#123), S3-SEC-003 webhook retry contract (#120), S3-SEC-006 Sentry wiring + PII scrub (#122). Wave 2 CI: unit tests into CI (#117+#121), pre-push build hook (#118), RLS 12/12 (#124). Wave 3 UX: comment-panel error state (#126), dashboard boundaries (#127), a11y (#125). Wave 4: supabase-admin extraction (#130), dead-code sweep (#128), CommentTimeline wiring (#129), route-helper consolidation (#131).
- **Models:** planner=fable, executors=sonnet (features/security) + haiku (mechanical); gates=hudo-security-reviewer ×5 + rls-tenancy-auditor ×1.
- **Outcome:** done — all PRs merged green; S3-SEC-001/003/005/006 Done in Linear (RES-70/72/197/198).
- **Notes:** The Sentry gate rejected #122 TWICE and was right both times: (1) bare `captureException` still ships full request context (guest token in url, sb-access-token cookie, POST body) via requestDataIntegration defaults — empirically reproduced; (2) after the `beforeSend` scrub fix, transaction events (tracesSampleRate 0.1) bypass `beforeSend` entirely — the leak was PRE-EXISTING for ~10% of requests to token routes. Fix: `scrubSentryEvent` wired to BOTH `beforeSend` and `beforeSendTransaction` on both runtimes, token+code URL redaction. Also: #117 was accidentally merged before its Node-22 fix (a `;` instead of `&&` between watch and merge in an automation chain — repo doesn't enforce required checks on admin merges); hotfixed in #121 within minutes.
- **Gotcha (if any):** Three distilled to the Failure Log: node:test glob needs Node 21+ (CI was 20); `.gitignore` `node_modules/` doesn't match worktree SYMLINKS (one got committed, broke CI install); Sentry `beforeSend` doesn't cover transactions. Optional follow-up from the RLS gate: add a cross-tenant UPDATE negative case to `tests/rls/comment_reads.test.sql` for symmetry.

## 2026-07-02 — RLS pgTAP coverage for comment_reads + users (12/12 tables)

- **Task:** `tests/rls/` covered 10 of 12 tables; added `comment_reads.test.sql` (11 tests) and `users.test.sql` (11 tests) to close the gap, in worktree branch `chore/rls-tests-comment-reads-users`.
- **Models:** planner=opus, executor=sonnet.
- **Outcome:** done (PR opened) — `supabase test db tests/rls` 105/105 across all 14 files, run against the CI-pinned CLI/service config.
- **Notes:** `comment_reads` (0014) tests `comment_reads_select_own`/`_insert_own`/`_update_own` (all scoped via `EXISTS (... memberships ...)`, not a direct agency_id column) + no-DELETE-policy + anon-deny, including a same-tenant own-row-isolation case (Alice can't see Toby's marker) and a superuser-seeded cross-tenant row to prove the membership EXISTS check — not just ownership — blocks Bob. `users` (0002) tests `users_select_self`, `users_select_agency` (incl. a user with memberships in TWO agencies seeing users from both), `users_update_self`, no-INSERT-policy (throws 42501, since INSERT WITH CHECK failure always errors, unlike UPDATE/DELETE which silently filter to 0 rows), no-DELETE-policy, anon-deny, and an isolation case (a user with zero memberships can still read their own row, proving `users_select_self` doesn't depend on `users_select_agency`).
- **Gotcha (if any):** **`npx supabase` (latest, currently v2.109.0) fails ALL RLS test files** — including every pre-existing one — with `permission denied for table memberships`, even after a full `supabase stop --no-backup && supabase start`. The repo's CI pins `supabase/setup-cli@v1` at `version: 2.75.0` and starts with `-x realtime,storage-api,imgproxy,kong,mailpit,postgrest,postgres-meta,studio,edge-runtime,logflare,vector,supavisor` (`.github/workflows/ci.yml`). Reproducing that exact CLI version + flag set (`npx -y supabase@2.75.0 start -x ...`) fixed it and gave a clean 105/105 pass — something changed between 2.75.0 and 2.109.0 in how default grants/roles get bootstrapped for `supabase test db`. Rule: don't validate `tests/rls/` with a bare `npx supabase` — pin the CLI to match `.github/workflows/ci.yml` exactly, or a false "docker/CLI is broken" conclusion follows. Also: `supabase stop --no-backup` wipes the local `hudo-dev` Docker volume — avoid it if there's local dev data worth keeping.

## 2026-06-21 — Fixed 2 stale source-pattern unit tests (PR #115)

- **Task:** Fix the two known-stale source-scanning unit tests that blocked wiring `pnpm test` into CI. Tester run for GLM-5.2 driving a self-terminating agent loop (Reason→Act→Observe→Check, solo loop, 6-pass hard cap).
- **Models:** planner=opus, executor=glm-5.2 (solo loop, no second-brain/docs layer).
- **Outcome:** done (pending merge) — `pnpm test` 824/824 (0 failing); full gate green; PR #115 open, not merged.
- **Notes:** Test-file-only edits, source untouched (verified via `git diff main --stat` = 2 `.test.*` files only). Test 1 (`GuestComments.test.tsx:42`): strip `/* */` + `//` comments before `doesNotMatch(/resolve|reply|delete/i)` — the regex was matching the component's own doc comment. Test 2 (`route.test.ts:25`): `.*` → `[\s\S]*` so `/authorization…Bearer…cronSecret/` crosses the newline between route.ts:17 and :18; added `assert.match(source, /timingSafeEqual/)` hardening. Loop used **2 passes** (one per file), well under the 6 cap; no tripwires hit. The GLM loop behaved exactly as hoped: short plan first, minimal edits, read real test output, stopped at open PR.
- **Gotcha (if any):** Two cosmetic shell artifacts from `git commit -m "…"` and `gh pr create --body '…'` — backtick-quoted `Bearer ${cronSecret}` in the commit body got stripped by shell command substitution, and the PR body's `$(git diff --stat main)` left a stray leading `'` from quote-escaping. Neither affects the diff/tests; use a HEREDOC or `git commit -F` for messages containing backticks/`$`. Also: CLAUDE.md's stale-tests note (line 33) and the "42 unit tests" count (line 121) were updated in the same commit — the on-disk file had drifted from the system-prompt snapshot.

## 2026-06-21 — PR #114 CodeRabbit Major findings addressed

- **Task:** Triage + fix CodeRabbit's review on PR #114 (pricing rebuild / single source of truth).
- **Models:** planner=opus, executor=opus (small lib edits).
- **Outcome:** done (pushed `a6567a9`) — full local gate green (format/type-check/build); billing suite 125/125. CI + CodeRabbit re-running.
- **Notes:** 10 inline comments triaged. 1 stale (drift test already wired to `PLAN_IDS` in `1361a9f`). Fixed 4: (1) `lib/plan-gates.ts` `checkPlanLimit` now throws `PlanLimitUnavailableError` (→503) when the `agencies` plan query errors, instead of silently defaulting to freemium and denying a paying customer's seats — same fail-closed contract as the existing `countSeats` path, +2 regression tests; (2) `lib/plans.ts` `LOOKUP_KEY_TO_PLAN` throws on a duplicate lookup_key at module load; (3) `lib/stripe.ts` `resolvePriceId` now lists `limit:2` and throws if >1 active price shares a lookup_key (was silently picking the first); (4) `scripts/setup-stripe.ts` no longer logs `key.slice(0,12)` of the secret. Skipped as non-issues: `scripts/tsconfig.json` `strict:true` (already inherited via `extends ../tsconfig.json`) + the 4 Minor style/doc nits.
- **Gotcha (if any):** CodeRabbit's `CHANGES_REQUESTED` on #114 was bot-only — all human-relevant CI was already green; the block was these review threads, not a failing gate. When triaging, verify each finding against current source first: 1 of 10 here was already fixed by an earlier commit and CodeRabbit hadn't re-resolved it.

## 2026-06-18 — S3 Billing Journey: merged + live-verified

- **Task:** Merge BILLING-004/006 (#108), 005 (#111, superseded #109), 003 (#110); apply migration 0019; live-verify.
- **Models:** planner=opus, executors=sonnet, reviewers=hudo-security-reviewer + CodeRabbit.
- **Outcome:** done — all merged to main; migration 0019 applied to dev+staging; Sprint 3 → 8/13. CodeRabbit findings on #108/#109 all fixed (membership-error→500 vs 403, rate-limit-after-authz, billing_address schema validation, multi-agency portal scoping, getSiteOrigin return_url, env guards).
- **Notes:** Live walk via local `pnpm dev` (Stripe TEST mode): billing page (owner-only, usage bars Agents 1/5, Storage 0/5GB) → Upgrade Starter → legal form → DPA modal → real `cs_test_…` Stripe Checkout ("Starter £49/mo"). DB confirmed `legal_name`/`billing_address`/`dpa_accepted_at` (01:42:49) / `dpa_accepted_ip` (`::1`) all persisted. Stopped before completing payment (Stripe's checkout now has an "I am an AI agent" disclosure; and the webhook plan-flip can't fire locally anyway).
- **Gotcha (if any):** (1) **`.env.local` `\n` bad-paste artifacts** broke local checkout — `NEXT_PUBLIC_APP_URL` with a trailing `\n` → `StripeInvalidRequestError: Not a valid URL` (success_url = `localhost:3000\n/...`). NOT a code bug. Override at launch: `NEXT_PUBLIC_APP_URL=http://localhost:3000 NEXT_PUBLIC_BILLING_ENABLED=true pnpm dev`. Same `\n` class as the `.env.staging` Failure-Log entry. (2) **`owner@hudo.test` is a soft-deleted auth user** in hudo-dev — raw `auth.users` SQL/MCP see it but `admin.listUsers()`/login don't (→ "user not found" on reset, login fails). Use `upload-test-1781512596638@hudo-dev.local` / `TestPassword123!` instead. (3) **MCP `apply_migration` and auth-password resets are blocked by the auto-mode classifier** without explicit per-action user consent. (4) **Webhook plan-flip remains live-unverified** — Stripe CLI session expired (needs `stripe login` + `stripe listen`); the handler is unit-tested but the Stripe→webhook round-trip wasn't driven. Vercel **preview** env has NO Stripe vars + billing flag unset, so a preview walk needs provisioning first.

## 2026-06-18 — S3 Billing Journey Step 3 (BILLING-003)

- **Task:** S3-BILLING-003 (plan feature gates + grace period) on `feat/s3-billing-003-plan-gates` (off main).
- **Models:** planner=opus, executor=sonnet (build), reviewer=hudo-security-reviewer.
- **Outcome:** done (pending PR + migration apply) — gate green; tests 94/94 (plan-gates 68, billing 26).
- **Notes:** Migration `0019_agencies_grace_period.sql` adds `grace_period_ends_at`. `lib/plan-gates.ts`: added `storage` to PLAN_LIMITS + `getPlanStorageLimitBytes()` + pure `isGracePeriodExpired()`. `lib/billing.ts`: payment_failed sets `grace_period_ends_at = invoice.created + 7d`; checkout/subscription.updated set `storage_limit_bytes` from plan and clear grace on recovery; **subscription.deleted now resets storage_limit_bytes to freemium** (security-review Medium fix). presign + invitations/send routes get a grace-expired 402 block (fail-closed 503 on DB error — Low fix). Pre-existing storage cap kept. **Finding: the presign storage cap already existed (via storage_limit_bytes); the genuinely-missing work was the grace period + making storage_limit_bytes plan-derived (it was a static 5GB default, so paid plans never got more storage).**
- **Gotcha (if any):** **MCP `apply_migration` to hudo-dev/staging is blocked by the auto-mode classifier without explicit per-change user consent** — shared-infra writes need the user to approve (or run `/apply-migration`). Migration 0019 is written + committed but NOT yet applied; the column must exist on both DBs before `NEXT_PUBLIC_BILLING_ENABLED=true` or the gate queries 500.

## 2026-06-18 — Unblock S3: land #102 + #104 + #106, clean main

- **Task:** Plan "Unblock Sprint 3" (PRs #102 foundation, #104 webhook, #106 founding-member)
- **Models:** planner=opus, executor=opus (git orchestration kept in main thread), security=hudo-security-reviewer
- **Outcome:** done — main healthy; S3 now 4/13 (S3-BILLING-002 done, Linear synced)
- **Notes:**
  - **#102 (foundation):** Addressed all 9 CodeRabbit findings (settings.json matcher `Write`→`Edit|Write` + portable `$CLAUDE_PROJECT_DIR` in PostToolUse/Stop hooks; pr-fix-loop.md real-error surfacing + `--json/--jq` status extraction; lib/stripe.ts `STRIPE_SECRET_KEY` guard + `Record<StripePlan,string>` test prices; setup-stripe-test.mjs `resource_missing`-only catch; docs import fix). Ran full local gate (format/type-check/lint/build) green.
  - **#102 conflict (not in plan):** branch was CONFLICTING with main — main had already merged the _same_ automations via **#101**, so .claude/settings.json + pr-fix-loop.md + CLAUDE.md + SESSIONNOTES.md were add/add conflicts. Resolved by `git merge origin/main` into the branch (repo squash-merges, so the merge commit collapses): automation files → "ours" (verified delta vs main = exactly my 3 settings fixes), CLAUDE.md/SESSIONNOTES.md → union of both sides. Re-ran `pnpm build` on the merged tree (first time #103/#105 + stripe foundation combined) — green. Merged → main now has stripe@^22.2.1, tasks/sprint-3.md, lib/stripe.ts, lib/feature-flags.ts.
  - **#106 (founding-member chore):** committed the two untracked files (0020 migration + create-beta-agency.mjs) on a separate branch. Migration 0020 was **already applied + tracked** on dev+staging (`agencies_founding_member`, 20260616114625/…628) — verified, NOT re-applied (would dup the tracking row). Merged.
  - **#104 (webhook):** rebased onto new main; lib/stripe.ts add/add collision resolved as the **union** (main's typed/guarded foundation + the webhook's `getPlanFromPriceId` reverse-lookup) — confirmed single `getStripe`/`getPlanFromPriceId` on main. Redundant stripe-dep commit **auto-dropped** by rebase ("patch contents already upstream"). Migration 0018 (`current_period_end`) already applied+tracked on both DBs. Security gate (hudo-security-reviewer): **SHIP** — raw-body sig validation, event-ID idempotency, key segregation, tenancy all PASS. Build+RLS green. Merged; `orchestrate done S3-BILLING-002`.
  - **Verified main healthy:** stripe dep + sprint-3 + lib/stripe.ts/lib/billing.ts/webhook route all on main; 0017/0018/0020 tracked on both dev+staging; `agencies.is_founding_member` + `current_period_end` present; no open PRs; status 4/13.
- **Gotcha:** A branch can CONFLICT because its work was already merged via a _sibling_ PR (#101) — check `gh pr view --json mergeable` early; resolve with a merge (not rebase) when the repo squash-merges and you've already pushed. Also: migrations applied via MCP `apply_migration` in a prior session are already tracked — probe `information_schema` + `schema_migrations` before re-applying, or you create a duplicate tracking row.
- **Deferred (non-blocking, from security review + CodeRabbit on #104):** add `import 'server-only'` to lib/billing.ts + lib/stripe.ts; UNIQUE constraint on `agencies.stripe_customer_id`; sanitize webhook handler error logging to `err.message`; `type`→`interface` on billing test capture types; the future checkout-session endpoint must set `metadata.agency_id` from the authenticated server session (separate security review when written, covers S3-SEC-003).

---

## 2026-06-17 — S3-BILLING-001: Configure Stripe

- **Task:** S3-BILLING-001
- **Models:** planner=sonnet, executor=sonnet
- **Outcome:** done
- **Notes:** Stripe MCP OAuth connected (live account, restricted permissions: Customers/Coupons/Invoices/Prices/Products/Promotion Codes/Subscriptions — Write only). Created 4 products + prices in both live and test mode. Created `FOUNDING_50` coupon (50% off, 12 months) in both modes. Added `lib/stripe.ts` (lazy singleton, both mode price IDs, `getStripePriceId()` auto-selects by key prefix), `lib/feature-flags.ts` (`isBillingEnabled()` gate), `scripts/setup-stripe-test.mjs` (idempotent test-mode bootstrap), `docs/stripe-setup.md`. Added `stripe` package (v22.2.1). Stripe Tax (UK VAT) and webhook endpoint still require manual Dashboard steps — documented in `docs/stripe-setup.md`. `NEXT_PUBLIC_BILLING_ENABLED=false` in .env.local — billing UI/API gated off until explicitly enabled.
- **Gotcha:** Stripe MCP OAuth session expires quickly — if `complete_authentication` fails with "no OAuth flow in progress", call `authenticate` again and complete immediately. Also: MCP OAuth operates in live mode only; use the `setup-stripe-test.mjs` script with `sk_test_` key to bootstrap test mode resources. Stripe API version for v22.x is `2026-05-27.dahlia` (not the older basil version).

---

## 2026-06-16 — Beta strategy + founding member pricing decided

- **Task:** N/A — product decision
- **Models:** N/A
- **Outcome:** done
- **Notes:** Closed beta via direct invite only (no shared codes). Beta agencies get plan=studio. When billing goes live: 30-day grace period, then drop to freemium unless subscribed. Founding member reward: 50% off for 12 months via Stripe coupon `FOUNDING_50`. Tracked via `agencies.is_founding_member` (migration 0020, applied to dev + staging). Script: `node --env-file=.env.staging scripts/create-beta-agency.mjs "Name" "email" "Full Name"`. Sprint-3 task file seeded.
- **Gotcha (if any):** legal_name, billing_address, vat_number, dpa_accepted_at, dpa_accepted_ip already exist on agencies from 0001 — BILLING-004 needs no new migration for those columns.

---

## 2026-06-16 — Fix the Ralph Loop so it can't run forever

- **Task:** Make the bounded `/pr-fix` path the only path the model can take, and unify the loop's exit promises so every terminal state stops cleanly. (`.claude/` + CLAUDE.md only — plugin cache untouched.)
- **Models:** planner=opus, executor=opus (verbatim-fidelity config/doc edits)
- **Outcome:** done.
  - `.claude/skills/pr-fix/SKILL.md`: `completion-promise: APPROVED` → `RALPH DONE`; `max-iterations: 10` + `disable-model-invocation: true` unchanged.
  - `.claude/pr-fix-loop.md`: all four terminal `<promise>` outputs (no-PR, approved, no-review-yet, 10-commit cap) now emit `RALPH DONE`, each with the distinguishing reason in prose above it; Step 8 still emits no promise (loop continues). Step 2 check name `PR Review` → `AI Code Review` in both the `grep` and the status `awk` line.
  - `CLAUDE.md`: line-63 trigger bullet rewritten to _read & follow_ the bounded SKILL.md and forbid unbounded `ralph-loop:ralph-loop`; added Failure Log entry `[Ralph] Unbounded loop from a model-disabled /pr-fix`.
- **Gotcha:** the ralph-loop stop-hook literal-matches exactly ONE completion-promise string (`[[ "$PROMISE_TEXT" = "$COMPLETION_PROMISE" ]]`) — emitting four distinct promise tokens meant only `APPROVED` ever stopped the loop; the other three terminal states only died via the max-10 backstop. Any multi-exit Ralph prompt must funnel every terminal state through the single configured token.

## 2026-06-16 23:30 — Build all 6 recommended Claude Code automations

- **Task:** Implement the `/claude-automation-recommender` output — turn recurring Failure-Log gotchas into enforced `.claude/` automations. No app code touched.
- **Models:** planner=opus, executor=opus (local-author config artifacts — precise verbatim fidelity to CLAUDE.md rules required)
- **Outcome:** done — added 2 subagents, 2 user-only skills, 1 shared MCP, 2 hooks, docs pass.
  - **Subagents** (`.claude/agents/`): `hudo-security-reviewer` (Critical Architecture Rules + Security surfaces), `rls-tenancy-auditor` (memberships tenancy / 0003 recursion / two-FK embed / soft-delete). Frontmatter: `name`/`description`/`tools: Read, Grep, Glob, Bash`/`model: sonnet`.
  - **Skills** (`.claude/skills/`, `disable-model-invocation: true`): `apply-migration` (MCP `apply_migration` → both dev+staging, never SQL editor; PGRST202 probe), `live-smoke-test` (Playwright on a Preview branch URL — dashboard render, playback `readyState 4`, comment thread, clean `media-src`).
  - **MCP** (`.mcp.json`): added `context7` alongside existing servers (user chose project-scoped/shared over local).
  - **Hooks** (`.claude/settings.json`): (1) PreToolUse `Write` on `supabase/migrations/*.sql` → advisory `systemMessage` (apply via MCP to both DBs); (2) PostToolUse extended — after type-check, runs the colocated `*.test.ts(x)` (edited test directly, else sibling) via `pnpm exec tsx --test`, non-blocking.
  - **Docs:** CLAUDE.md Code Quality section rewritten to describe both new hooks + the agents/skills/MCP; MEMORY.md gained a "Claude Code Automations" note.
- **Notes:** `.mcp.json` already existed (MCP_DOCKER, figma-desktop, figma-remote) — appended context7 rather than overwriting. settings.json built via a Python script (json.dump) to avoid hand-escaping the shell-in-JSON; both JSON files validated with `python3 -m json.tool`. Verified live: migration-warn fires on `.sql` and is silent on `.md`; PostToolUse on `lib/rate-limit.ts` ran type-check then its sibling test (11/11 pass) and is silent on `.md` (no false positive that could block edits).
- **Gotcha (if any):** When generating shell-command strings for settings.json via Python, `\\\"` in a Python double-quoted literal yields a literal `\"` (backslash+quote) — wrong inside a shell single-quoted `echo '{...}'` where the inner double-quotes must be bare. Use a single `\"` (= bare `"`). Always decode-and-eyeball the generated `command` strings, not just `json.tool`-validate.

---

## 2026-06-16 — Wire up `pnpm test` (tsx) + fix MEMORY.md dead pointer

- **Task:** `chore/wire-unit-tests` — two audit follow-ups: (1) fix MEMORY.md's dead `docs/gotchas-and-lessons.md` pointer → point at the 3 real homes (CLAUDE.md Failure Log + SESSIONNOTES.md + `docs/Hudo App 2026/` vault); (2) add a runnable `pnpm test`.
- **Models:** planner=opus, executor=opus (small mechanical change)
- **Outcome:** done — `pnpm test` = `tsx --test '**/*.test.ts' '**/*.test.tsx'`; `tsx@^4.19.2` added as a devDependency (was only a transitive peer). 42 test files / 649 cases, 647 pass.
- **Notes:** User decided (mid-task) **not** to wire a CI step and **not** to fix the 2 failing tests now — so `.github/workflows/ci.yml` is untouched and CLAUDE.md's "Unit tests gap" note was reworded (not deleted) to stay honest: script exists, CI still doesn't run it, 2 known-stale tests fail.
- **Gotcha (if any):** Both failures are **stale source-pattern assertions**, not code bugs — `components/guest/GuestComments.test.tsx:43` (`doesNotMatch(/resolve|reply|delete/i)` matches the file's own doc comment) and `app/api/cron/notifications/route.test.ts:26` (single-line `.` regex can't span the multi-line `timingSafeEqual` auth check). Fix these two before ever adding `pnpm test` to CI. The 3 `.test.tsx` files are source-invariant (no DOM) so they run fine under `tsx --test` — the glob just needs both extensions.

---

## 2026-06-16 — Vercel Deployment Protection intentionally disabled

- **Task:** N/A — deliberate config decision
- **Models:** N/A
- **Outcome:** done
- **Notes:** Deployment Protection on `hudo-2026` was disabled (via Vercel API) during the S2 Playwright walkthrough and is being left off intentionally to keep staging testing frictionless during S3 development. Re-enable before any external-facing exposure or before go-live.
- **Gotcha (if any):** Staging is effectively public while protection is off — do not share the preview URL publicly or commit real credentials to branches.

---

## 2026-06-16 15:40 — Fix seed-staging: backfill R2 bytes so seeded video plays

- **Task:** `chore/seed-staging-r2-upload` — `scripts/seed-staging.mjs` inserted the video/version rows but never uploaded any R2 object, so the seeded "Staging Test Reel" (`7cb31754…`) returned `403 NoSuchKey` → `<video>` format error. Fix the script durably **and** backfill the existing seed.
- **Models:** planner=opus, executor=opus (single `.mjs` + live R2/Playwright verification)
- **Outcome:** done — script fixed, asset bootstrapped, seed backfilled, playback live-verified.
- **Notes:** Added an idempotent R2 backfill **outside** the `if (!video)` guard (so it fixes the already-seeded row): re-reads `active_version_id` → version `r2_key` from the DB (don't trust the in-memory `video` — fresh-create path never refreshes it), `HeadObject`s the key, and on `NotFound` `CopyObject`s from a stable seed-owned asset `seed/staging/_assets/sample-v1.mp4`, then syncs `file_size_bytes`/`duration_seconds`. The asset is bootstrapped once (`--bootstrap` flag) via server-side copy from the crown-jewel upload (`3e44aa4d…/55c07ab0…/d6b735f2….mp4`) — no repo binary, self-contained in the bucket. **Must target bucket `hudo-staging`** (override `R2_BUCKET_NAME=hudo-staging`) — the deployed app signs against `hudo-staging`, but local `.env.staging` carries a stale `R2_BUCKET_NAME="hudo-dev"`. Verified: HeadObject crown-jewel = 200 in `hudo-staging` / 404 in `hudo-dev` (creds are account-wide, confirms object's home bucket). Live Playwright (preview, `owner@hudo.test`): video plays — `readyState 4`, `error: null`, `currentTime` advanced to 3, decoded 320×240, src is the seed key in `hudo-staging`; console clean of `media-src`/format errors. Idempotent re-run logs "object already present".
- **Gotcha:** Local `.env.staging` has `R2_BUCKET_NAME="hudo-dev"` but the deployed staging app reads/writes the **`hudo-staging`** bucket — any seed/backfill MUST override `R2_BUCKET_NAME=hudo-staging` or bytes land in the wrong bucket. Also: the deployed **production**-target domain (`hudo-2026-…vercel.app`) points at a _different_ Supabase than staging (seed users 401 there) — drive the **Preview** branch URL (`…-git-<branch>-…vercel.app`) for staging-data verification.

---

## 2026-06-16 — Fix playback CSP (allowlist R2 in `media-src`)

- **Task:** Last of the three `STAGING_WALKTHROUGH_REPORT.md` P1s — playback dead because `media-src 'self' blob:` blocked the signed R2 URL the `<video>` loads. Branch `fix/playback-media-src-csp`, single PR.
- **Models:** planner=opus, executor=opus (one-line config + small test); gate=devsecops-security-engineer (sonnet).
- **Outcome:** done — added `https://*.r2.cloudflarestorage.com` to `media-src` (mirrors `connect-src`); extracted `CSP_DIRECTIVES` const + added `next.config.test.ts` regression guard (4 tests pass). format/type-check/lint clean. Existing playback suites green (22 tests, 0 fail). Security review PASS/LOW.
- **Notes:** One global CSP (`/(.*)`) covers both authed `/videos/[id]` and guest `/guest/[token]`. Rejected proxy/stream-through-app alternative per user decision (egress + Range cost).
- **Gotcha:** Pre-existing unrelated failure in `app/api/cron/notifications/route.test.ts` — a stale source-invariant regex that no longer matches the `timingSafeEqual`-based CRON_SECRET check; not touched by this PR, flag for a separate fix.
- **Gotcha:** `npx tsx --test` treats `[videoId]`/`[token]` dirs as glob char-classes, so passing those paths directly matches nothing (silent "0 tests"). Run the suite via a recursive glob like `npx tsx --test 'app/api/**/*.test.ts'` instead.

---

## 2026-06-16 — Fix both dashboards (ambiguous embed) + wire comment UI into video page

- **Task:** Two of the three P1s from `STAGING_WALKTHROUGH_REPORT.md` (playback CSP left out of scope). Branch `fix/dashboard-embed-and-comment-wiring`, single PR.
- **Models:** planner=opus, executor=sonnet; reviews=code-reviewer + devsecops-security-engineer + code-simplifier (all sonnet).
- **Outcome:** done — type-check/lint clean, 30/30 unit tests pass, code review found no high-confidence issues, security review LOW/safe, simplifier found nothing to change.
- **Notes:**
  - **Dashboard embed fix:** named the FK on both unhinted `videos→video_versions` embeds (`video_versions!video_versions_video_id_fkey`) at `lib/dashboard.ts:100` and `lib/talent-dashboard.ts:89`. Grep confirmed these were the only two unhinted sites; the comment-count queries select `FROM video_versions` (not ambiguous). Anti-recurrence: `/dashboard` page now captures `getAgencyVideos` `error` and `AgentDashboard` renders an inline "couldn't load" state (it previously dropped the error and rendered silently empty).
  - **Comment UI wiring (provider lift):** new `components/player/VideoPlayerProvider.tsx` owns the player engine (`videoRef`, `useVideoPlayer`, range state, `usePlayerShortcuts`, the `handle` memo) and provides 3 contexts so a sibling `CommentPanel` reaches the _live_ player context. `VideoPlayer.tsx` slimmed to presentational (reads contexts; dropped `forwardRef`). `app/(dashboard)/videos/[id]/page.tsx` wraps `VideoPlayerProvider` and mounts `CommentPanel` in the `MobilePlayerLayout` panel slot. `agencyId` added to `GET /api/videos/[videoId]/versions` (additive, behind existing authz) so the page sources the _video's_ agency (correct for multi-agency users).
  - **Advisor caught a regression trap pre-delegation:** `PlayerControls` needs the full `VideoPlayerState` (volume/mute/fullscreen), which is NOT on `VideoPlayerHandle`. The provider exposes a separate `VideoPlayerStateContext` for it; without that the tempting "fix" is deleting those props — invisible to Playwright since media is CSP-blocked on preview.
- **Gotcha (if any):** Comment components import `useVideoPlayerContext`/`VideoPlayerHandle` from `@/components/player/VideoPlayer`; to keep them unchanged after moving the context into the provider, `VideoPlayer.tsx` _re-exports_ both from `./VideoPlayerProvider`. Also: no `test` script in package.json — `node:test` unit suites run via `npx tsx --test <files>` (path-alias `@/` imports fail under bare `node --test`).

## 2026-06-16 — Sprint 2 closeout: final 4 tasks via parallel worktree agents (+ new WIRE-001)

- **Task:** S2-DASH-004, S2-GATE-001, S2-NOTIF-003, S2-NOTIF-004 (Wave 1, parallel) + S2-WIRE-001 (Wave 2, new). Closes S2 to 15/15.
- **Models:** planner/orchestrator=opus; executors=sonnet (DASH-004, GATE-001, NOTIF-003, NOTIF-004 — bumped from haiku as it adds an API route); haiku (WIRE-001).
- **Outcome:** done — PRs #86 (NOTIF-004), #87 (NOTIF-003), #88 (GATE-001), #89 (DASH-004), #90 (WIRE-001) all merged. pdf-lib@1.17.1 added (user-approved) for DASH-004.
- **Notes:**
  - **Parallel isolation via git worktrees.** Disjoint FILES is NOT enough for parallel agents — git's current-branch + working tree are global shared state. Each build agent ran in its own worktree (Agent `isolation: worktree`), symlinking the main repo's `node_modules` as step 0 (worktrees are gitignored-clean → no node_modules → pnpm/type-check/PostToolUse hook all fail without the symlink). Static checks (tsc/eslint) are node-version-agnostic so ran fine on Node 22/25.
  - **Orchestrator owns status, not agents.** Skipped `orchestrate.js start` (it pre-branches in the main dir, which collides with worktrees) and had agents skip `review/done`; main thread ran `done` after each merge. Avoided the known `review`-dirties-sprint-2.md-blocks-merge gotcha entirely.
  - **Three task NOTES were stale and would have caused runtime 500s** if trusted: (1) `notifications` table uses `recipient_id`, but `notification_preferences` uses `user_id` (PK) — different tables, NOTIF-001's "keep recipient_id" note only applied to the former; the NOTIF-004 agent caught this from primary source. (2) GATE-001's "Plan limits live in `plans` table" — NO such table exists; used a static `PLAN_LIMITS` config in lib/plan-gates.ts keyed off `agencies.plan`. Always verify schema claims in NOTES against migrations.
  - **Review chain run from main thread** (code-reviewer + security), not nested in subagents. Found + fixed before merge: NOTIF-003 realtime subscription race (blind 500ms timer → never subscribes on slow auth; made reactive to resolved userId) + panel unread-count computed from capped 50-list; GATE-001 cache fail-open (countSeats returned 0 on DB error and cached it 60s → seat-limit bypass; now returns null, fails closed with `PlanLimitUnavailableError` → 503, never caches errors).
  - **Deferred (logged, not fixed):** GATE-001 check-then-insert TOCTOU — two concurrent adds can both pass the gate and exceed the seat cap. Needs a DB-level atomic count+insert (Postgres RPC/constraint, à la create_video_version), which is out of the task's FILES. File as an S3 hardening task.
- **Gotcha (if any):** (1) `devsecops-security-engineer` subagent died twice on "socket connection closed" (infra flakiness) — did the security review directly from the diffs instead; the mandatory gate was still met. (2) `pnpm add` inside a worktree with symlinked node_modules writes package.json/pnpm-lock into the MAIN repo working tree too — revert those on main (`git checkout -- package.json pnpm-lock.yaml`); they arrive correctly when the feature PR merges. (3) NOTIF-003 realtime needs `ALTER PUBLICATION supabase_realtime ADD TABLE notifications;` at deploy — S1 only added `comments`; without it the unread badge won't update live. (4) GATE-001 `invalidatePlanLimitCache` is exported but must be wired into future plan-change / member-remove handlers.

## 2026-06-16 — Supabase Auth SMTP wired to Resend

- **Task:** Configure Resend SMTP in Supabase Auth (hudo-dev + hudo-staging)
- **Models:** planner=opus, executor=sonnet
- **Outcome:** done
- **Notes:**
  - Applied via Supabase Management API PATCH `/v1/projects/{ref}/config/auth`
  - Both projects: `smtp_host=smtp.resend.com`, port `465`, user `resend`, sender name `Hudo`, from `noreply@resend.com`
  - `smtp_port` must be a **string** (`"465"` not `465`) — API returns 400 otherwise
  - Currently using Resend's shared domain (`noreply@resend.com`) — no custom domain yet
- **Gotcha:** Before production: verify a custom domain in Resend and re-PATCH `smtp_admin_email` + re-apply for both projects. Emails from shared domain may land in spam.

## 2026-06-15 — S2-NOTIF-002 gate closeout (PR #82)

- **Task:** S2-NOTIF-002 pre-merge gates
- **Models:** planner=opus, executor=sonnet
- **Outcome:** done
- **Notes:**
  - `{sent:0,errors:6}` from brief: incorrect — session output was `{sent:0,errors:0}`. Code correctly filters `.is('sent_at', null)`; second run hits early return. Re-run on Node 20 confirmed: step 6 returns `{"sent":0,"errors":0}` ✅
  - Added `.nvmrc` pinning Node 20 (package.json already had `>=20.0.0`). Node 25 causes Upstash incompatibility.
  - Enqueue `.catch()` now logs `{ videoId, commentId: comment.id, err }` — dropped notifications now observable in production logs.
  - Vercel Hobby plan: max once-per-day cron. `0 * * * *` (hourly) failed Vercel deploy just like `*/5`. Fixed to `0 0 * * *` (daily midnight UTC). Cron route comment and ops doc updated.
  - Cron cadence rationale documented in `docs/ops/cron-schedule.md` (Hobby plan = daily max; Pro needed for `*/5`).
  - Security review (devsecops-security-engineer): PASS — LOW severity only. Applied `timingSafeEqual` from `crypto` for constant-time CRON_SECRET comparison. No blocking findings. Three reliability findings deferred (soft-deleted notification rows never stamped; no .limit() on unsent fetch; no per-run email cap) — tracked for S3.
  - Rate-limiter fail-open (lib/redis.ts throws on Redis failure) deferred to S3 — touches multiple routes, widens scope.
  - `pnpm format:check && pnpm type-check && pnpm lint` green on Node 20 ✅
- **Browser walk:** Not completed — `CRON_SECRET` must be added to `.env.local` manually before dev-server test. E2E script test confirmed pipeline on Node 20.
- **Human actions required:**
  1. Add `CRON_SECRET` to Vercel project env vars (all envs). Until set, deployed cron returns 500 — no emails sent in production.
  2. Approve and merge PR #82 once CI is green.
- **Gotcha:** `*/5` inside a JSDoc block comment (`/** ... */`) is parsed as end-of-comment by Prettier → SyntaxError. Workaround: write "every-5-min cadence" instead of literal cron syntax in JSDoc comments.
- **Gotcha:** `new Resend('')` throws at module load time — Next.js "Collecting page data" build step imports route modules, triggering the constructor and crashing the CI build when `RESEND_API_KEY` is absent. Fixed by lazy-instantiating inside `sendEmail()`.
- **Gotcha:** `pull_request: synchronize` events stopped firing for PR #82 after close/reopen burst. Added `workflow_dispatch` to `ci.yml` and manually triggered to unblock. ✅ CI green on run 27527132283.

---

## 2026-06-15 — S2-NOTIF-002 notification batching

- **Task:** S2-NOTIF-002
- **Models:** planner=opus, executor=sonnet
- **Outcome:** done
- **Notes:**
  - Shipped: `lib/email-templates/comments-batch.tsx` (HTML digest template), `lib/notifications.ts` (`enqueueCommentNotification` + `batchAndSendNotifications`), `app/api/cron/notifications/route.ts` (CRON_SECRET-gated GET), `vercel.json` cron entry (`*/5 * * * *`). Wired enqueue into comment POST route.
  - 11 tests pass: 5 lib/notifications unit tests + 6 cron route source-invariant tests.
  - End-to-end pipeline validated via `scripts/playwright-notif-test.mts`: 3 comments → 3 unsent notification rows targeting recipient (not author) → 1 digest email → all `sent_at` stamped → idempotent second run returns `{sent:0,errors:0}`.
- **Browser walk:** Cron endpoint not tested via browser (requires `CRON_SECRET` in `.env.local` — add manually). Pipeline validated via direct script test above.
- **Gotcha:** `batch_window_minutes` check constraint only allows `IN (5, 15, 30, 60)` — cannot set 0 for testing. Workaround: backdate notification `created_at` to 6+ min ago before calling batchAndSend in the test script.
- **Gotcha:** Node v25.3.0 incompatible with Upstash Redis auto-pipeline (`res.map is not a function`) — rate limiter fails-closed → 429 on all comment POST calls. Workaround for testing: insert comments directly into DB via admin client, bypassing the API route.

---

## 2026-05-17 — S2 walkable-MVP guest-link path: GUEST-002/003/004 stacked PRs

- **Task:** S2-GUEST-002 (PR #79), S2-GUEST-003 (PR #80, base #79), S2-GUEST-004 (PR #81, base #80). Plus chore PR #78 (quota logging + dev CSP).
- **Models:** planner=opus, executors: sonnet (002+003), haiku (004). Reviewers: pr-review-toolkit:code-reviewer + devsecops-security-engineer for 002+003; code-simplifier on 002.
- **Outcome:** done. Walkable agent MVP: create guest link → external viewer plays + sees comments → revoke → 404. Manual browser walkthrough still pending — see PR #81 test plan.
- **Notes:**
  - GUEST-002 ships 4 routes + migration 0015 (`increment_guest_link_view` RPC for atomic view count, applied to hudo-dev + hudo-staging via MCP). Security review flagged the read-modify-write race; fixed via the RPC. 59 unit tests pass.
  - GUEST-003 initially did a server-side self-`fetch()` of its own API route to derive baseUrl from headers. Both reviewers flagged host-header injection risk. Fixed by extracting the lookup to `lib/guest/get-guest-metadata.ts` and calling it in-process from `page.tsx`. Also added Sentry `beforeBreadcrumb`/`beforeSend` scrubbers so the plaintext token can never reach Sentry via breadcrumbs even from a previously-consented browser profile.
  - GUEST-004 wired a Share button into `app/(dashboard)/videos/[id]/page.tsx`. Inline Tailwind modal (no shadcn Dialog primitive in repo). Plaintext token shown once + Copy with brief "Copied!" flip.
  - PR stack: rebase the bases as each one merges.
- **Gotcha:** Server-side `fetch()` of a same-origin API route from a Next app-router page tempts you to compute baseUrl from `headers()`. That's a host-header SSRF / token-exfil hole unless `NEXT_PUBLIC_BASE_URL` is enforced. Prefer extracting the data-fetch into a `lib/` helper and calling it in-process. Bonus: token no longer hits Vercel access logs.
- **Gotcha:** The repo has no `pnpm test` script. Tests run via `cd <test-dir> && npx tsx --test route.test.ts` (the `[bracket]` path chars break globs from the repo root). They're source-pattern-match tests, not handler-execution tests — useful but weaker than integration tests.

---

## 2026-05-13 — Schema backfill round 2: dev/staging migration sync complete

- **Task:** Bring hudo-dev + hudo-staging fully in sync with `supabase/migrations/0004–0014` after round 1 (storage_quota_rpcs) cleared `/api/videos/upload/complete`. Round 2 unblocks the next 500: PATCH `/api/videos/[id]` failing on missing `description` column.
- **Models:** planner=opus, executor=opus (single-session MCP applies)
- **Outcome:** done. All three audit booleans (`has_thumb`, `has_desc`, `has_comment_reads`) = true on both projects.
- **Notes:**
  - Audit (verified via Supabase MCP, not SESSIONNOTES claims):

    | #    | Migration                   | dev                   | staging               |
    | ---- | --------------------------- | --------------------- | --------------------- |
    | 0004 | RLS comments soft-delete    | trust ✓               | trust ✓               |
    | 0005 | invitations RLS docs        | n/a                   | n/a                   |
    | 0006 | RPC caller validation       | function SECDEF ✓     | function SECDEF ✓     |
    | 0007 | storage quota RPCs          | applied (round 1)     | applied (round 1)     |
    | 0008 | comments nesting + realtime | column ✓              | column ✓              |
    | 0009 | videos.thumbnail_r2_key     | **applied (round 2)** | **applied (round 2)** |
    | 0010 | SECDEF soft-delete fix      | trust ✓               | trust ✓               |
    | 0011 | videos.description          | **applied (round 2)** | **applied (round 2)** |
    | 0012 | notifications batched email | columns ✓             | columns ✓             |
    | 0013 | guest links indexes         | trust ✓               | trust ✓               |
    | 0014 | comment_reads               | table ✓               | **applied (round 2)** |

  - Applied via MCP `apply_migration` (so `supabase_migrations.schema_migrations` now tracks them) — no SQL editor pastes.
  - dev `list_migrations` now shows: initial_schema, rls_policies, rls_fix_memberships_recursion, storage_quota_rpcs, videos_thumbnail_r2_key, videos_add_description.
  - staging adds `comment_reads` to that list.

- **Gotcha:** Round 1 fixed the upload, but the _next_ user step (save title/description) hit the same class of bug — confirms that "schema cache miss" errors arrive one-per-column, one-per-route. When backfilling, audit the _whole_ migration range, not just the column the user complained about.
- **Out of scope (flagged):** verify 0006 caller-validation `IF p_uploaded_by != auth.uid()` block is in the live `create_video_version` body; full `supabase db diff` for trust-only entries (0004/0010/0013); Upstash `res.map` rate-limiter bug; `app/middleware.ts` location.

---

## 2026-05-12 — S2 Wave 2 closeout: GUEST-001 + DASH-002 + DASH-003 shipped

- **Task:** S2-GUEST-001 (PR #73), S2-DASH-002 (PR #75), S2-DASH-003 (PR #76) merged. The agent-reviews-talent-video walkable loop is now live.
- **Models:** planner=opus, executor=sonnet for all three; reviewers=pr-review-toolkit:code-reviewer + devsecops-security-engineer.
- **Outcome:** done. Sprint-2: 6/14 (SHELL, DASH-001, DASH-002, DASH-003, NOTIF-001, GUEST-001).
- **Notes:**
  - **GUEST-001**: `lib/guest-tokens.ts` (32-byte base64url tokens, sha-256 hex hash, timing-safe verify via `crypto.timingSafeEqual` with length-guard) + migration 0013 (CREATE INDEX only on existing `guest_links`). Security review approved with two LOW notes for the future GUEST-002 API layer (cap token length to 43 chars before calling verify; consuming endpoint should also validate).
  - **DASH-002**: `/talent` dashboard with VideoCard grid + unread comment count. New migration 0014 `comment_reads` table with RLS policies scoped by both `user_id = auth.uid()` AND a `videos → memberships` join — CodeRabbit caught the missing tenant scope on first push; implementer fixed before review. Security review confirmed the tenant-scope fix is correct and noted the belt-and-braces interaction: the EXISTS subquery selects from `videos`, triggering `videos_select_talent` RLS, which means a talent in the same agency can't write a comment_read for someone else's video. Defense-in-depth working.
  - **DASH-003**: `PATCH /api/videos/[id]/status` with `canTransition()` matrix in `lib/video-status.ts`. Service-role client used for audit_log + video update. Audit-first ordering (audit insert → video update; if audit fails, abort; if video update fails after audit, log `auditOrphan: true`). BulkStatusUpdate wired and enabled, max 20 per batch.
  - Security review forced one round of fixes on DASH-003: added per-user rate limit (in addition to IP), bulk-apply cap = 20, structured `auditOrphan: true` log field for the rare orphan path.
- **Walkable journey — NOT verified in browser this session.** Per the 2026-05-11 Failure Log rule ("Ship walkable flows, not component piles") AND CLAUDE.md ("For UI or frontend changes, start the dev server and use the feature in a browser before reporting the task as complete"), the agent→/dashboard→bulk-set in_review→talent→/talent→see status flow has only been validated via code review + CI green. The dev server was not run; no clicks were performed; no test accounts were exercised against dev Supabase. The user (or next session) must walk this before treating the loop as ship-confirmed. Specifically remaining: (a) sign in as agent role, (b) confirm `/dashboard` renders talent videos with status/talent/comment columns, (c) select 2 rows, set `in_review`, click Apply, (d) verify 200 from PATCH + `router.refresh` re-fetches, (e) verify audit_log row inserted, (f) sign in as talent, confirm `/talent` shows the new status. Path-mismatch spot-check: `BulkStatusUpdate` POSTs to `/api/videos/${id}/status`; route file is `app/api/videos/[videoId]/status/route.ts` — Next.js routes by file position so this works, but a 200 on the first bulk-apply is the cheapest confirmation.
- **Gotcha (deferred — track for follow-up):**
  - DASH-003 handler tests are source-string greps via `assert.match`, not true integration tests. Real coverage gap: a regression that drops the audit insert call but keeps the error string would pass current tests. Track as a follow-up "DASH-003 handler integration tests" task.
  - DASH-003 audit + video update are non-atomic — orphan audit row possible if video update fails after audit insert. CLAUDE.md already mandates "Version numbers via Postgres RPC … to prevent race conditions" — same pattern should apply here. Track as a follow-up "status_changed via Postgres RPC for atomicity" task; defer to S3 hardening.
  - `actor_name` in audit_log is user-mutable display name. Audit evidence must reference `actor_id` (UUID), not `actor_name`. Add to compliance docs in S3.

---

## 2026-05-12 — S2 Wave 2 phase: DASH-001 + NOTIF-001 shipped

- **Task:** S2-DASH-001 (PR #71) + S2-NOTIF-001 (PR #72) merged together as opening salvo of Wave 2.
- **Models:** planner=opus, executor=sonnet (DASH-001), executor=haiku (NOTIF-001); reviewers=pr-review-toolkit:code-reviewer + devsecops-security-engineer.
- **Outcome:** done. 2/14 → 4/14 sprint progress (including SHELL).
- **Notes:**
  - DASH-001 ships shared `lib/video-status.ts` + `lib/auth-helpers.ts` for DASH-002/DASH-003 to reuse, agent dashboard at `/dashboard`, API `/api/dashboard/videos`, shadcn `table/badge/checkbox/select/input/card` added.
  - `BulkStatusUpdate.tsx` button shipped permanently disabled with `TODO(S2-DASH-003)` per the planner contract.
  - Security review forced a follow-up: `getCurrentUserRole` originally returned the union of all `agency_ids` even when caller was only talent in some — RLS rescued reads but the pattern would break the first write-path reuse. Fix split returned shape into `{ agency_ids, agent_agency_ids }`. DASH-003 must consume `agent_agency_ids` for any mutating endpoint.
  - Also added ilike metacharacter escaping + 200-char `q` cap on the dashboard search.
  - NOTIF-001 = pure `ALTER ... ADD COLUMN IF NOT EXISTS` + 3 indexes on `notifications`/`notification_preferences`. Idempotent, no RLS touched.
- **Gotcha:** `pnpm test` doesn't exist at top-level — `package.json` only has `test:e2e`. Unit tests run via `npx tsx --test <file>`. CI evidently runs differently (lint/type/build pass; RLS tests pass; no separate unit test job). Worth wiring `"test": "node --test --import tsx 'lib/**/*.test.ts'"` later; for now executors should use the per-file invocation.

---

## 2026-05-11 — S2-SHELL-001: app shell shipped

- **Task:** S2-SHELL-001 — app shell, video list, root redirect (PR #69)
- **Models:** planner=opus, executor=opus (light glue), tests verified manually
- **Outcome:** done, merged to main
- **Notes:**
  - Added `app/(dashboard)/layout.tsx` server layout that fetches user + highest role from `memberships` and renders `<AppHeader>`.
  - `app/page.tsx` now redirects: signed-in → `/videos`, signed-out → `/auth/signin`.
  - `safeRedirect()` default moved from `/` → `/videos`; updated `app/api/auth/signin/route.test.ts` expectations to match.
  - Video list (`app/(dashboard)/videos/page.tsx`) is a server component querying RLS-scoped videos; status badges inline (no Shadcn).
  - Back link added to video detail page so the flow is round-trippable.
  - Unblocked: DASH-001/002/004, GATE-001, NOTIF-001, GUEST-001.
- **Gotcha:** `orchestrate.js review` mutates `tasks/sprint-2.md` locally even after the branch was pushed; if you then try to `gh pr merge` from the feature branch, git refuses to checkout because of the uncommitted change. Fix: `git stash` before merging, or commit the status bump before running review. The `done` step on `main` re-writes the status anyway.

---

## 2026-05-11 — S2 replan: app shell first

- **Task:** Roll back NOTIF-001 start; add S2-SHELL-001 (app shell); re-order S2 waves.
- **Models:** planner=opus, executor=opus (sprint file + CLAUDE.md edits only)
- **Outcome:** done
- **Notes:** Discovered S1 shipped no connective tissue (no layout, no nav, no video list, no root redirect). NOTIF-001/GUEST-001 deprioritised to wave 3. SHELL-001 added as solo wave 1 gating everything.
- **Gotcha (if any):** Always run a local walkthrough before declaring a sprint done. The S1 gate was deferred and revealed structural gaps only visible in a browser.

---

## 2026-05-11 — S2 wave 1 kickoff (housekeeping PR + plan correction)

- **Task:** Land sprint-1 closeout chore (workflow rule + sprint files + housekeeping) on branch `chore/sprint-1-closeout`; correct sprint-2 migration scope before NOTIF-001/GUEST-001 kickoff.
- **Models:** planner=opus, executor=opus (chore + sprint-2 edits — docs/config only, no code path)
- **Outcome:** done (PR #67 open); S2 wave-1 kickoff (NOTIF-001 + GUEST-001) **halted pending user signoff** on revised migration scope.
- **Notes:** Three commits on the chore branch — workflow + sprint files; gitignore (`supabase/.branches/`, `supabase/.temp/`); docs vault + design file. `images/image.png` left untracked (no code refs, but auto-mode forbids deletion without confirmation). PR #67 opened with checklist for Vercel Preview + S1 manual gate. `pnpm format:check && pnpm type-check && pnpm lint` all green pre-push.
- **Gotcha (if any):** **Sprint-2.md NOTIF-001/GUEST-001 acceptance criteria as originally drafted assumed greenfield CREATE TABLE migrations, but `notifications` / `notification_preferences` / `guest_links` already exist in `0001_initial_schema.sql` with RLS in `0002`.** Migrations are ALTER + CREATE INDEX only. Existing column is `recipient_id` not `user_id` — RLS in 0002 already references it; do NOT rename. Sprint-2 acceptance criteria rewritten in this PR to match. Always grep existing migrations before drafting new ones.

---

## 2026-05-10 — Sprint 1 close-out + Sprint 2 kickoff

- **Task:** Archive sprint-1 (17/17 done), seed `tasks/sprint-2.md` with all 13 S2 tasks (Dashboards, Plan Gating, Notifications, Guest Links).
- **Models:** planner=opus, executor=opus (mechanical task-file generation only)
- **Outcome:** done
- **Notes:** Moved `tasks/sprint-1.md` → `tasks/archive/sprint-1.md`. Created `tasks/sprint-2.md` mirroring sprint-1 structure: per-task TASK_ID/BRANCH/MODEL/STATUS/BLOCKED_BY/ACCEPTANCE_CRITERIA/FILES blocks. Sprint Gate copied verbatim from `tasks/sprints-all.md`. Model assignments per CLAUDE.md sizing: M→sonnet (default), S/XS→haiku, L (DASH-001, NOTIF-002)→sonnet with code-review gate flagged in NOTES. Security-sensitive tasks (NOTIF-001, GUEST-001/002/003) flagged for mandatory devsecops-security-engineer review. `node orchestrate.js next` confirms wave 1: DASH-001, DASH-002, DASH-004, GATE-001, NOTIF-001, GUEST-001.
- **Gotcha (if any):** Orchestrator only loads non-archived sprint files, so cross-sprint `BLOCKED_BY: S1-*` / `S0-*` entries surface as "unknown dep" and leave tasks stuck even when those deps are done. Convention: only list intra-sprint deps in `BLOCKED_BY`; record cross-sprint context in `NOTES` instead. Mirrors how `sprint-1.md` handled S0 deps.

---

## 2026-05-10 — Workflow rule + session log bootstrap

- **Task:** Establish Opus-plans / Sonnet-or-Haiku-executes / review-chain workflow rule, create SESSIONNOTES.md, add Stop-hook reminder.
- **Models:** planner=opus, executor=opus (workflow doc + hook only — pure config, no code path)
- **Outcome:** done
- **Notes:** Added `## Model & Workflow Rule` section to CLAUDE.md after Agent Rules. Created this file. Merged a `Stop` hook into `.claude/settings.json` that prints a `systemMessage` if `.ts/.tsx/.sql/.js` files changed but SESSIONNOTES.md was not modified. Existing PreToolUse / PostToolUse hooks left untouched.
- **Gotcha (if any):** Stop hook uses `;` not `&&` between commands — `&&` breaks the chain when `grep` finds no match (exit 1) and the reminder never fires.

---

## 2026-05-12 22:00 — Dev environment debugging

- **Task:** Fix localhost:3000 startup errors and apply pending migrations
- **Models:** executor=sonnet
- **Outcome:** partial
- **Notes:** Fixed CSP (added unsafe-eval for dev HMR, EU PostHog domains to script-src/connect-src). Applied migrations 0004–0013 via Supabase SQL editor. Migration 0009 (thumbnail_r2_key) still pending — user needs membership+agency seed data to test upload flow.
- **Gotcha (if any):** Hook output (⎿ Stop says...) bleeds into SQL when user copies from Claude Code response — always write SQL to scripts/ file instead of inline code blocks.

---

## 2026-05-13 12:35 — Storage-quota RPC missing in hudo-dev/staging (PGRST202)

- **Task:** Fix `/api/videos/upload/complete` 500 — diagnosed as PGRST202 "Could not find function public.increment_storage_usage" in `/tmp/hudo-dev.log`.
- **Models:** planner=opus, executor=opus (DB-only ops via Supabase MCP, no code path)
- **Outcome:** done (root cause); follow-ups noted below
- **Notes:**
  - Verified via Supabase MCP: hudo-dev's `pg_proc` had `create_video_version` + `get_current_user_agency_ids` but **not** `increment_storage_usage`/`decrement_storage_usage`. hudo-staging same gap, plus `comment_reads` table missing (0014).
  - `supabase_migrations.schema_migrations` tracks only 0001–0003 on dev — confirming SESSIONNOTES 2026-05-12's "Applied migrations 0004–0013 via Supabase SQL editor" only updated schema, not the tracking table. So 0007 was likely paste-applied but at some point the storage RPCs were dropped/never landed.
  - Applied `0007_storage_quota_rpcs.sql` to both dev (`xyeqnjboqimvhdwnyqbt`) and staging (`egabjtxrrcuzooyclwgw`) via MCP `apply_migration` — both now tracked in `schema_migrations` as `storage_quota_rpcs`. Verified functions present with signature `(uuid, bigint)`.
  - **No application code changes.** Round-1 edits in dirty tree (`lib/storage-quota.ts` predicate broadening, structured log in `route.ts:194`, `lib/supabase-server.ts`, `next.config.js`) are unrelated to this fix and stay as they are for their own PR.
- **Gotcha (if any):** **PGRST202 = the function is missing from PostgREST's schema cache, almost always because the migration wasn't applied to that project.** Verify with `mcp__plugin_supabase_supabase__execute_sql` against `pg_proc` before assuming a code bug. Bonus trap: `components/upload/UploadProgress.tsx` matches any error string containing `"quota"` and shows the friendly over-quota panel — broad matcher hid the real failure. `MEMORY.md`'s "0001–0003 applied" note was stale and reinforced the misdiagnosis; updated.
- **Follow-ups (out of scope, file as tasks):**
  - hudo-staging missing `comment_reads` table (migration 0014). Apply before staging hits 0014-dependent code paths.
  - Upstash Redis pipeline `TypeError: res.map is not a function` at top of `/tmp/hudo-dev.log` — caught by rate limiter so requests proceed unrate-limited. Real bug.
  - `app/middleware.ts` location — Next.js expects middleware at the project root; verify it's being invoked.
  - Audit other `MEMORY.md` "applied" claims; the SQL-editor-vs-MCP tracking gap means any project's actual migration state should be verified via `list_migrations` + `pg_proc` probes, not memory.

## 2026-06-16 14:50 — First live Playwright walkthrough of deployed staging

- **Task:** Autonomous end-to-end drive of deployed staging (Playwright MCP) — screenshot-backed pass/fail per feature. Report: `STAGING_WALKTHROUGH_REPORT.md`.
- **Models:** planner=opus, executor=opus (interactive browser drive)
- **Outcome:** done — 11 features exercised against the live stack (not mocks)
- **Notes:** Disabled Vercel Deployment Protection via API (`PATCH /v9/projects/{id}` `{ssoProtection:null}`) — staging now PUBLIC, re-enable before exposure. Seeded via `scripts/seed-staging.mjs` + 3 filler agents (agency at 5/5 agent cap) + 2 spare gate-test users. **Crown jewel PASS: R2 key reaches `hudo-staging`** — upload PUT `200 OK` to `hudo-staging.…r2.cloudflarestorage.com`. PASS: notifications (incl. true realtime postgres_changes push), preferences persist, seat gate `402`/`201`, PDF export (`%PDF`), guest link read-only with zero auth. **3 P1 FAILs found** (all invisible to the mocked suite) — see Failure Log.
- **Gotcha:** Every prior "pass" was a mocked unit test; the live drive immediately exposed 3 broken core flows. A thin live smoke test (dashboard query, playback-url, comment render) against a preview would have caught all three.

## 2026-06-16 06:00 — PR #95 live verification complete (talent side)

- **Task:** Finish live talent-side verification of PR #95 (`fix/dashboard-embed-and-comment-wiring`) on the Vercel preview; close out.
- **Models:** planner=opus, executor=opus (interactive browser drive)
- **Outcome:** done — all live checks pass; PR is green and merge-ready (hand back to user to merge).
- **Notes:** Signed in as `talent@hudo.test` on the preview. `/talent` now lists "Staging Test Reel" (in review, v1) — no longer "Unable to load" (embed FK-hint fix confirmed live for the talent dashboard too). Notifications bell shows **1 unread**; panel renders the unread `new_comment` (51m ago = the owner comment posted earlier this session) above the two seeded ones — comment→notification path fires end-to-end through the mounted UI. Only console error is the benign `vercel.live/feedback.js` CSP block (no video on this page, so no `media-src` errors). Owner-side checks (dashboard list, CommentPanel mount + 3 seeded comments, post persists camelCase, notifications created in DB) were confirmed earlier in the session.
- **Gotcha (if any):** Vercel Deployment Protection is still DISABLED on `hudo-2026` (turned off via API for the drive) — must be re-enabled in Vercel → hudo-2026 → Settings → Deployment Protection. Out-of-scope items deferred to separate PRs: playback `media-src` CSP, PostHog CSP, sign-out 405, `/dashboard` Talent "Unknown" (null seed `full_name`).

## 2026-06-16 07:15 — PR #95 merged + Linear sync reconciled (S2 closeout)

- **Task:** Merge PR #95; then "update all docs and Linear, make sure fully synced."
- **Models:** planner=opus, executor=opus
- **Outcome:** done — PR #95 squash-merged to `main` (`82a9598`, 15 files, +558/-165); Linear now 15/15 (pending search-index propagation, see gotcha).
- **Notes:** PR #95 (`fix/dashboard-embed-and-comment-wiring`) merged squash + branch deleted, after full live verification (owner + talent) on the preview. Doc/Linear closeout done on `chore/pr95-closeout-docs-linear-sync` (NOT main). `orchestrate.js sync-check` showed 14/15 in sync; the 15th, `S2-WIRE-001`, returned `? (error)` because **no Linear issue existed for it** — it was added to `tasks/sprint-2.md` during S2 closeout but never created in Linear (delivered via PR #90). Created it as `RES-196` (status Done, Sprint 2 project, `size:S`), mirroring `RES-195`/S2-SHELL-001 (the other retroactively-added S2 issue). `sync-fix` could NOT have fixed this — it only pushes status to _existing_ issues.
- **Gotcha (if any):** `sync-check` "error" ≠ "drift": a missing Linear issue is a permanent error `sync-fix` won't touch — you must create the issue. And Linear's `searchIssues` index lags new issues by minutes, so `sync-check` keeps showing the error briefly after creation even though the issue exists. Logged to CLAUDE.md Failure Log. **Open decision (surfaced to user, not actioned):** `sprint-2.md` header still says "Status: In Progress" with 15/15 done — closing S2 is a gate call while the playback `media-src` CSP P1 is unresolved.

## 2026-06-17 14:30 — S3 Batch 1 dispatched, reviewed, fixed, CI-green (BILLING-002 / COMPLY-001 / SEC-004)

- **Task:** S3 Batch 1 — parallel Sonnet agents for S3-BILLING-002 (Stripe webhook, PR #104), S3-COMPLY-001 (audit log, PR #103), S3-SEC-004 (storage reconcile cron, PR #105).
- **Models:** planner=opus, executors=sonnet (build) + sonnet/haiku (review-fixes)
- **Outcome:** done (pending merge) — all 3 PRs CLEAN/green; migrations 0017 (audit indexes) + 0018 (agencies.current_period_end) applied to hudo-dev + hudo-staging and schema-verified.
- **Notes:** Three agents ran in isolated worktrees. Corrected `tasks/sprint-3.md` first (audit_log table+RLS already exist from 0001/0002 → COMPLY-001 migration is indexes-only; real route paths differ from spec; COMPLY-003 cookie-consent already built = verify-only; 0020 already taken → free slots 0017/0018/0019). Review gates: hudo-security-reviewer ×3, devsecops ×1 (#104), rls-tenancy-auditor ×1 (#103), code-simplifier ×1 (#104). #104 had 2 BLOCKERS fixed: (1) `customer.subscription.created` was unhandled → new paid subscribers stuck on `freemium`; (2) idempotency key was claimed BEFORE processing → a crash/timeout permanently silenced the event (moved SET-NX to after success). Plus zero-row-match and missing-agency_id now throw instead of silent-200. #105: bounded concurrency + `maxDuration=60`.
- **Gotcha (if any):** **Worktree agents ran `type-check && lint` but NOT `pnpm build`, so two build-only failures passed local checks and only failed in CI** — see Failure Log. Also: **S3-BILLING-001 is "done" on `chore/claude-config-automations` but never merged to main, so main has NO `stripe` dep** — #104 now self-carries it (ported the exact `stripe@^22.2.1` manifest+lock from commit 9312933). Stripe SDK v22 moved `current_period_end` to item-level (`subscription.items.data[0]`).

## 2026-06-18 — S3 Billing Journey Step 2 (BILLING-005)

- **Task:** S3-BILLING-005 (billing UI + Stripe Customer Portal) on `feat/s3-billing-005-billing-ui` (branched off Step 1).
- **Models:** planner=opus, executor=sonnet (build), reviewer=hudo-security-reviewer.
- **Outcome:** done (pending PR) — full gate green; portal route tests 12/12.
- **Notes:** Owner-only Settings→Billing page (service-role two-query owner gate, mirrors notifications page), `BillingOverview` (plan/status/renewal + usage bars + upgrade→legal→DPA→checkout state machine), `UsageBars` (agents/talent from PLAN_LIMITS, storage from `agencies.storage_limit_bytes` DB column — NOT PLAN_LIMITS), portal route, AppHeader "Billing" link (flag-gated). No Shadcn `Progress` in components/ui → Tailwind bar w/ role=progressbar.
- **Gotcha (if any):** Security gate Medium — a **multi-agency owner** could open the portal for a _different_ agency than the page showed: both the page and the portal route resolved the agency via `.eq('role','owner').limit(1)` with **no ORDER BY** (non-deterministic). Fixed: portal route now takes `agencyId` in the POST body and authorizes owner-in-THAT-agency; the page passes its resolved agencyId through. Rule: any "resolve the user's agency" lookup for a user who can belong to many agencies must be explicitly scoped, never `.limit(1)` un-ordered. Low: stopped serializing `stripe_customer_id` to the client (now a `hasStripeCustomer` boolean).

## 2026-06-18 — S3 Billing Journey Step 1 (BILLING-004 + 006)

- **Task:** S3-BILLING-004 (legal entity data) + S3-BILLING-006 (DPA acceptance gate), built together on `feat/s3-billing-004-legal-entity` — they converge through one checkout route.
- **Models:** planner=opus, executor=sonnet (build), reviewer=hudo-security-reviewer.
- **Outcome:** done (pending PR) — `pnpm format:check && type-check && lint && build` all green; billing unit tests 43/43 pass.
- **Notes:** Folded the missing **Stripe Checkout Session creation** into BILLING-004's `app/api/agencies/[id]/billing/route.ts` POST (no task owned it, but the done webhook expects a `checkout.session.completed` keyed on `metadata.agency_id`). Route validates legal_name + billing_address + `dpa_accepted_at` **against the DB row** (not request body → no client bypass), owner-only, rate-limited, behind `isBillingEnabled()`. Pure logic extracted to `lib/billing-checkout.ts` (route-export rule + testability). Security gate: 1 Medium + 1 Low, both addressed.
- **Gotcha (if any):** **`import 'server-only'` THROWS under tsx/node:test** — adding it to `lib/stripe.ts` broke 23 `lib/billing.test.ts` cases (billing.ts → stripe.ts value import). Reverted; instead decoupled `lib/billing-checkout.ts` from `lib/stripe.ts` (caller now passes `priceId`+`coupon`; only a type import remains). To actually give `lib/stripe.ts` server-only you must first split secret-touching `getStripe()` into its own module away from the test-imported helpers — deferred. Also: dpa-accept IP capture must use `x-real-ip` / leftmost `x-forwarded-for` (Vercel puts the client IP FIRST; `.at(-1)` was recording Vercel's proxy).

## 2026-06-18 — Pricing rebuild: single source of truth for plan tiers

- **Task:** Rebuild plan/pricing tiers as one canonical `lib/plans.ts`; everything derives from it. New lower prices (£15/£39/£89 monthly + annual), talent metering removed (unlimited), agent seats = primary lever, storage soft cap, grandfather existing subscribers. Branch `feat/pricing-rebuild-single-source`.
- **Models:** planner=opus, executors=sonnet (libs/routes/UI/scripts/tests, ~8 agents on disjoint files), reviewers=devsecops-security-engineer + pr-review-toolkit:code-reviewer.
- **Outcome:** done (pending PR) — full local gate green (format/type-check/lint/build); unit suite 820/822 (only the 2 documented stale source-pattern failures). Migration 0021 applied to hudo-dev + hudo-staging (verified: default now 10 GiB, all orgs backfilled). Stripe TEST setup created 6 new lookup_key'd prices + archived 3 old; `verify-plan-consistency.ts` PASS.
- **Notes:** `lib/plans.ts` = the only place tier numbers live (`as const satisfies Record<PlanId,Plan>`; storage = `N*GiB`). `lib/stripe.ts` resolves prices by **lookup_key** now (`resolvePriceId`), webhook maps price→plan via `getPlanFromPrice(price)`: lookup_key → `LEGACY_PRICE_ID_TO_PLAN` (8 old IDs) → freemium. `lib/plan-gates.ts` is agents-only (talent gate deleted from `talent/route.ts`; `members/route.ts` caller drops the `'agents'` arg). Checkout route gained `interval: month|year`. UI: per-tier cards + monthly/annual toggle; UsageBars shows talent as count-only + `formatBytes` extended to TB. New `scripts/setup-stripe.ts` (mode by key prefix, idempotent, +live `--yes`/readline confirm gate) replaces `setup-stripe-test.mjs`; new `scripts/verify-plan-consistency.ts` drift guard (local-only — needs Stripe secret, can't run in CI). Security review LOW (no Crit/High/Med); code review verified the two highest-risk invariants.
- **Gotcha (if any):** **The price→plan reverse map MUST include BOTH monthly AND annual lookup_keys** (6 entries) — building it from monthly only would silently downgrade every ANNUAL subscriber to freemium on their next `subscription.updated` (same bug class as the legacy-ID grandfathering trap). And the migration CASE bytes can't import plans.ts (SQL) → they're the one hand-authored copy and must equal `N*GiB` exactly (agency_pro = 1 TiB = 1099511627776, the deliberate 2 TB→1 TB cut; freemium default 5→10 GiB).

## 2026-07-02 22:10 — Sprint 3 closeout: COMPLY-003, SEC-002, COMPLY-002 (15/15)

- **Task:** S3-COMPLY-003 (cookie consent verify+tests), S3-SEC-002 (R2 private-bucket audit), S3-COMPLY-002 (right-to-erasure)
- **Models:** planner=fable, executors: comply-003=sonnet, sec-002=haiku, comply-002=sonnet; reviewers=sonnet + hudo-security-reviewer
- **Outcome:** done — sprint-3 15/15, all 30 tasks Linear-synced. PRs #135 (audit doc), #136 (consent tests), #137 (erasure) merged.
- **Notes:** All three ran as parallel background agents in isolated worktrees (node_modules symlink, path-specific `git add`) with per-task spec+quality review; COMPLY-002 additionally passed the mandatory hudo-security-reviewer gate. Two review loops earned their keep: (1) SEC-002's first draft claimed hudo-prod "secure" off an authenticated HeadBucket only — fixed with real unsigned GET/List checks (bucket empty, 400 at auth layer) and honest scoping; it also surfaced a REAL misconfig: R2 CORS `AllowedOrigins` includes `https://*.vercel.app` (any Vercel project passes preflight) — flagged in docs/r2-security-audit.md for a separate PR, plus r2.dev toggle needs dashboard sign-off pre-launch. (2) COMPLY-002's security gate FAILed v1 on a genuine Critical: admin_agent authz was per-shared-agency while erasure is account-wide → an admin_agent could erase an owner of an unrelated agency. Fixed via pure `canEraseUser()` in lib/erasure.ts (admin_agent requires target non-elevated in ANY agency) + 12 executed authz-matrix tests incl. the exploit case. Erasure live-verified on hudo-dev end-to-end (10/10 checks: tombstone, audit anonymization, 4 tables emptied, auth user deleted, sign-in fails). Residual accepted-risks documented in the route header: stuck-erasure recovery is manual (service-role `deleteUser` runbook), zero-agency erasure has no audit_log row (NOT NULL agency_id; server log instead), sole-owner TOCTOU race accepted.
- **Gotcha (if any):** `gh pr merge --delete-branch` fails while an agent worktree still holds the branch — merge succeeds remotely but the local delete errors; `git worktree remove` first (or drop `--delete-branch`). Also pnpm's isolated node_modules can't be resolved from a script OUTSIDE the repo — copy temp scripts into the repo root (untracked) to run them with tsx.

## 2026-07-05 10:45 — S4-UPLOAD-001: talent self-upload + live status propagation

- **Task:** S4-UPLOAD-001 (Linear RES-199) — talent role can upload own tapes via existing pipeline; auto-flip to `pending_review`; live status across the agency via realtime. Branch `feat/s4-S4-UPLOAD-001-talent-self-upload`, first S4 task (tasks/sprint-4.md created).
- **Models:** planner=fable, executors=sonnet ×2 (backend: gates/flip/notification/migration/pgTAP; frontend: realtime hook/VideoStatusLive/mounts), reviewers=pr-review-toolkit:code-reviewer + hudo-security-reviewer + rls-tenancy-auditor (parallel) + code-simplifier.
- **Outcome:** done (pending PR) — format/type-check/lint/build/test all green (1110 unit tests, +95 vs main). Migrations 0022+0023 applied via MCP `apply_migration` to hudo-dev AND hudo-staging; verified by probe (publication = {comments,notifications,videos}; both policy shapes present).
- **Notes:** New `requireUploadRole` (UPLOAD_ROLES = agent+ ∪ talent; AGENT_PLUS_ROLES untouched) on presign/complete/multipart-url/thumbnail with talent ownership checks. Complete route: fresh status re-read → audit-first → conditional UPDATE `.in('status',[draft,changes_requested])` → notification only on matched row (closes TOCTOU regression of approved videos found in review). r2Key now must be prefixed `${agencyId}/${videoId}/` (closes attach-foreign-R2-object gap). Pre-existing multipart >100MB bug fixed both sides (`partNumber`/`partNumbers` + `partUrls[0].url`). RLS 0022 includes tenant-integrity invariant `agency_id = (SELECT agency_id FROM videos WHERE id = video_id)` — the RLS auditor found the draft policy (and the pre-existing agent+ policy!) let a multi-agency member insert a version row tagged with the wrong agency, readable by that agency's agents. 0023 publishes `videos`; `useRealtimeVideoStatus` + null-rendering `VideoStatusLive` (debounced router.refresh, or `onChange` callback for client pages) mounted on /dashboard, /videos, /talent, /videos/[id].
- **Gotcha (if any):** `router.refresh()` is a NO-OP for data on a `'use client'` page (videos/[id] fetches everything client-side) — a realtime-refresh component must take an `onChange` callback there instead. Also: UPDATE-driven realtime on `videos` is live-unverified (comments/notifications were INSERT-driven); if the flip doesn't propagate live, suspect replica identity — fallback `ALTER TABLE videos REPLICA IDENTITY FULL`. hudo-prod (paused) needs 0016+0022+0023 before launch.

## 2026-07-05 11:20 — S4-UPLOAD-001 live smoke (Preview): 2 real findings, 1 fixed, 1 blocked on infra

- **Task:** /live-smoke-test of PR #139 on the branch Preview (talent flow + realtime + playback + multipart)
- **Models:** planner/driver=fable (Playwright MCP + Supabase MCP probes)
- **Outcome:** partial — everything green EXCEPT multipart, which is blocked on R2 bucket CORS (needs user-approved infra change)
- **Notes:** PASS: talent sign-in, /talent + /videos render, small upload end-to-end (video created → v1 → status flipped to pending_review → both audit rows), "Submitted for review" copy, agent dashboard shows the talent video pending_review, **realtime live-verified** (SQL UPDATE on videos → open agent dashboard badge flipped pending_review→in_review in <5s, no reload, default replica identity is sufficient — no REPLICA IDENTITY FULL needed), crown-jewel playback readyState 4 / error null / currentTime advancing, comment thread renders 5 comments, no media-src CSP violations. FINDING 1 (fixed, commit 7a4ee44): upload notifications were fire-and-forget as the last async op → dropped when Vercel froze the fn (they later landed MINUTES late when the instance was reused — confirmed by 0-then-5 rows). Now awaited. FINDING 2 (blocked): multipart >50MB fails client-side "Part upload succeeded but ETag header was missing" — R2 CORS on BOTH hudo-dev and hudo-staging lacks ExposeHeaders:["ETag"]. put-bucket-cors was denied by the permission classifier (shared infra); exact command + config documented in docs/r2-setup.md, needs user approval. Retry the large-file upload after applying.
- **Gotcha (if any):** R2 CORS must expose ETag or all multipart uploads die client-side while the mocked suite stays green; and never fire-and-forget the last async write before a serverless response — it lands late or never. Cleanup note: staging has a leftover draft video "smoke-large" (0 versions) + an uncompleted multipart upload for it in the hudo-staging bucket; smoke-small/smoke-large rows are harmless staging test data.

## 2026-07-05 13:30 — S4-UPLOAD-001 multipart fully closed out (2 bugs found + fixed via live retest)

- **Task:** Retest multipart upload on Preview after applying the user-approved R2 CORS fix (ExposeHeaders:["ETag"] on hudo-dev + hudo-staging, origins preserved exactly as read).
- **Outcome:** done — 112MB / 12-part upload now succeeds end-to-end: R2 object assembled (ETag suffix `-12` confirms all parts merged, size 116,980,042 bytes exact), video flipped to `pending_review`, 1 version row, 5 notification rows (this time correctly awaited, landed immediately — not "minutes later" like the small-file test before the await fix).
- **Notes:** CORS fix alone wasn't sufficient — surfaced a SECOND, previously-undiscovered bug: `app/(dashboard)/upload/page.tsx`'s multipart complete request never sent `multipart: true` in the body, so `complete/route.ts` silently skipped `completeMultipartUpload` and went straight to a `headObject` that could never succeed ("Upload verification failed: object not found in storage"). Confirmed via direct R2 inspection before touching code: `list-multipart-uploads` showed the session still open with all 12 parts present (`list-parts`), `list-objects-v2` empty, `HeadObject` 404 — proof the assembly step never ran, not an R2-side issue. One-line fix (fix commit 19fdedd), verified format/type-check/lint/build all green, pushed, waited for the new Preview deploy, retried — success on the first attempt post-fix.
- **Gotcha (if any):** R2's `ListMultipartUploads` returns a DIFFERENT opaque `UploadId` token on every call for the same still-open session (same `Initiated` timestamp, different ID string each time) — don't use it as a stable identifier for a second API call in the same session; re-list immediately before use. Also: **multipart uploads were completely broken end-to-end before this session** (both the ETag-exposure CORS gap AND the missing `multipart: true` flag), meaning no file >50MB had ever successfully uploaded on this app until today — the "pre-existing multipart bug" the original plan flagged was only PART of the real breakage; live-smoke testing found the rest that a fully-mocked client test (had one existed) likely would have missed too, since it would have needed to catch a body key never being sent.

## 2026-07-05 19:20 — .env \n corruption root-caused: echo | vercel env add

- **Task:** find + fix whatever keeps regenerating literal \n artifacts in .env.local/.env.staging
- **Models:** planner=opus, executor=opus (investigation-dominant; trivial script)
- **Outcome:** done
- **Notes:** No local script writes env files. Corrupt file header "# Created by Vercel CLI" → produced by `vercel env pull`. Real source: values historically piped into `vercel env add` via `echo` (zsh history), which appends a newline that Vercel stores inside the value; every pull then serializes it as literal \n. Vercel-side values were re-added clean 2026-06-16 (all vars "created 19d ago"); today's corrupt .env.local was a stale pre-Jun-16 pull, not active regeneration. Verified all 3 Vercel envs 0-tainted (pulled each to scratchpad + grepped) and all local .env\* clean. Added guard `scripts/check-env-artifacts.sh` (fails on the archived corrupt copy, passes clean files). CLAUDE.md Failure Log entry added; memory corrected (was misattributed to "bad paste").
- **Gotcha (if any):** `vercel env pull` drops keys that don't exist in that Vercel env — .env.local's local-only Stripe test keys vanish on every pull and must be re-appended; STRIPE_WEBHOOK_SECRET intentionally absent (comes from `stripe listen`).

## 2026-10-14 — Player page design exploration (redesign v3)

- **Task:** Player-page design + palette/type options, handed off to Claude Design
- **Models:** planner=opus, executor=opus (throwaway HTML prototype, no app code)
- **Outcome:** done
- **Notes:** `.figma-prototype/redesign-v3/player.html`: 4 palettes × 4 type pairings × dark/light, switchable via URL hash (`#p=coral&f=geist&t=dark`, `ui=off` hides the panel). Bundle for claude.ai/design is in `redesign-v3/claude-design-bundle/` (PROMPT.txt, BRIEF.md built from current code, 13 screenshots). The June "Hybrid" lime direction was deliberately dropped at the user's request.
- **Gotcha:** Playwright's bundled browsers aren't installed locally. Use `chromium.launch({ channel: 'chrome' })` with `@playwright/test` for ad-hoc screenshots.

## 2026-10-14 — Dashboard layout exploration (redesign v3)

- **Task:** 4 owner/agent dashboard layouts in the locked v3 direction (Graphite & Coral, Space Grotesk, light)
- **Models:** planner=opus, executor=opus (throwaway HTML prototype, no app code)
- **Outcome:** done
- **Notes:** `.figma-prototype/redesign-v3/dashboard.html` (`#l=table|grid|board|focus&t=light|dark`). Claude Design bundle: `redesign-v3/claude-design-bundle-dashboard/`. Several mock-up features need data that doesn't exist yet: agent-side "new comments since last seen", the activity feed, and "approved this month". These are flagged in BRIEF.md.
- **Gotcha:** a `<span class="thumb">` with `aspect-ratio` collapses unless it's `display:block`. Sticky headers also break Playwright `fullPage` captures.

## 2026-10-14 — Upload-flow design (layout A locked) + archive/deletion/GDPR spec & plan

- **Task:** design upload flow; grill + spec + plan archive, deletion & GDPR erasure
- **Models:** planner=opus, executor=none yet (planning only)
- **Outcome:** partial — spec + phased plan written, awaiting user review before filing issues
- **Notes:** Spec `docs/superpowers/specs/2026-10-14-archive-deletion-gdpr-design.md`, living plan `docs/superpowers/plans/2026-10-14-archive-deletion-gdpr.md` (status board + session log; agents tick boxes). Found 3 upload bugs (agent uploads owned by agent; retry creates empty drafts; every 402 shown as quota) — Phase 1 of the plan.
- **Gotcha (if any):** deleting a video/version currently FAILS — `notifications.video_id/comment_id`, `guest_links.video_version_id`, `videos.active_version_id` have no ON DELETE; and nothing deletes R2 objects or decrements storage. Fixed by plan Phase 2.

## 2026-10-15 — Archive/deletion/GDPR plan approved + Phase 0 tracking filed

- **Task:** plan Phase 0 (docs/superpowers/plans/2026-10-14-archive-deletion-gdpr.md)
- **Models:** planner=opus, executor=sonnet
- **Outcome:** done
- **Notes:** User approved spec + plan. Filed umbrella #143, sub-issues #144–#148, bugs #149–#151. Added S4-UPLOADFIX-001, S4-DELETE-001, S4-ERASE-001, S4-SAVER-001 to tasks/sprint-4.md with Linear RES-200..203 (created via Linear API; the Linear MCP failed to connect this session). Branch `chore/archive-deletion-plan` carries spec, plan and the sprint rows.
- **Gotcha:** `sync-check` returned `? (error)` on a few old tasks on a re-run (transient Linear API errors); the first run showed all 31 in sync.

## 2026-10-16 — Dev password leaked via PR #152; rotated, removed, PR replaced by #153

- **Task:** chore/archive-deletion-plan PR cleanup + dev quick sign-in security fix
- **Models:** planner=opus, executor=opus (small security fix), reviewer=hudo-security-reviewer (sonnet)
- **Outcome:** done
- **Notes:** `chore/archive-deletion-plan` was branched from `chore/unify-dashboard-routes`, so it carried that branch's two unpushed commits (4462eca dashboard route merge, df8cb8a dev quick sign-in). Pushing it published df8cb8a to the PUBLIC repo, including the hardcoded hudo-dev test password; GitGuardian flagged it. Fix: rotated the password on hudo-dev via `scripts/seed-dev.mjs` (new value only in the gitignored `.env.local` as DEV_QUICK_PASSWORD), verified the old password is rejected for all 4 accounts, removed the password from `DevQuickSignIn.tsx` (now only prefills the email) and from the seed (reads the env var, no fallback, never printed, exact hostname allowlist). Commit b0a77cd on `chore/unify-dashboard-routes` (local, not pushed). Force-push to clean #152 was blocked by permissions, so #152 was closed and the plan re-opened as #153 from `chore/archive-deletion-plan-v2` (plan commits only).
- **Gotcha:** branch new work from `origin/main` (`git checkout -b x origin/main`), never from whatever branch you're on: unpushed commits ride along and get published on push.

## 2026-10-16 — Staging seed password leak (GitGuardian Jun 16 incident) rotated; PR #154

- **Task:** security fix, scripts/seed-staging.mjs
- **Models:** planner=opus, executor=opus, reviewer=hudo-security-reviewer (sonnet)
- **Outcome:** done (PR #154 open)
- **Notes:** The seed hardcoded the staging test-account password (public since #94). Rotated all 8 staging test accounts to STAGING_SEED_PASSWORD (in the gitignored .env.staging; the owner keeps a copy in a password manager because `vercel env pull` drops local-only keys). Scanned all staging (9) and dev (11) accounts against both leaked passwords: 0 left. Seed now reads the env var, uses an exact-hostname allowlist, and resets passwords for existing users.
- **Gotcha:** the staging seed's `ensureUser` silently skipped existing users, so "re-run the seed" did NOT rotate anything; the first verification caught it (old password still worked). Always verify a rotation by signing in with the old password, never trust the script's success message.

## 2026-10-16 — Secret-scan guardrails (pre-commit, pre-push foreign-commit check, CI)

- **Task:** chore/secret-guardrails: stop secrets being committed or pushed (follow-up to the two password leaks above)
- **Models:** planner=opus, executor=sonnet
- **Outcome:** done
- **Notes:** `scripts/check-secrets.sh` scans added lines only (`--staged` / `--range A..B`): credential assignments, provider tokens, `.env*` files; masks values; exit 1 on findings, exit 2 if git diff fails (fails closed). Wired into `.husky/pre-commit`, `.husky/pre-push` (secret scan on `origin/main...<sha>` + foreign-commit check, both before `pnpm build`) and the first step of the CI job (`fetch-depth: 0`). Tuned away false positives: bare `sk_live_` in docs/`startsWith('sk_live_')` (live keys now need a 16+ char body), `LINEAR_API_KEY="$LINEAR_API_KEY"` (values starting with `$` are skipped). Replaced the hardcoded `TestPassword123!` in `playwright-notif-seed.mjs` and `upload-test-seed.mjs` with a per-run random value. Tests: `scripts/check-secrets.test.ts`.
- **Gotcha (if any):** `scripts/seed-staging.mjs` on main still hardcodes the staging password until PR #154 merges, so a full-history scan reports exactly that one hit. The scan only sees the net diff of a range, so a secret added then removed within the same push is not caught; `git push --no-verify` skips the local hooks (CI is the backstop).

## 2026-10-16 — S4-UPLOADFIX-001: upload bugs B1–B3 (branch feat/s4-S4-UPLOADFIX-001-upload-bugs)

- **Task:** S4-UPLOADFIX-001 (GitHub #149 B1, #150 B2, #151 B3)
- **Models:** planner=opus, executor=sonnet (worktree), reviewers=hudo-security-reviewer + rls-tenancy-auditor
- **Outcome:** partial (PR open; `/live-smoke-test` on a Preview URL not yet run)
- **Notes:** `performUpload` extracted to `lib/upload-client.ts`; retry reuses the first presign's `videoId` (B2); presign 402/429 messages pass through, quota panel only for a message starting "Storage quota exceeded", 429 shows the Retry-After wait (B3); agent-class roles pick a talent from `lib/talent-roster.ts` and `talentId` is sent, talent never sends it (B1). Both reviews: no blocker. 1169 unit tests green, `pnpm build` green.
- **Gotcha:** the presign route (out of this task's FILES) never checks that an agent-supplied `talentId` is a `talent` member of `agencyId`; the UI picker is not a control. Needs a server-side membership check in a follow-up (security surface). Also `fetchTalentRoster` has no role guard of its own (RLS lets any member read co-members), so callers must gate on `isAgentClassRole`.

## 2026-10-17 — Paper design system: v3 tokens + all components

- **Task:** Port Graphite & Coral v3 tokens into Paper (file "Hudo App", id 01M54FNA831VWNEVWVKAWWCA32) and redraw every components/ React component on top of them.
- **Models:** planner=opus, executor=sonnet (5 domain pages + dashboard pilot), haiku (font/colour bulk fix)
- **Outcome:** done. Its pages are Foundations, Primitives, Dashboard, Shell & Notifications, Player & Versions, Comments, Upload, Guest, and Billing & Settings. There are 82 tokens: colour, spacing, type, radius, breakpoint and container.
- **Notes:** The tokens came from `.figma-prototype/redesign-v3` (PALETTES.coral light). app/globals.css still holds stock shadcn slate. Spacing and type values are the ones the prototype uses; breakpoints are Tailwind defaults. VideoStatusLive and VideoPlayerProvider have no visual output, so each got a note artboard.
- **Gotcha:** Paper Text nodes do NOT inherit font-family or colour from a parent frame. Setting them on the artboard leaves text at system-ui and #000. Set `font-family: var(--font-sans)` and `color: var(--color-text)` on every text element. We had to bulk-fix 196 font and 88 colour nodes.

## 2026-10-17 — Flow 01 (core review loop) mapped in Paper

- **Task:** Map the core review loop + edge cases in Paper "Hudo App" (new page "Flow · Core review loop")
- **Models:** planner=opus, executor=opus (design-only; no code changed)
- **Outcome:** done
- **Notes:** 11-step Agent/System/Talent swimlane + edge-cases table, every claim checked against code. Gaps found: status changes (changes requested / approved) send no notification; nothing sets `in_review`; unread counts never clear (`comment_reads.last_seen_at` never written); email digest is effectively daily (cron `0 0 * * *`); re-upload on an approved video alerts no one and isn't re-reviewed.
- **Gotcha (if any):** `batch_window_minutes` (default 15) does NOT control email timing on Hobby — the notifications cron runs once a day, so "15-minute digest" copy would be false.

## 2026-10-17 — Flow 02 (guest review link) mapped in Paper

- **Task:** Map the guest review link flow + edge cases in Paper "Hudo App" (page "Flow · Guest review link")
- **Models:** planner=opus, executor=opus (design-only; no code changed)
- **Outcome:** done
- **Notes:** 9-step Agent/System/Guest swimlane + 14-row edge-cases table, checked against code. Gaps: guest view_count inflates (every playback-url fetch increments, incl. 15-min refreshes); no alert on guest view; Share button rendered for talent but API is agent-only (403); guest replies render flat (parent_id not selected). Also corrected Flow 01: both players auto-refresh the 15-min signed URL (useSignedUrl / useGuestSignedUrl).
- **Gotcha (if any):** guest links pin `video_version_id` at creation — a later upload is invisible to existing guests, and the links list doesn't show which version a link serves.

## 2026-10-17 — Flow 01/02 open questions decided

- **Task:** Walk Ian through every open question on the Flow 01 (review loop) and Flow 02 (guest link) Paper boards
- **Models:** planner=opus (design-only; no code changed)
- **Outcome:** done — all 14 decided, boards updated to "Decided" cards
- **Notes:** Flow 01: auto In review on first agent open; warn-then-allow approve with open comments; new version on Approved re-opens review; changes requested requires ≥1 open comment; confirm only when leaving Approved; "N open comments on v1" note on v2; talent in 2 agencies = one list + agency label; dropped upload = tab-close warning + part retry + Retry (no resume). Flow 02: guests see NO comments; optional link label (no Hudo email); guests read-only for MVP; expiry presets 24h/3d/7d/Never, default 3d, expired links auto-hide; links show version + "Share v3 instead" nudge; links stop when subscription ends. Also confirmed: uploads have no resume/retry/beforeunload today.
- **Gotcha (if any):** none

## 2026-10-17 23:45 — Guest-link gaps: hide Share for talent; renewals don't count as views

- **Task:** fix/guest-link-share-role-and-view-count, two gaps found mapping Flow 02 (guest review link) in Paper
- **Models:** planner=opus, executor=opus (small, tightly scoped), reviewers=hudo-security-reviewer + general-purpose code review (sonnet)
- **Outcome:** done (PR open)
- **Notes:** (1) The video page mounted `GuestShareButton` for every role, but the guest-links API is `requireAgentRole`, so talent saw a button that always 403'd. `GET /api/videos/:id/versions` now also returns the caller's `role`; `GuestShareButton` now takes a required `role` prop and renders nothing unless `isAgentPlusRole(role)` (null until loaded, so no flash; every future mount is gated too). `AGENT_PLUS_ROLES` moved to the dependency-free `lib/roles.ts` (re-exported from `lib/api-helpers.ts`) so the client gate uses the exact list the API enforces. (2) `GET /api/guest/:token/playback-url` ran `increment_guest_link_view` on every signed-URL fetch, and `GuestPlayer` renews every ~12 min, so one long watch counted several times. Renewals (`fetchUrl(true)`, including its 30 s retry) now send `?renew=1` via `lib/guest-playback.ts`, and the route skips the RPC for them; token checks, the 20/min rate limit and the response shape are unchanged. Decided with Ian: a page reload still counts as a view, and `last_viewed_at` isn't refreshed on renewals (no migration).
- **Review follow-up (automated PR review):** added behavioural tests: the real playback `GET` handler runs against a stubbed PostgREST (`globalThis.fetch`) with an offline R2 presigner (load = +1, renewal = +0, a 2-hour watch counts once, a reload counts again), and `GuestShareButton` is render-tested via `react-dom/server`. Mutation-checked: inverting either guard fails the tests.
- **Gotcha (if any):** `tsx --test '<path with [token]>'` treats the brackets as a glob and silently runs **0 tests**. Run a single bracketed-path test as `pnpm exec tsx '<path>'` (node:test auto-runs). Also, tsx compiles component JSX with the classic runtime, so a render test must `Object.assign(globalThis, { React })` before dynamically importing the component. A helper shared by a `'use client'` component and an API route must live in a pure `lib/*.ts` with no server imports: not exported from `route.ts` (that breaks `next build`) and not in `lib/api-helpers.ts` (it imports `next/server`).

## 2026-10-18 — GitHub issues filed for flow decisions

- **Task:** File issues for the Flow 01/02 decisions + gaps (Ian approved all)
- **Models:** planner=opus (no code changed)
- **Outcome:** done — #159–#167 (decisions), #168–#171 (gaps)
- **Notes:** Each issue has problem, decision, acceptance criteria, code pointers, Paper reference. Flow 01 board corrected: steps 05/10 assumed a status menu on the player, but there is none.
- **Gotcha (if any):** the video page has no status control — agents can only change status via `components/dashboard/BulkStatusUpdate.tsx` on the dashboard table (now #159).

## 2026-10-18 — Linear drift repair + housekeeping review

- **Task:** Reconnect Linear MCP, reconcile Linear/sprint-4 with real state, review the last few days for stale docs
- **Models:** planner=opus, executor=opus (docs/tracker only; no code changed)
- **Outcome:** done
- **Notes:** Linear had S4-DELETE-001/ERASE-001/SAVER-001 (RES-201..203) as Done though nothing is built → set to Todo; S4-UPLOADFIX-001 (RES-200) → In Review, and `tasks/sprint-4.md` STATUS → in_review (PR #156 open, CI green). Removed the stale `linear-server` MCP entry (retired `/sse` endpoint, 404); the user-scoped `linear` server (`/mcp`) works. CLAUDE.md: S4 marker → in progress; "Comment UI never mounted" marked RESOLVED (#95). GitHub issues left untouched.
- **Gotcha (if any):** `orchestrate.js sync-check` "merged into release but not done" matches a task ID anywhere in a main commit message — plan PR #153 (which only adds task rows) false-flags all four Wave 1 tasks. Do NOT run `sync-fix` on that output; it would mark unbuilt tasks done.

## 2026-10-23 — JOURNEY-003 review fixes + JOURNEY-001 owner sign-up

- **Task:** S4-JOURNEY-003 (PR #179) review + fixes; S4-JOURNEY-001 build (PR #180)
- **Models:** planner=opus, executor=sonnet (worktrees), reviewers=hudo-security-reviewer, rls-tenancy-auditor, sonnet code review
- **Outcome:** partial — both PRs pushed and reviewed; merges, GitGuardian triage and migration 0027 apply left to Ian
- **Notes:**
  - **#179:** GitGuardian's 2 hits are a fake test-fixture password from an earlier commit, already replaced at HEAD by a runtime-generated one. It is not used anywhere real, so nothing needs rotating; mark both as false positive.
  - Review found two real bugs in #179, fixed in 443f24c:
    - The orphan-reconcile path ignored the supplied password (pre-hijack risk). It now calls `updateUserById(password, email_confirm)`.
    - A throw after the claim burned the token. It is now wrapped in try/catch with a release.
  - **#180:** the first commit could delete a pending, _unconfirmed_ account via an unauthenticated re-submit. Fixed in 1713568: an existing `public.users` row returns generic success, the delete is guarded by `created_at`, and the 409 now fires only on `agencies_slug_key`.
  - The pgTAP for 0027 is unrun locally (no Docker). The migration is not applied.
  - The Pullfrog/AI Code Review checks fail on every PR because the DeepSeek account is out of credit; this is not a code issue.
- **Gotcha (if any):** Supabase `signUp` with confirmation ON returns an empty-`identities` user only for an already-_confirmed_ email. An _unconfirmed_ email returns the real existing user, so any "delete the auth user on failure" cleanup must prove this request created it.

## 2026-10-23 — JOURNEY-002 team page, #156 conflict, presign talentId gate

- **Task:** S4-JOURNEY-002 (PR #181); unblock S4-UPLOADFIX-001 (PR #156); presign `talentId` membership fix (PR #182)
- **Models:** planner=opus, executor=sonnet (worktrees), reviewers=hudo-security-reviewer, sonnet code review
- **Outcome:** done (PRs open; merges left to Ian)
- **Notes:**
  - **#181:** the Team page plus `InviteForm`. `INVITE_PERMISSIONS` moved to `lib/invite-permissions.ts`, because a route module can't export constants. Both reviews: merge.
  - **#156:** merged `origin/main` into the branch (no force-push). The only conflict was in SESSIONNOTES.
  - **#182:** the presign route trusted an agent-supplied `talentId` (pre-existing on main; #156 is the first UI that sends it). It now checks for a talent membership in `agencyId`, and returns 400 on a malformed or non-member id. It has behavioural tests that call the real handler. Merge before #156.
  - JOURNEY-001's CI RLS job applied 0027 and its pgTAP passed.
  - **Held back:** LAUNCH-001 (it edits the register page, which conflicts with #180) and DELETE-001 (the archive plan orders Phase 1 #156 first).
- **Gotcha (if any):** a route handler can get behavioural tests without `mock.module`. Stub global `fetch` for Supabase and Upstash, and wrap the call in `requestAsyncStorage.run` so `cookies()` works. See the #180 and #182 route tests. Prefer this over regex-on-source tests for auth gates. Also, in zsh `"$B:lib/x"` applies the `:l` lowercase modifier; write `"${B}:lib/x"`.

## 2026-10-23 02:14 — Migration 0027 applied to hudo-dev + hudo-staging (psql via pooler)

- **Task:** apply `0027_create_agency_with_owner` (S4-JOURNEY-001) to the live projects
- **Models:** planner=opus
- **Outcome:** done (tracking superseded by the repair entry below)
- **Notes:** applied with psql through the IPv4 session pooler, in one transaction per DB (`\i` the file, then insert the tracking row with the file contents as `statements`), followed by `NOTIFY pgrst, 'reload schema'`. Tracked as name `0027_create_agency_with_owner` under MCP-style timestamp versions: dev `20261023021347`, staging `20261023021359`. Verified on both: SECURITY DEFINER, `search_path=''`, EXECUTE for service_role only.
- **Gotcha (if any):** the direct host `db.<ref>.supabase.co` is IPv6-only (ECONNREFUSED here). Use `aws-1-eu-west-2.pooler.supabase.com:5432` with user `postgres.<ref>`; `aws-0-…` returns "tenant not found". Percent-encode the password.

## 2026-10-23 — Migration-tracking repair (`db push` usable) + per-migration effect probe

- **Task:** chore/migration-tracking-repair. Make `schema_migrations` on dev and staging track the repo versions `0001`… so `supabase db push` works
- **Models:** planner=opus, executor=sonnet (`scripts/db-push.sh` + test)
- **Outcome:** done on both hudo-dev and hudo-staging (hudo-prod untouched).
- **Notes:**
  - A read-only effect probe of all 24 files (on both DBs) showed that **0004, 0006, 0008 and 0010 were never applied on either DB**, despite the 2026-06-16 "functionally complete" claim. Staging also lacks 0013's two `guest_links` indexes. Everything else is present, and dev matches staging apart from whitespace in function bodies.
  - 0015's `REVOKE ALL … FROM PUBLIC` leaves `anon` and `authenticated` able to EXECUTE `increment_guest_link_view` (Supabase grants them directly). Separate follow-up.
  - Plan (Ian's choice b): repair the verified versions with `migration repair`, apply 0006/0008/0010 (+0013 on staging), and decide 0004 separately. 0004's `deleted_at IS NULL` on `comments_select` likely stops Realtime from delivering soft-delete UPDATEs to other viewers, but CI's pgTAP asserts that filter (`tests/rls/comments.test.sql`).
  - The process now goes through `scripts/db-push.sh`. MCP `apply_migration` is banned in the skill, the hook text and CLAUDE.md.
  - **Repair, per DB (same steps on each):**
    1. Back up into `supabase_migrations.schema_migrations_backup_20261023` (18 rows each).
    2. `migration repair --status reverted` the 18 MCP timestamp rows.
    3. `migration repair --status applied` 0001–0005, 0007, 0009, 0011, 0012, 0014–0023 and 0027, plus 0013 on dev only.
    4. `sh scripts/db-push.sh <env> --include-all`. On dev this applied 0006/0008/0010; on staging it applied 0006/0008/0010/0013. The dry-run listed exactly those files first.
    5. `NOTIFY pgrst, 'reload schema'`.
  - **0004 is marked applied but was not run on either DB** (Ian approved). Follow-up is GitHub #187. The 0015 grants follow-up is #186.
  - **Verified:** on both DBs, `--list` shows local = remote for all 24 files and `--dry-run` reports "Remote database is up to date". The staging re-probe is identical to dev's, including the policy, function, column and index fingerprints.
  - **PR #185 bot review:** both "AI Code Review" and pullfrog failed with DeepSeek `402 Insufficient Balance`. With no review comment to act on, the bounded `pr-fix` loop was skipped. The required checks (GitGuardian; Lint, Type-check, Build; RLS) are green.
  - **Not done:** the live smoke test on staging (new-version upload for 0006, reply-to-a-reply rejection for 0008).
- **Gotcha (if any):** "untracked but idempotent ⇒ effectively applied" was false for 4 of 7 untracked files. Probe each migration's effect before `migration repair --status applied`. Second gotcha: `.claude/settings.local.json` Bash allow-rules only match the _start_ of a command. Run each DB step as one plain command, with no `cd … &&` or `$(…)` prefix and with absolute env-file paths, or it prompts every time.

## 2026-10-23 18:10 — Handoff step 4: sync-check false positives (+ 2026-10-23 Linear tidy, logged late)

- **Task:** handoff step 4 (`docs/superpowers/plans/2026-10-23-s4-next-steps-handoff.md` on `chore/handoff-s4-next-steps`). Built on `claude/exciting-goldberg-9o5u0s`, not `chore/sync-check-false-positives`, because this cloud session can only push its designated branch.
- **Models:** planner=opus, executor=sonnet; review by opus. `orchestrate.js` is tooling, not a security surface. No bot review: the DeepSeek checks are still out of credit (402), so the `pr-fix` loop is skipped.
- **Outcome:** done (PR open; merge left to Ian)
- **Notes:**
  - **Root cause:** `detectGitDrift`'s fallback (`git log <release> -F --grep=<ID>`) matched IDs in commit _bodies_. Plan commit `6b1f049` flagged S4-DELETE-001, ERASE-001 and SAVER-001. S1's `77c58d9` (and `91b02f8`, `064f7b9`) flagged S4-LAUNCH-004.
  - **Why it mattered:** `.github/workflows/linear-sync-check.yml` runs `sync-fix` at 08:00 UTC whenever sync-check reports drift. `markTaskDone` set those four to **Done in Linear** every morning, undoing manual tidies. The markdown flip was never committed, because the runner doesn't push.
  - **Fix 1:** the fallback now only counts the ID in a commit _subject_, and ignores `chore` subjects. `4cd81b6 chore(s3): add audit task rows (S3-SEC-005/006)` would have flagged SEC-005 the same way.
  - **Checked against all 45 tasks on main:** no not_started task matches. 34 of 39 done tasks still match (done tasks aren't candidates anyway).
  - **Fix 2:** `sync-check` now queries `not_started` tasks too. One counts as drifted only when Linear says **Done**. `sync-fix` pushes it back to **Backlog**: `update-linear-task.sh` gained the Backlog state, which it resolves by name.
  - **Merged tasks:** `sync-fix` no longer pushes a status for a task that git shows merged. The git loop promotes it to done straight after.
  - **Review catch:** the first draft also flagged `not_started` + In Progress/In Review. That would have reset every in-flight task to Backlog daily, because `linear-update.yml` moves Linear on feature-branch push and PR open while main's markdown still says `not_started`. It is now limited to Done.
  - **Tests:** new `orchestrate.test.ts` covers the subject rule, `detectGitDrift` against a temp git repo, and the Linear rule. Full `pnpm test`: 1251 pass. `node orchestrate.js status` output is byte-identical before and after.
  - **After merge:** the next daily run (or `sync-check` with a Linear key) should show the four as `✗ DRIFTED` (Linear Done), and `sync-fix` should move them to Backlog. Verify from a machine with `LINEAR_API_KEY`.
  - **Linear tidy of 2026-10-23 (from the handoff; not logged at the time):**
    - RES-201, 202 and 203 were set back to Backlog.
    - RES-74–78 and RES-80 were renamed `[dup of …]` and set to Duplicate.
    - RES-79 (S4-LAUNCH-003) moved to Backlog with no project, as post-alpha work.
    - Project statuses were corrected, and not-started tasks sit in Backlog.
    - The daily cron probably re-marked the four false positives Done since then; Fix 2 undoes that.
- **Gotcha (if any):** on `main`, an in-flight task's markdown is usually still `not_started`, because the `review` bump lives on the feature branch, while Linear says In Progress or In Review. Any markdown-vs-Linear rule for `not_started` must allow that.

## 2026-10-23 20:00 — Open-redirect fix (sign-in + email callback); #189 merged; step 3 specs filed

- **Task:** fix the open redirect noted in PR #188 (`safeRedirect`); handoff step 3 (spec the S4 gate gaps)
- **Models:** planner=opus, executor=sonnet; security review=hudo-security-reviewer
- **Outcome:** partial. The fix is done: the security review found it fit to merge, and PR #193 waits on Ian's merge. The step 3 GitHub issues are filed; the sprint rows and Linear issues are not done yet.
- **Notes:**
  - **#189 (sync-check fix)** was squash-merged as `6000ff1` on Ian's go-ahead. Its branch was restarted from `origin/main` for this work.
  - **The open redirect was in two places:**
    - `safeRedirect` (sign-in, `window.location.href`) accepted `/\evil.com`.
    - `app/auth/callback/route.ts` had its own guard that blocked `/\` but not control characters. `searchParams.get` decodes `%09`/`%0A`, and the URL parser strips them, so `?next=/%09/evil.com` led to `new URL(next, origin)` = `https://evil.com`, an open redirect after email confirmation or recovery.
  - **Fix:** one hardened `safeRedirect(target, fallback = '/videos')`.
    - It rejects `//`, backslashes, whitespace and C0/DEL control characters.
    - It then requires the WHATWG-parsed origin to equal the base, and the parsed pathname not to start with `//`.
    - It returns the **raw** target: `/..//evil.com` normalises to `//evil.com`, so returning the normalised URL would itself be an open redirect.
    - The callback now uses `safeRedirect(next, '/')`.
  - **Tests:** 48 redirect tests (signin `safeRedirect` cases plus a new behavioural `app/auth/callback/route.test.ts` with Supabase stubbed at `fetch`). 17 of them fail against the old code. The full suite has 1286 passing.
  - **Container restart mid-run:** the Sonnet executor's edits survived, but its final report and validation were lost, so Opus re-ran all the checks.
  - **Step 3:** Ian accepted all of round 1 (Q1–Q9) and all of round 2 (resolve agent+ only; current edit/delete rules; nested reply mapped to 400; no notification for agent new-version uploads).
    - Filed #190 (new version upload), #191 (comment actions) and #192 (talent resubmit), and recorded option (b) plus its trade-off on #187.
    - The sprint rows `S4-REVIEW-001`–`004` are drafted but not committed. They need their own branch, and this session can only push one.
    - Their Linear issues can't be created here: there's no `LINEAR_API_KEY` and the Linear connector failed to connect.
  - **Security review:** no blocker, high or medium issue in the diff. A fuzz run (every Unicode scalar in four positions, behind 12 path prefixes, resolved against two bases; about 45.6M accepted values) found 0 cross-origin results.
    - Lows L1 (wording around the `/..//` check, which is defence in depth) and L2 (note that the result must never be percent-decoded again) are fixed in the follow-up commit.
    - The medium, already on main: `/auth/callback` has no Upstash rate limiter. It's queued as a separate task card.
- **Gotcha (if any):** a redirect guard that checks string prefixes (`startsWith('/') && !startsWith('//')`) is bypassable. Browsers treat `\` as `/` and drop tab/CR/LF, and `searchParams.get` decodes `%09` first. Validate with `new URL(t, base).origin` and return the raw target, never the normalised one.

## 2026-10-23 20:25 — #193 merged; S4-REVIEW-001–004 sprint rows (handoff step 3)

- **Task:** handoff step 3, adding the sprint rows for the gate gaps Ian specced on 2026-10-23
- **Models:** planner=opus (rows written by opus from the agreed specs; no code)
- **Outcome:** partial. The rows are in a PR. Their Linear issues aren't created yet, because this session has no Linear access.
- **Notes:**
  - **#193 (open-redirect fix)** was squash-merged as `3107320` on Ian's go-ahead once the required checks were green. The DeepSeek bots fail on every PR (402).
  - **Ian approved a second branch,** `chore/s4-review-rows`, cut from `origin/main`.
  - **New rows in `tasks/sprint-4.md`:**
    - `S4-REVIEW-001`: new version upload (#190)
    - `S4-REVIEW-002`: comment actions (#191)
    - `S4-REVIEW-003`: talent resubmit (#192), blocked by 001
    - `S4-REVIEW-004`: forward migration for #187 option (b)
  - **Dependencies extended:** `S4-ACCESS-001` now waits for REVIEW-001–003 (its note already says it runs after UI changes). `S4-LAUNCH-002` now waits for REVIEW-002, because its smoke flow covers "comment and resolve".
  - **Linear:** this session has no `LINEAR_API_KEY` and the Linear connector failed to connect, so the four issues still need creating, each title starting with its exact task ID. Until then, `sync-check` shows `⚠ ERROR` for them (Failure Log, 2026-06-16 Linear entry).
- **Gotcha (if any):** a cloud session can push only its designated branch unless the user OKs another. When one PR is already open on it, ask early for a second branch rather than queueing unrelated work behind the merge.

## 2026-10-23 20:44 — Rate limit on `/auth/callback` (follow-up from the #193 security review)

- **Task:** add the Upstash limiter that `/auth/callback` was missing. It was the only auth route without one. The `hudo-security-reviewer` flagged it as a medium on #193.
- **Models:** planner=opus, executor=sonnet; security review=hudo-security-reviewer
- **Outcome:** done; PR #195. It was first stacked on #193's head, because #193 adds the test file, then rebased onto `main` after #193 merged.
- **Notes:**
  - **Limit:** `auth:callback:ip:<ip>`, 10 per 15 minutes (`AUTH_RATE_WINDOW`). It uses `checkRateLimit(…, 'fail-closed')`, the same as reset-password and invitations, and runs first, before the code is read or exchanged.
  - **Choice of response:** a plain 429 + `Retry-After`, not a redirect to `/auth/signin?error=rate_limited`. `Retry-After` on a 3xx means "wait before following the redirect", and browsers ignore it. The sign-in page also renders no `?error=` param, not even the existing `error=auth`. A redirect would therefore land the user on a bare form with no reason given.
  - **Redis outage:** fail-closed, as the policy in `lib/api-helpers.ts` sets for unauthenticated auth routes. The result is a 503 + `Retry-After: 30`.
  - **Tests:** 6 new cases in `app/auth/callback/route.test.ts`: under the limit (keyed by IP), keyed by the rightmost `x-forwarded-for`, exactly at the limit (still allowed), over the limit (429, code not spent), Upstash down (503, code not spent), and a request with no code. Without the route change, the 5 that need the limiter fail, and the 15 existing cases still pass. The full suite has 1291 passing before the boundary case was added; format, type-check, lint and build are clean.
  - **Security review:** no blocker, high or medium issue. The reviewer mutation-tested the limiter: moving it after the exchange, making it fail-open, changing the window, making the key global, and removing it were all caught.
    - Lows fixed: L1, the 429 text said "try the link again", but the PKCE code may expire during the 15-minute wait, so it now also says "or request a new one". L2, changing the limit from 10 to 3 went uncaught, so an at-the-limit case now pins it.
    - Lows accepted: L3, code-less requests are counted too, the same as reset-password and invitations. L4, completing confirmation and recovery now also depends on Upstash, which is the fail-closed policy.
    - Pre-existing, for the backlog: `lib/redis.ts` runs INCR and EXPIRE as two calls. If EXPIRE fails after the first INCR, the key has no TTL and that IP stays blocked on every limited route.
- **Gotcha (if any):** to stub an Upstash outage in a unit test, return a non-2xx response from the fake Upstash endpoint; don't make `fetch` throw. The SDK throws at once on a non-2xx, but it retries a thrown `fetch` 5 times with exponential backoff (about 4 s per test). It also sends even a single `INCR` as a pipeline (`[["incr", key]]`), so stubs must handle both shapes.

## 2026-10-23 20:55 — S4-REVIEW-004: migration 0029 keeps soft-deleted comments visible to members (#187 option b)

- **Task:** S4-REVIEW-004 (branch `feat/s4-S4-REVIEW-004-comments-select`, built in its own worktree in parallel with S4-REVIEW-002)
- **Models:** planner=opus, executor=sonnet; RLS audit=rls-tenancy-auditor
- **Outcome:** partial. The PR is open; applying 0029 to hudo-dev and hudo-staging is left to Ian (no DB credentials in the cloud session).
- **Notes:**
  - **What `0029_comments_select_keep_soft_deleted.sql` does:** recreates `comments_select` with the exact 0002 `USING` clause (no `deleted_at IS NULL`). That's what live has, because 0004 was never applied there. 0010 doesn't touch the SELECT policy; it only mentions it in a comment.
  - **pgTAP Test 13** now checks that a same-agency member (Clara) sees the soft-deleted comment and an other-agency member (Diana) doesn't. Plan is 15. Diana runs first, so Test 14 still runs as Clara.
  - **No local pgTAP run** (no supabase CLI, Docker daemon unreachable). The executor checked the policy shape and visibility in a scratch Postgres 16 instead; CI's RLS job runs the real file.
  - **Docs still describe the RLS filter:** `.claude/agents/rls-tenancy-auditor.md` item 4, `docs/Hudo App 2026/tables/comments.md` and `ADR-005-soft-delete-only.md`. They're outside this task's FILES; follow-up task suggested.
  - **Apply:** `sh scripts/db-push.sh local --dry-run --include-all`, then `staging`. The dry-run should list only 0029. It doesn't change live's policy; it only aligns the tracked history.
- **Gotcha (if any):** with no RLS `deleted_at` filter on `comments`, app code is the only thing hiding soft-deleted comments. Every new read of `comments` must filter `deleted_at` itself.

## 2026-10-23 21:40 — S4-REVIEW-002: comment actions (reply, resolve, edit, delete)

- **Task:** S4-REVIEW-002 (#191), branch `feat/s4-S4-REVIEW-002-comment-actions`, built in its own worktree in parallel with S4-REVIEW-004
- **Models:** planner=opus, executor=sonnet; reviews=hudo-security-reviewer (fit to merge) + sonnet code review (simplify included)
- **Outcome:** partial. The PR is open. The live Preview check (resolve as agent, reply as talent, reply-to-reply 400) still needs `STAGING_SEED_PASSWORD`.
- **Notes:**
  - **What was built:**
    - Per-comment actions, gated by `getCommentPermissions`: Reply on top-level comments, Resolve for agent+, Edit for the author, Delete for the author or agent+.
    - The viewer's role comes from a client `memberships` read under RLS, as the upload page does.
    - A "Comment deleted" placeholder when a deleted comment has replies.
    - The empty state follows what's actually visible.
    - The POST route returns 400 "Replies can only be one level deep". The 23514 backstop only applies to replies, and logs.
  - **Security review: fit to merge.** Its two lows are fixed: a stale Realtime UPDATE can no longer resurrect a deleted comment, and the backstop now logs.
  - **Code review fixes:**
    - Space on a focused button no longer toggles playback (`usePlayerShortcuts`).
    - Optimistic resolve and edit only own their fields, and roll back only if those fields are untouched, so concurrent Realtime updates aren't clobbered.
    - A 404 on PATCH or DELETE marks the comment deleted.
    - Focus is kept after save, delete and reply.
    - Regex-on-source tests were replaced by pure extractions (`runCommentDelete`, `editKeyAction`, `resolveCommentTarget`, `itemReducer`).
    - `buildThreads` owns visibility.
  - **Decisions:** resolve stays allowed on replies (resolved state only feeds the per-comment PDF status). Timeline markers show top-level comments only.
  - **FILES deviation:** `page.tsx` (role wiring), `hooks/usePlayerShortcuts.ts` (Space fix) and the new `components/comments/*` helpers.
  - **Worker restart:** a restart killed one full-suite run mid-way (exit 137). The worktrees survived, and the re-run is green (1443).
- **Gotcha (if any):** `GET /comments` omits soft-deleted parents, so a reload orphans their replies; `buildThreads` rebuilds a placeholder parent client-side. Two more:
  - `tsx --test` can't take explicit bracketed paths (`[videoId]`); run those files with `npx tsx "<path>"`.
  - Rendering components in Node tests needs `globalThis.React = React`, because tsx compiles JSX to classic `React.createElement`.

## 2026-10-23 22:30 — S4-REVIEW-001 new-version upload (built; live check pending)

- **Task:** S4-REVIEW-001 (GitHub #190)
- **Models:** planner=opus, executor=sonnet
- **Outcome:** partial. The code, tests and build are done, in a draft PR. The live Preview check of a v2 upload, as talent and as agent, is still to do.
- **Notes:**
  - **Video page:** an "Upload new version" link to `/upload?videoId=<id>`. It shows only once the versions endpoint has returned 200, which happens only for the owning talent or a non-talent member. Guests never load this page.
  - **Upload page, version mode:**
    - It reads the `searchParams` prop, not `useSearchParams`, which needs a Suspense boundary at build time.
    - It looks up the title and `agency_id` with an RLS-scoped query. On a miss it falls back to the membership agency, so presign returns its 404/403.
    - There is no talent picker and no `talentId` in this mode.
    - `draftVideoIdRef` is seeded with the target and reset to it, so no path creates a new video.
    - It skips MetadataForm and redirects to `/videos/<id>`. VersionSelector auto-selects the newest version there.
  - **Added a `beforeunload` warning while uploading.** The spec assumed the upload page already had one; it didn't.
  - No API route changed. The status flip and notification for talent uploads stay server-side, as before.
  - Other sessions are building REVIEW-002 (#197), REVIEW-004 (#196) and the callback rate limit (#195) in parallel.
  - Linear sync failed: there's no `LINEAR_API_KEY` in the cloud. Run `sync-fix` locally.
  - The DeepSeek review bots are still out of credit, so the pr-fix loop was skipped. Not a security surface (UI only), so no hudo-security-reviewer run. Opus reviewed the diff.
- **Gotcha (if any):** `orchestrate.js start` checks out the task's `feat/…` branch. In a cloud session tied to one designated branch, switch back before committing.

## 2026-10-24 04:30 — comments_select follows video visibility; un-delete blocked (migration 0030)

- **Task:** follow-up from the #196 audit of migration 0029 (comments video-scope; number 0030 noted in `tasks/sprint-4.md`)
- **Models:** planner=opus, executor=sonnet
- **Outcome:** partial. Code, tests and local pgTAP are done. Applying 0029/0030 to hudo-dev and hudo-staging is left to Ian (no DB credentials in the cloud session): `sh scripts/db-push.sh local --dry-run --include-all`, then `staging`. The dry-run should list 0029 (if #196 isn't applied yet) and 0030.
- **Notes:**
  - **What `0030_comments_select_video_scope.sql` does:**
    - Recreates `comments_select` with two branches: agent+ (`owner`/`admin_agent`/`agent`) reads every comment in their agencies; any other member (talent) reads only comments on versions of videos with `videos.talent_id = auth.uid()`. That matches `videos_select_talent` and `video_versions_select`. Still no `deleted_at` filter (#187), so soft-deleted rows stay visible to whoever can see the video.
    - Adds the `prevent_comment_undelete` BEFORE UPDATE trigger: `deleted_at` non-null to null raises 23514 'Soft-deleted comments cannot be restored'. Without it, `comments_update_own` / `comments_update_agents` let a client undo a soft delete. That was already possible on live since 0002; only databases carrying the never-applied 0004 filter blocked it.
  - **`tests/rls/comments.test.sql`:** plan 15 to 23. Adds a second talent (Cora) with her own video and a live plus a soft-deleted comment. New assertions cover talent isolation (Clara can't see Cora's live or soft-deleted comment; Cora sees only her 2), agent visibility of soft-deleted rows, both un-delete attempts (talent and agent) and a forward direct soft delete still working. Tests are now numbered one per assertion.
  - **Test 11 (old numbering) restructured:** it un-deleted C2 as superuser to set up the resolve test. The trigger fires for every role, so that line now fails. Charlie resolves Clara's live comment `c0de0003-...-0099` (Clara's own video) instead. Old Test 13 no longer re-soft-deletes C2 (it stays deleted since Test 8).
  - **Guard test `lib/comments-read-guard.test.ts`:** scans `app/`, `lib/`, `hooks/` for `.from('comments')` read chains and fails unless each has `.is('deleted_at', null)` or selects `deleted_at`. 7 read chains and 3 write chains on the current tree, all fine. Not an RLS substitute: the API routes read through the service-role client, so app code is the only filter there (the dashboard `comments` embeds use the session client and filter `comments.deleted_at` themselves).
  - **Local pgTAP (no supabase CLI):** throwaway PG16 cluster with a minimal Supabase scaffold, all migrations in order (26 with 0030, 25 without), then every file in `tests/rls/`. Baseline (no 0030, original test): 15 files, 124 tests, green. With 0030 and the new test: 15 files, 132 tests, green. The new test against the baseline schema fails exactly the 7 talent-isolation and un-delete assertions.
  - **Not changed here:** `comments_insert` (write path). Aligning it with `comments_select` is a follow-up candidate.
- **Gotcha (if any):** the un-delete trigger fires for every role, superuser and service_role included, so test fixtures and data repairs can't reset `deleted_at` to NULL. If it's ever genuinely needed, disable the trigger explicitly as postgres (`ALTER TABLE comments DISABLE TRIGGER prevent_comment_undelete`) and re-enable it.

## 2026-10-24 — S4-JOURNEY-004: middleware moved to project root (PR #188, awaiting live walk + merge)

- **Task:** S4-JOURNEY-004 (RES-221). Also landed PR #185 (merge commit, Ian approved) as handoff step 1.
- **Models:** planner=opus, executor=sonnet (worktree agent), reviews=hudo-security-reviewer + sonnet code reviewer + 4-angle simplify
- **Outcome:** partial. PR #188 is open, CI green, task `in_review` (sprint file + Linear). The signed-out live checks passed; the signed-in role walk has not run yet.
- **Notes:**
  - `git mv app/middleware.ts middleware.ts`. `next build` now lists `ƒ Middleware 157 kB`, which is the proof Next loads it. `/terms`, `/privacy`, `/dpa` and `/offline` were pre-added to `PUBLIC_PATHS` (Ian's call), so LAUNCH-001 and PWA-001 don't touch middleware.
  - Review fixes:
    - Session cookies refreshed by `getUser()` are now copied onto redirect and 403 responses. Before, rotated refresh tokens were dropped.
    - `?redirect=` keeps the query string.
    - The role rule is a pure `isForbidden()`.
  - **Preview signed-out checks (passed):**
    - `/`, `/dashboard`, `/talent` and `/videos/abc?t=30` return 307 to `/auth/signin?redirect=…` with the query kept.
    - `/auth/signin`, `/auth/register` and `/guest/invalid` return 200.
    - A bad guest token returns 307 to `/guest/invalid`, not sign-in.
    - `POST /api/webhooks/stripe` returns 400 from the app.
    - No Vercel deployment protection sits in front of the branch Preview.
  - **Cron returns 500 "Server misconfigured" on Preview:** `CRON_SECRET` isn't set in the Vercel Preview env. The route is reached (not redirected), so it's not this PR.
  - **Signed-in walk still to do:** `scripts/walk-preview-roles.mjs` on `chore/handoff-s4-next-steps` covers owner, agent, talent and a guest link. Staging has no admin_agent seed user, and a fresh owner sign-up (the #175 loop) needs a new staging user. Both are waiting on Ian.
  - **Pre-existing open redirect found:** `safeRedirect` (`lib/auth-validation.ts:17`) accepts `/\evil.com`. `app/auth/callback/route.ts` already blocks it. Separate fix pending Ian's OK.
  - DeepSeek bot reviews still fail with 402, so the pr-fix loop was skipped.
- **Gotcha (if any):** a matcher exclusion by file extension (`.*\.(png|js|…)$`) lets page paths like `/talent/x.png` skip the auth middleware entirely. Exclude static files by name.

## 2026-10-30 — PR triage: 4 merged, #188 conflict resolved

- **Task:** audit all 13 open PRs for merge readiness; merge the ready ones; unblock #188 (S4-JOURNEY-004)
- **Models:** planner=opus; PR audit=sonnet (read-only)
- **Outcome:** partial. Four PRs merged; #188 is conflict-free and waiting on CI and its signed-in role walk.
- **Notes:**
  - **CI:** real CI was green on all 13 PRs. The only red checks were "AI Code Review" and pullfrog, which still fail on DeepSeek `402 Insufficient Balance`. No PR has a Claude Approvals check.
  - **Merged (squash, Ian approved):** #173 (CSP export), #157 (forgot-password link), #177 (Sprint 5 backlog), #196 (0029, S4-REVIEW-004).
  - **0029 is not applied yet.** Run `sh scripts/db-push.sh local --dry-run`, then `local`, then the same for `staging`.
  - **#188:** merged main in. The only conflict was SESSIONNOTES.md, where both sides had appended entries; both are kept, in date order. I confirmed `/auth/forgot-password` (linked from #157) is in the root middleware's public paths. Format, type-check, lint, 1303/1303 unit tests and build all pass.
  - **Merge order for the rest:**
    - #199 (0030) is stacked on #196, so it is next in the comments chain; #201 (docs) follows it.
    - #197, #198 and #158 all edit `app/(dashboard)/videos/[id]/page.tsx` and its test, so the second and third of them to merge will conflict.
    - #175 needs one doc fix: row F25 should read `#143, #144–#148`.
- **Gotcha (if any):** nearly every PR appends to SESSIONNOTES.md at the same spot, so every merge after the first conflicts there. Resolve by keeping both sides in timestamp order.

## 2026-10-30 10:00 — S4-DELETE-001: delete path foundation (0024 queue + cascades, 0025 purge functions, drainer, cron)

- **Task:** S4-DELETE-001 (#144), branch `feat/s4-S4-DELETE-001-delete-path`, draft PR
- **Models:** planner=opus, executor=sonnet; reviews=sonnet code reviewer + hudo-security-reviewer + rls-tenancy-auditor
- **Outcome:** partial. Code, tests and docs are done and the PR is open. Still to do: apply 0024/0025 to hudo-dev and hudo-staging, and the Task 2.4 Step 7 live check.
- **Notes:**
  - **FK audit:** only four FKs blocked a purge. Checked against `pg_constraint` on a scratch DB with every migration applied.
    - `notifications_video_id_fkey`, `notifications_comment_id_fkey` and `guest_links_video_version_id_fkey` went from NO ACTION to CASCADE.
    - `videos_active_version_id_fkey` went from NO ACTION to SET NULL.
    - Every other FK onto agencies, videos and video_versions was already CASCADE.
    - `comments.parent_id` stays NO ACTION. The cascade removes parent and reply in one statement, so it is never violated (tested).
  - **Reviews: no blocker or high.** Fixed in `8cfa948`:
    - **Drainer treated any 404 as "already gone".** `NoSuchBucket` is a 404 too, so a misconfigured bucket would have silently marked every row done. Now only `NoSuchKey`/`NotFound` count.
    - **A prefix slower than `maxDuration` looped forever.** It never reached `maxAttempts`. The fix claims `attempts` before each R2 call and gives each run a 45 s budget.
    - **Unchecked update errors.** Every bookkeeping update is now checked. A Sentry alert fires every run while any row is parked, because parked erasure rows mean personal data is still in R2.
    - **`purge_video_version` lock order.** It locks the version, then the video, the reverse of `purge_video`, so the two could deadlock. It also had a race on the active-version check. It now takes the video lock first.
    - **Shared or foreign keys.** `/upload/complete` has no idempotency guard, so a replay gives two versions one `r2_key`. `purge_video_version` now queues a key only if it is inside the video's own prefix and not shared with another version or the thumbnail. A `storage_deletions_key_shape` CHECK backs that up.
    - **Schedule.** Purge moved to `0 1 * * *`, before `storage-reconcile` at 02:00. The purge lowers the counter at once, so a purge after reconcile caused a false drift alert every night.
  - **Not fixed here (follow-up):** an `/upload/complete` running at the same time as a purge leaves the counter too high. `increment_storage_usage` runs in its own transaction after `create_video_version`, and reconcile only alerts, so nothing corrects it. This predates the PR, so it is a separate task.
  - **Validation:**
    - **Real pgTAP 1.3.5:** all 17 `tests/rls` files pass on a scratch Postgres 16 with a Supabase stub, including `purge_functions` 33/33 and `storage_deletions` 9/9. pgTAP is plain SQL, so it loads from the source tarball (`sed` on `sql/pgtap.sql.in`) without `make`.
    - **Unit:** 1317/1317.
    - **Format, type-check, lint and build:** all clean.
  - **Apply:** 0027 and 0029 are already applied, so 0024/0025 need `--include-all`. Run `sh scripts/db-push.sh local --dry-run --include-all`; it should list 0024, 0025 and 0029 if 0029 isn't applied yet. Then the same for `staging`.
- **Gotcha (if any):** `/tmp/claude-0` is root-owned mode 700, so a postgres-owned cluster can't live in the scratchpad. Use `/var/tmp`. To run real pgTAP without a package, generate it: `sed -e 's,MODULE_PATHNAME,$libdir/pgtap,g' -e 's,__OS__,linux,g' -e 's,__VERSION__,1.3,g' sql/pgtap.sql.in > pgtap.sql`, then `psql -f pgtap.sql`.

## 2026-11-21 00:30 — Sprint 4 wave: 6 tasks merged, 4 duplicate/old PRs closed or merged

- **Task:** "do what's next and keep going": the unblocked S4 tasks plus the open PR backlog
- **Models:** planner=opus; executors=sonnet (ERASE, SAVER, PWA, LAUNCH-004) and haiku (LAUNCH-001) in parallel worktrees; reviewers: hudo-security-reviewer (ERASE, PWA), rls-tenancy-auditor (SAVER), and a sonnet code reviewer (ERASE, LAUNCH-001, LAUNCH-004)
- **Outcome:** partial. Sprint 4 is at 14/19. Every task that could be built in this container is merged.
- **Notes:**
  - **Merged:**
    - #175 (flow inventory), #203 (S4-DELETE-001), #195 (callback rate limit) and #209 (tracker);
    - #197 (S4-REVIEW-002) and #158 (guest-link fixes);
    - #210 (S4-SAVER-001), #211 (S4-PWA-001), #212 (S4-ERASE-001), #213 (S4-LAUNCH-004) and #214 (S4-LAUNCH-001).
  - **Review findings fixed before merge:**
    - **SAVER (high):** `purge_empty_drafts` picked its candidates with no lock, so an upload completing at the same moment could lose its new version. Fixed with `FOR UPDATE SKIP LOCKED` plus a recheck on each row, a cap of 500 per run, and an exception block per row.
    - **ERASE (medium, high in the code review):** a scoped removal deleted the membership before erasing the account, so a failed erasure couldn't be retried by the agency. Now the code counts the other memberships first and deletes nothing until it knows. Also added: a purge of agencies where only videos remain, no raw error text in Sentry, and behavioural route tests.
    - **LAUNCH-001 (high):** the pages disagreed with the DPA modal owners accept, and the modal linked a dead URL. The pages now name "Resolve Labs Ltd" (to confirm) and the modal links `/dpa#sub-processors`.
    - **LAUNCH-004 (medium):** the checklist had no defined agency for owners of several. It now covers every owned agency and shows the first incomplete one.
    - **PWA (lows only):** the cache no longer stores redirected or 206 responses, and tests drive the real fetch handler.
  - **Merge conflict on #158 vs #197:** both had added a source for the viewer's role on the video page (the versions response, and a `memberships` query). The versions response is now the only source, because two lookups would race on the same state.
  - **Duplicates:** another session built S4-PWA-001 (#205) and S4-LAUNCH-001 (#206), and marked S4-JOURNEY-004 done (#204), in parallel with this one. Ian chose the reviewed versions, so those three are closed with notes.
  - **Drafts:** #198, #199, #201 and #202 are updated from main and merge cleanly, but are left as drafts. #199 (0030) passes all 17 RLS files under real pgTAP.
  - **Still for a human:**
    - apply migrations 0024, 0025, 0026, 0029 and 0030 to dev and staging with `db-push.sh --include-all`;
    - apply the R2 multipart-abort lifecycle rule (dev, staging, and prod before launch);
    - confirm the legal entity name and do the legal review;
    - supply brand icons and test PWA installs on real phones;
    - run the live Preview checks (Preview is now behind Vercel SSO).
  - **Linear:** no `LINEAR_API_KEY` here, so `orchestrate.js done` could not sync. The daily `sync-fix` job will push the new statuses.
- **Gotcha (if any):** two sessions given the same backlog will build the same tasks. Check `gh pr list` / open PRs for a task ID before starting it, and push to a fresh branch name if the task branch already exists on origin.

## 2026-11-21 — S4-REVIEW-001 (#198) review, update from main, review fixes

- **Task:** S4-REVIEW-001, PR #198
- **Models:** planner=opus; reviewers=sonnet code reviewer + hudo-security-reviewer
- **Outcome:** partial. The code is ready to merge. The live Preview check (a v2 upload as talent and as agent) is still to do.
- **Notes:**
  - Merged origin/main into the branch with no conflicts.
  - **Security review:** fit to merge. Presign and complete already check the agency and that a talent owns the video, and the version number still comes from `create_video_version`.
  - **Code review:** no blockers. Two small fixes applied:
    - the draft-id ref now follows `targetVideoId` through a `useEffect`, so going from `/upload?videoId=A` to `B` can't reuse A;
    - a failed video lookup now shows a setup error before a file is picked, instead of a 404 after upload.
  - Format, type-check, lint and build pass; unit tests 1739/1739.
- **Gotcha (if any):** auto mode blocked `gh pr merge` from the agent, so merges are left to Ian.

## 2026-11-21 16:00 — S4-DESIGN-001 design v3 foundation

- **Task:** S4-DESIGN-001 (part of #217): tokens, fonts, palette remap, app shell, StatusPill, Button
- **Models:** planner=opus, executor=sonnet
- **Outcome:** done (PR open, not merged)
- **Notes:**
  - v3 tokens live in `app/globals.css`; the shadcn HSL vars point at them. The default `gray`/`blue`/`red`/`green`/`amber`/`yellow` scales are remapped in `tailwind.config.ts`, so about 370 hardcoded utilities reskin with no per-file edits. `blue` is now the coral scale.
  - `StatusBadge` (lib/video-status.ts) and `StatusFilter` now render `StatusPill`, so status labels changed from lowercase ("pending review") to the fixed v3 labels. `STATUS_STYLES` was removed.
  - `components/ui/button.tsx` (cva, no new dependency) is added but adopted nowhere yet.
  - Contrast pairs were checked with a throwaway script. `gray-400` was darkened to `#70737a` to pass 4.5:1 on white.
- **Gotcha (if any):** raw v3 tokens named `--accent`/`--muted` would collide with the shadcn `--accent`/`--muted` HSL vars, so the raw ones are `--coral*` and `--text-muted`.

## 2026-11-21 — S4-DESIGN-001 visual check (local, staging data)

- **Task:** S4-DESIGN-001 (#219)
- **Models:** planner=opus, executor=sonnet
- **Outcome:** done (PR green, waiting on merge)
- **Notes:** Screenshots of /dashboard, /talent, /upload and a video page, as owner and talent against staging data, confirm the reskin. Fixed in f677d61:
  - checkboxes were coral, because they used `--primary`; they're graphite now;
  - `NotificationBell` focused itself on every page load, because its focus-return effect ran on mount. That's an accessibility bug from before v3 that the coral ring made visible.
- **Gotcha (if any):** hudo-dev was paused (its hostname didn't resolve; sign-in shows "Invalid email or password"). For a local walk, run `set -a; . ./.env.staging; set +a; pnpm dev` and sign in with the `*@hudo.test` seed accounts. Repeated scripted sign-ins hit the auth rate limit ("Too many sign-in attempts"), so sign in once per context.

## 2026-11-21 01:45 — S4-LAUNCH-002: seven-flow staging smoke suite

- **Task:** S4-LAUNCH-002, branch `feat/s4-S4-LAUNCH-002-smoke`
- **Models:** planner=opus, executor=sonnet; security review=hudo-security-reviewer (fit to merge after fixes, applied)
- **Outcome:** partial. The suite is built and its PR is open. It has **never run against staging**, because this session has no URL or credentials.
- **Notes:**
  - **What it is:** one serial spec, `tests/e2e/smoke/smoke.spec.ts`, covering register → invite and accept → upload → comment and resolve → PDF (API) → guest link → Stripe test upgrade.
  - **Config and workflow:** it has its own config and is excluded from the root Playwright config. `.github/workflows/smoke.yml` runs on push to `main` and on manual dispatch, fails if any required secret is missing, and waits for the Vercel deployment.
  - **Cleanup:** it uses the `purge_agency` RPC, scoped to the run's generated agency, then deletes only the two throwaway auth users.
  - **Security-review fixes:**
    - The password is generated per run.
    - Traces are off, and the report is uploaded only on failure.
    - The dispatch has no URL input.
    - Secrets are scoped per step.
    - A guard requires the Supabase project ref to match the repo variable `SMOKE_SUPABASE_PROJECT_REF`.
    - `SMOKE_EMAIL_DOMAIN` is required.
  - **Human-only before the first run:**
    - Secrets: `PLAYWRIGHT_TEST_URL`, `SMOKE_SUPABASE_URL`, `SMOKE_SUPABASE_SERVICE_ROLE_KEY`, `SMOKE_EMAIL_DOMAIN`.
    - The variable `SMOKE_SUPABASE_PROJECT_REF`.
    - Staging must have `NEXT_PUBLIC_BILLING_ENABLED=true` and the Stripe test webhook.
- **Gotcha (if any):** Playwright traces and the HTML report record typed passwords and cookies, and artifacts on a public repo are downloadable. Never upload traces from a workflow that types a real credential. Also, `scripts/check-secrets.sh` skips `tests/`.

## 2026-11-23 — S5 Wave 1 build (FLOW-001, 004, 005, 006, 007, 008)

- **Task:** S5-FLOW-001/004/005/006/007/008. FLOW-002 and FLOW-003 are not started: they are `BLOCKED_BY` S5-FLOW-001, which waits on a merge.
- **Models:** planner=opus, executor=sonnet (FLOW-008 haiku), reviewers=sonnet / hudo-security-reviewer / rls-tenancy-auditor
- **Outcome:** done, with PRs open and unmerged: #234 (001), #235 (004), #233 (005), #237 (006), #238 (007), #239 (008). Status sync for S4-ACCESS-001 and LAUNCH-002 is in #232.
- **Notes:**
  - At most 2 agents ran at once, in worktrees, paired by disjoint FILES lists. Each builder committed locally, was reviewed (code, plus security on app/api, upload and RLS), applied the fixes, then pushed and ran the pr-fix steps inline, capped at 10 iterations. The Ralph loop can't run inside a subagent.
  - Follow-ups filed: #236 (`comment_reads.last_seen_at` uses the client clock) and #240 (a Retry after a lost `/complete` response creates a duplicate version).
  - `hooks/useUpload.ts` is dead code. The live upload path is `lib/upload-client.ts`.
  - The R2 lifecycle rule (AbortIncompleteMultipartUpload, 1 day) is the only cleanup for abandoned multipart parts. It must be on every bucket, including prod.
  - Expect merge conflicts:
    - `app/(dashboard)/videos/[id]/page.tsx`: #234 and #237.
    - `lib/talent-dashboard.ts`: #237 and #239.
    - `docs/flows/inventory.md`: several PRs.
  - Cleanup: removed 17 stale agent worktrees for merged or closed PRs and deleted their merged local branches.
- **Gotcha (if any):** The DeepSeek "AI Code Review" truncates diffs at 8000 chars. It keeps posting "Changes Required" about files it never saw, while its CI check stays green. Fix genuine findings only, then stop. Don't loop to the cap.

## 2026-11-24 — Talent journey (#249): decisions, Paper, sub-issues, Wave 6 rows

- **Task:** GH #249 umbrella. Grilled 12 decisions, drew "Flow · Talent journey" in Paper (map + T3–T8, phone and laptop), Ian approved. Updated the AppHeader, Screen map and Every-role boards. Filed sub-issues #250–#257 and added S5-NAV-001..007 + S5-NOTIF-001 as Wave 6 of `tasks/sprint-5.md`. Flow inventory rows F6–F9, F13, F14, F20 updated.
- **Models:** planner=opus, executor=opus (docs and Paper only; no code)
- **Outcome:** done (planning). Build starts with S5-NAV-001.
- **Notes:** Key decision: agents never upload (Hudo is review-only for agents), so S5-NAV-006 removes agent upload and enforces it server-side. Q5 reverses the 2026-10-14 "no agency picker" rule. Local dev logins 401'd because the tmux shell had staging vars exported (Failure Log entry added).
- **Gotcha (if any):** `lib/onboarding-checklist.ts` already has an "invite talent" step, so dropping "upload a video" leaves two steps, not a renamed one.

## 2026-11-25 — S5-NAV-001: every role lands on /dashboard

- **Task:** S5-NAV-001 (GH #250, umbrella #249)
- **Models:** planner=opus, executor=sonnet; code review=sonnet, security review=hudo-security-reviewer
- **Outcome:** done (PR open)
- **Notes:** New `lib/landing.ts` (HOME_PATH, dashboardViewFor, videosListRedirectFor; unknown role → talent view). `/`, the sign-in fallback (`safeRedirect` default) and `/talent` now go to `/dashboard`, which renders the agent or talent view by role. Talent opening exactly `/videos` go to `/dashboard`; `/videos/[id]` unchanged. The redirect lives in the `/videos` page, not middleware. Code review found a zero-membership user would get a 403 on an old `/talent` bookmark, so the middleware `/talent` gate is removed (the page holds no data now). Walked live on hudo-dev as talent and owner.
- **Gotcha (if any):** running `pnpm build` while `pnpm dev` is up overwrites `.next` and the dev server then 500s with "Cannot read properties of undefined (reading 'call')" in webpack-runtime; restart dev with a clean `.next`. Also, `redirect()` in a `(dashboard)` page returns 200 with a streamed redirect (the group has `loading.tsx`), not a 307, so check the body, not the status.

## 2026-11-25 — Notifications moved from Slack to Zulip

- **Task:** chore — replace every Slack webhook sender with Zulip (first of many projects feeding one Zulip org)
- **Models:** planner=opus, executor=sonnet (main session); security review=hudo-security-reviewer
- **Outcome:** done (PR open); the old SLACK_WEBHOOK_URL secret is removed only after the first bot message arrives in Zulip
- **Notes:** New `scripts/zulip-notify.sh` plus `zulip-notify.yml` (renamed from `slack-notify.yml`); `ci.yml`, `playwright.yml`, `linear-sync-check.yml` call it. Zulip side set up through the REST API from `~/.zuliprc` (channel `hudo`, send-only "Hudo Notifier" bot); the bot key went straight into `gh secret set` and was never printed. Each PR gets its own topic (`PR #N`); CI/E2E post failures always, passes only on main. Runbook: `docs/ops/zulip-notifications.md`.
- **Gotcha (if any):** the old Linear-sync Slack alerts never fired: they read `vars.SLACK_WEBHOOK_URL`, which was never set. Also, pasting `[api]` into zsh fails with "no matches found"; edit config files with `open -e`.

## 2026-11-23 — Linear drift guard (PR #248)

- **Task:** chore. Stop Linear drifting from `tasks/sprint-N.md`.
- **Models:** planner=opus, executor=sonnet, reviewer=sonnet
- **Outcome:** done
- **Notes:** Three root causes:
  - The `linear-update.yml` branch regex matched lowercase only, so merge-to-Done skipped every S4 and S5 branch.
  - `sync-check`/`sync-fix` ran one `searchIssues` per task, hit HTTP 429, and the daily job stayed green anyway (`|| true`).
  - Task rows with no Linear issue were never created.

  Fixed with a single batched fetch (`includeArchived`), direct updates with retry and backoff, and auto-create of missing issues (cap 10). Canceled and Duplicate matches are left alone, and `issueCreate` is never retried after an ambiguous failure. The daily job now fails loudly and has a concurrency lock. Repaired the S4 drift by hand (RES-201/203/221/222/224/225 set to Done; RES-235–238 created). Verified after merge: #259, #262, #263 and #264 each set Linear Done on merge automatically.

- **Gotcha (if any):** Linear auto-archives old Done issues, and the issues query hides archived ones by default. Without `includeArchived: true`, `sync-fix` would have created duplicates of four S2 tasks.

## 2026-11-25 — S5 Wave 2: guest links (GUEST-001..004)

- **Task:** S5-GUEST-001 (#262), S5-GUEST-004 (#263), S5-GUEST-002 (#264), S5-GUEST-003 (#265)
- **Models:** planner=opus, executor=sonnet, security review=hudo-security-reviewer
- **Outcome:** done, all merged
- **Notes:**
  - Guest page is video only. The guest API now returns just `video{id,title}` and the version.
  - First-watch notification goes to the link creator. Migration 0031 makes `increment_guest_link_view` return the count, adds the `guest_viewed` type, and revokes EXECUTE from anon/authenticated (closes #186).
  - Link label (migration 0032), 24h/3d/7d/Never presets, expired links hidden, and the "Share vN instead" nudge.
  - Links stop on `subscription_status = canceled`, and the response is identical to an expired link. `past_due` keeps working (user decision).
  - Migrations 0031 and 0032 were applied to dev and staging via `db-push.sh` from a scratch worktree before the PRs merged, and their effects were probed on both.
  - Follow-up: add the link label as the second line of the "Guest watched" notification (Paper design).
- **Gotcha (if any):** A migration that adds a column the API selects must be applied BEFORE merge, because main deploys straight to staging. #264 carried a merge gate in its PR body for this. Also, `import 'server-only'` throws under `tsx --test`, so don't add it to modules that unit tests import.

## 2026-11-25 — S5-NAV-006: agents never upload

- **Task:** S5-NAV-006 (GH #255, umbrella #249). Built in parallel with S5-NAV-002 (disjoint FILES, separate worktrees).
- **Models:** planner=opus, executor=sonnet; code review=sonnet, security review=hudo-security-reviewer
- **Outcome:** done (PR open)
- **Notes:** presign, multipart-url and complete now require the caller's role _in the request's agency_ to be talent (the role comes from `requireUploadRole` → `requireMembership(agencyId)`); the agent-supplied `talentId` path is gone and `talent_id` is always the caller. Middleware `uploadRedirectFor` sends anyone without a talent membership from `/upload` to `/dashboard` (307, fails closed on a query error), separate from the 403 role gates. Talent picker and `lib/talent-roster.ts` removed; "Upload new version" only for the owning talent; owner checklist is two steps. Security review: nothing blocking. Follow-ups: `abort` and `thumbnail` still accept agents via `requireUploadRole`; middleware gates read the raw (undecoded) pathname.
- **Gotcha (if any):** the upload page took the _first_ membership row, which for a user who is an agent at one agency and talent at another picked the agent agency; filter by `role = 'talent'` whenever a page needs "the agency I upload to".

## 2026-11-26 — S5 Round 1: error states + billing access (ERR-001, ADMIN-001); FLOW-009 spec

- **Task:** S5-ERR-001 (#268), S5-ADMIN-001 (#269), spec PR #267
- **Models:** planner=opus, executor=sonnet, review=sonnet + hudo-security-reviewer
- **Outcome:** done, all merged
- **Notes:**
  - ERR-001: `/guest/invalid?reason=` gives each reason its own heading (expired, revoked, subscription, not-found), allowlisted and never echoed. `resolveGuestLink` returns the reason; `getGuestMetadata` (API route) still collapses every rejection. Both players share `PlayerLoadError`. The review caught two Retry bugs: a stale media error re-armed by a late `onError`, and renewal listeners lost when `<video>` unmounted. The video now stays mounted under an overlay, and the media error is tied to the url that failed (`isMediaFailed`). Pullfrog caught the error staying up on version switch.
  - ADMIN-001: `memberships.can_manage_billing` (migration 0033, applied to dev and staging before merge, effects probed). The guard trigger blocks client roles from changing the flag and clears it on demotion. The PATCH billing-access route is owner-only, and the audit insert hard-gates success, with rollback on failure. Delegates get the portal with `STRIPE_PORTAL_CONFIG_DELEGATE` (validated `bpc_`); plan change stays owner-only.
  - Stripe test mode: `scripts/setup-stripe.ts --portal-only` ensures an owner default config and a non-default delegate config (`bpc_1Ufp6CPE8Ih3LOAAMKKrseLU`). Verified with temporary portal sessions.
  - FLOW-009 (#176) grilled and agreed. Seen-by is read through a SECURITY DEFINER RPC; `comment_reads` keeps its own-row RLS. #240 decided: upload token.
- **Gotcha (if any):** Stripe makes the FIRST Customer Portal configuration on an account the default. The test account had none, so the restricted delegate config briefly became the default for owners too; it was converted and a fresh delegate config created. Also, a stray `~/node_modules` resolved `server-only` locally while CI (clean install) failed, so CI is the real missing-dependency check. While probing a migration, a `new URL()` error echoed the hudo-dev DB URL, password included, into tool output. Parse with a regex or percent-encode first, and never pass the raw URL to `new URL()`.

## 2026-11-29 — Live smoke of v3 screens; "Unknown" talent fix

- **Task:** live smoke walk of every role across the v3 screens (local `next dev` on :3100 against hudo-staging), then fix what it found.
- **Models:** planner=opus, executor=opus (one-line fix), review=hudo-security-reviewer
- **Outcome:** done
- **Notes:**
  - Walk passed for owner, admin_agent, agent, talent (desktop + 390px) and guest: sign-in lands on `/dashboard`, playback `readyState` 4, comment thread and input mount, no console errors, bad guest token shows the v3 not-found page.
  - Bug: the agent dashboard Talent column and "Needs you" cards said "Unknown" for every row. `lib/dashboard.ts` read the `users!videos_talent_id_fkey` embed as an array (`row.users?.[0]`), but PostgREST returns a to-one embed as an object. The unit fixture used an array, so it stayed green.
  - The admin test login showed "admin" with no Name row. Not a code bug: the header and account page read auth `user_metadata.full_name`, and the ad hoc admin user was created without it. Fixed by setting the metadata.
  - Added `admin@hudo.test` (admin_agent) to the staging agency by hand. `scripts/seed-staging.mjs` still only seeds owner, agent and talent.
- **Gotcha (if any):** a to-one PostgREST embed is an object, not an array; mock fixtures must match the real shape. When creating a test user, set `user_metadata.full_name` as well as the `users` row.

## 2026-11-29 — Live comments sometimes missing for the agent (#278)

- **Task:** GH #278 (chore/realtime-catchup). Ian saw talent comments not always reaching the agent during a local walk.
- **Models:** planner=opus, executor=sonnet, review=sonnet
- **Outcome:** done (PR pending)
- **Notes:**
  - Server and DB were clean: the POST returned 201, the row was stored, `comments` is in `supabase_realtime` on hudo-dev, and RLS lets agents read it. A headless agent page got a service-role insert live in 3 of 3 runs.
  - Three client gaps: no catch-up after a socket drop or a hidden tab (events in the gap are lost); the first comments GET replaced state and wiped Realtime inserts that landed during it; and `supabase.channel(topic)` hands back a same-topic channel that is still `leaving`, on which `subscribe()` is a no-op.
  - Fix: `lib/realtime-resync.ts` gives every subscription a unique topic and resyncs on `SUBSCRIBED` (it fires again on every rejoin: `Push.resend` keeps the receive hooks) and on tab visible. Comments merge the server list using a client-side touch sequence, so a stale GET can't undo a newer live update or hide a row that arrived during it, and rows deleted while offline get marked deleted. Notifications refetch; video status refreshes on rejoin and visible, but not on the first subscribe.
- **Gotcha (if any):** sign-in is limited to 5 tries per 15 min per IP and per email, so scripted Playwright logins lock the shared dev accounts out for you as well. Sign in once and reuse `storageState`.

## 2026-12-05 — Talent click-through fixes (plan docs/superpowers/plans/2026-12-05-talent-walk-fixes.md)

- **Task:** fix the findings from a live talent click-through on hudo-dev, plus Ian's report that new comments and replies weren't coming up.
- **Models:** planner=opus, executor=sonnet (Tasks 1, 2, 6) and haiku (Task 3), review=sonnet + hudo-security-reviewer, plan check=sonnet + advisor
- **Outcome:** partial. PRs #280 (Sentry consent transport), #281 (timeline marker labels), #282 (server-side page gates + signed-in /auth/signin redirect), and this PR (comment loop guard). Tasks 4–5 (upload Cancel, thumbnails) wait for #276 and #277 to merge.
- **Notes:**
  - Comments "not coming up" on localhost was not an app bug. A `git push` without `--no-verify` on 2026-11-29 ran the pre-push `pnpm build` in the main checkout and overwrote `.next` under the running dev server. Every `/_next/static/*` request then 404'd, so pages rendered without hydrating and Post/Reply did nothing (zero comment POSTs in the dev log). After a restart, a two-browser repro passed in both directions in about 3s. Fix: the pre-push build now writes to `.next-prepush` (`NEXT_DIST_DIR`).
  - `tests/e2e/smoke/comments-live.spec.ts` checks the two-user comment and reply loop live. It seeds its own agency, signs in from Node via `@supabase/ssr` (no `/api/auth/signin`), and waits for the Realtime "Subscribed to PostgreSQL" frame before posting.
  - Sentry: `session` and `client_report` envelopes skip `beforeSend`, so they reached Sentry with consent declined. Confirmed live, then fixed with a transport-level gate.
  - Gated pages returned 200 for talent because `app/(dashboard)/loading.tsx` streams a shell before the page's `redirect()`. The gate now lives in middleware.
  - Thumbnails were never generated (`lib/thumbnail.ts` is unused), and the thumbnail GET returns JSON, which an `<img>` can't show. Planned in Task 5 together with an `img-src` CSP change.
- **Gotcha (if any):** never run `pnpm build` (or a plain `git push`, which builds) in a checkout whose dev server is running unless the build uses its own `distDir`. And the smoke suite already uses about 4 of the 5 app sign-ins allowed per 15 min per IP, so new smoke specs must sign in from Node, not through `/api/auth/signin`.

## 2026-12-06 — Upload Cancel + thumbnails that render (plan Tasks 4–5)

- **Task:** docs/superpowers/plans/2026-12-05-talent-walk-fixes.md Tasks 4 and 5 (PR `chore/upload-cancel-thumbnail`).
- **Models:** planner=opus, executor=sonnet, review=sonnet + hudo-security-reviewer
- **Outcome:** partial (built, reviewed, PR open; live checks pending)
- **Notes:**
  - First merge round done: #279–#284, then #276 and #277. `0034_seen_by_rpc.sql` (from #277) applied to dev and staging with `scripts/db-push.sh` after the merge. A fresh dry-run on both reports up to date.
  - Cancel: `AbortSignal` reaches presign, `multipart-url`, part PUTs and the retry sleep, never `/complete`. `createUploadRunGuard` stops a cancelled run from touching a newer run's state. Empty drafts stay in the DB (no new delete path) and are hidden by `isEmptyDraft` on the agent dashboard and `/videos`.
  - Thumbnails: the GET returned JSON, so every `<img>` was broken even with a key. It now 302s to the signed URL, `img-src` allows R2, and `captureAndUploadThumbnail` runs fire-and-forget after upload.
  - Security review found the thumbnail GET did not scope talent to their own videos (it only checked membership). Fixed to match `playback-url`.
  - Review also found an abort landing during a response-body read surfaced as a DOMException instead of `UploadCancelledError`, and an unguarded `onVideoId` could write a cancelled draft id into a newer run. Both fixed.
  - Known trade-offs: the empty-draft filter runs after `.range()`, so a page can return fewer rows than the limit; a new version can show the old frame for up to ~10 min via the cached 302; the thumbnail POST limit is 20 per hour per user.
- **Gotcha (if any):** `scripts/db-push.sh` reads the gitignored `.env.*` files, so run it from the main checkout, not a fresh worktree. A `sed -i -e` without a backup suffix fails on macOS and, inside an `&&` chain with `;`, lets `git add` and `rebase --continue` commit conflict markers: use python for conflict resolution and grep for markers before `git add`.

## 2026-12-16 — S4-AUTH-001: email the owner of an already-registered address (#200)

- **Task:** S4-AUTH-001 (GitHub #200). Built on the designated branch restarted from `origin/main`; the task row itself still lives on #202, so `tasks/sprint-4.md` is untouched here.
- **Models:** planner=sonnet (main session), reviewer=hudo-security-reviewer
- **Outcome:** done, PR open. Not live-checked: needs one existing and one new address on a Preview, confirmed in Resend → Emails.
- **Notes:**
  - **Behaviour:** `/api/auth/register` already answered an existing, confirmed address like a fresh sign-up. It now also emails that address (sign-in and reset links). The response itself is unchanged. Only the empty-`identities` branch sends; an unconfirmed repeat gets Supabase's own re-sent confirmation, so no extra mail.
  - **Links:** both are bare paths on the configured origin (`/auth/signin`, `/auth/forgot-password`), with no token or per-user secret in the query string; a test pins that.
  - **Controls:** one notice per address per hour (Redis key is a SHA-256 of the lowercased address), the send is awaited with a 4 s bound and never throws or logs the address, and the template takes only two trusted URLs (never `fullName`/`agencyName`, which come from the registrant, not the address's owner).
  - **Security review fixes:** the links use `getSiteOrigin()` without the request, so a spoofed Host header can never reach the email; the unconfirmed-repeat return is padded too; the floor has up to 800 ms of jitter.
  - **Known limits (reviewer findings, accepted):** timing is reduced, not closed, because a real sign-up's duration is variable and unbounded above. A failed send still uses up that address's hourly cap (fails closed). The 1.5 s floor is an estimate; tune it from a Preview timing sample.
  - **Not covered:** with email confirmation OFF (local dev), Supabase returns a "user already registered" error for an existing address and the route answers 400, which differs from a fresh sign-up. Production has confirmation on.
  - **Gotcha: tests for `app/api/**` that stub at the fetch layer** can add the provider's origin (`https://api.resend.com`) to the same stub and make a single Redis key look exhausted by matching the key text, so one limiter can be tripped without the register limiter.
- **Gotcha (if any):** a fresh cloud container's clone is **shallow**, so `git merge origin/main` on an older branch fails with "refusing to merge unrelated histories". Run `git fetch --unshallow` first.
