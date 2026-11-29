-- =============================================================
-- tests/rls/seen_by.test.sql  (migration 0034, S5-FLOW-009, GH #176)
--
-- seen_by(video_ids): which agency staff opened a video since its current
-- version was created. SECURITY DEFINER read path over comment_reads; the
-- comment_reads own-row RLS is unchanged (also covered by comment_reads.test.sql).
-- =============================================================

BEGIN;
SELECT plan(13);

-- ── Setup (runs as postgres superuser) ──────────────────────────────

INSERT INTO agencies (id, name, slug) VALUES
  ('c0ffee34-0000-4000-a000-000000000001'::uuid, 'SeenBy Agency X', 'rls-seenby-agency-x'),
  ('c0ffee34-0000-4000-a000-000000000002'::uuid, 'SeenBy Agency Y', 'rls-seenby-agency-y');

-- 1 Alice (agent, X) · 2 Priya (admin_agent, X) · 3 Toby (talent, X)
-- 4 Erin (erased: users row, no membership) · 5 Bob (agent, Y)
INSERT INTO auth.users (instance_id, id, email, role, aud, created_at, updated_at, email_confirmed_at, raw_user_meta_data, raw_app_meta_data) VALUES
  ('00000000-0000-0000-0000-000000000000'::uuid, 'dbeef034-0034-4000-a000-000000000001'::uuid, 'alice@seenby.rls', 'authenticated', 'authenticated', now(), now(), now(), '{}', '{}'),
  ('00000000-0000-0000-0000-000000000000'::uuid, 'dbeef034-0034-4000-a000-000000000002'::uuid, 'priya@seenby.rls', 'authenticated', 'authenticated', now(), now(), now(), '{}', '{}'),
  ('00000000-0000-0000-0000-000000000000'::uuid, 'dbeef034-0034-4000-a000-000000000003'::uuid, 'toby@seenby.rls',  'authenticated', 'authenticated', now(), now(), now(), '{}', '{}'),
  ('00000000-0000-0000-0000-000000000000'::uuid, 'dbeef034-0034-4000-a000-000000000004'::uuid, 'erin@seenby.rls',  'authenticated', 'authenticated', now(), now(), now(), '{}', '{}'),
  ('00000000-0000-0000-0000-000000000000'::uuid, 'dbeef034-0034-4000-a000-000000000005'::uuid, 'bob@seenby.rls',   'authenticated', 'authenticated', now(), now(), now(), '{}', '{}');

INSERT INTO users (id, email, full_name) VALUES
  ('dbeef034-0034-4000-a000-000000000001'::uuid, 'alice@seenby.rls', 'Alice Agent'),
  ('dbeef034-0034-4000-a000-000000000002'::uuid, 'priya@seenby.rls', 'Priya Admin'),
  ('dbeef034-0034-4000-a000-000000000003'::uuid, 'toby@seenby.rls',  'Toby Talent'),
  ('dbeef034-0034-4000-a000-000000000004'::uuid, 'erin@seenby.rls',  'Erased member'),
  ('dbeef034-0034-4000-a000-000000000005'::uuid, 'bob@seenby.rls',   'Bob Other');

INSERT INTO memberships (user_id, agency_id, role) VALUES
  ('dbeef034-0034-4000-a000-000000000001'::uuid, 'c0ffee34-0000-4000-a000-000000000001'::uuid, 'agent'),
  ('dbeef034-0034-4000-a000-000000000002'::uuid, 'c0ffee34-0000-4000-a000-000000000001'::uuid, 'admin_agent'),
  ('dbeef034-0034-4000-a000-000000000003'::uuid, 'c0ffee34-0000-4000-a000-000000000001'::uuid, 'talent'),
  ('dbeef034-0034-4000-a000-000000000005'::uuid, 'c0ffee34-0000-4000-a000-000000000002'::uuid, 'agent');

INSERT INTO videos (id, agency_id, talent_id, title) VALUES
  ('b1de0034-0034-4000-a000-000000000001'::uuid, 'c0ffee34-0000-4000-a000-000000000001'::uuid, 'dbeef034-0034-4000-a000-000000000003'::uuid, 'Seen-by Reel'),
  ('b1de0034-0034-4000-a000-000000000002'::uuid, 'c0ffee34-0000-4000-a000-000000000001'::uuid, 'dbeef034-0034-4000-a000-000000000003'::uuid, 'Unseen Reel');

-- Version 1 of both videos was created two days ago
INSERT INTO video_versions (id, video_id, agency_id, version_number, r2_key, file_size_bytes, uploaded_by, created_at) VALUES
  ('bee00034-0034-4000-a000-000000000001'::uuid, 'b1de0034-0034-4000-a000-000000000001'::uuid, 'c0ffee34-0000-4000-a000-000000000001'::uuid, 1, 'k/seenby-1-v1.mp4', 1000, 'dbeef034-0034-4000-a000-000000000003'::uuid, now() - interval '2 days'),
  ('bee00034-0034-4000-a000-000000000002'::uuid, 'b1de0034-0034-4000-a000-000000000002'::uuid, 'c0ffee34-0000-4000-a000-000000000001'::uuid, 1, 'k/seenby-2-v1.mp4', 1000, 'dbeef034-0034-4000-a000-000000000003'::uuid, now() - interval '2 days');

-- Read markers on video 1: Alice 10 min ago, Priya 1 h ago (staff), plus rows
-- that must never be counted: Toby (talent), Erin (no membership), Bob (other
-- agency; seeded as superuser the way comment_reads.test.sql does).
INSERT INTO comment_reads (user_id, video_id, last_seen_at) VALUES
  ('dbeef034-0034-4000-a000-000000000001'::uuid, 'b1de0034-0034-4000-a000-000000000001'::uuid, now() - interval '10 minutes'),
  ('dbeef034-0034-4000-a000-000000000002'::uuid, 'b1de0034-0034-4000-a000-000000000001'::uuid, now() - interval '1 hour'),
  ('dbeef034-0034-4000-a000-000000000003'::uuid, 'b1de0034-0034-4000-a000-000000000001'::uuid, now() - interval '5 minutes'),
  ('dbeef034-0034-4000-a000-000000000004'::uuid, 'b1de0034-0034-4000-a000-000000000001'::uuid, now() - interval '5 minutes'),
  ('dbeef034-0034-4000-a000-000000000005'::uuid, 'b1de0034-0034-4000-a000-000000000001'::uuid, now() - interval '5 minutes');


-- ── Tests 1-6: staff caller (Alice) ─────────────────────────────────
SELECT set_config('request.jwt.claims',
  '{"sub":"dbeef034-0034-4000-a000-000000000001","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;

SELECT is(
  (SELECT count(*)::int FROM seen_by(ARRAY['b1de0034-0034-4000-a000-000000000001'::uuid])),
  2,
  'seen_by: staff caller sees exactly the two staff readers (talent, erased and other-agency markers excluded)'
);

SELECT is(
  (SELECT array_agg(user_name ORDER BY seen_at DESC) FROM seen_by(ARRAY['b1de0034-0034-4000-a000-000000000001'::uuid])),
  ARRAY['Alice Agent', 'Priya Admin'],
  'seen_by: names come back most recent first'
);

SELECT is(
  (SELECT is_you FROM seen_by(ARRAY['b1de0034-0034-4000-a000-000000000001'::uuid]) WHERE user_name = 'Alice Agent'),
  true,
  'seen_by: the caller''s own row is flagged is_you'
);

SELECT is(
  (SELECT is_you FROM seen_by(ARRAY['b1de0034-0034-4000-a000-000000000001'::uuid]) WHERE user_name = 'Priya Admin'),
  false,
  'seen_by: a colleague''s row is not flagged is_you'
);

SELECT is(
  (SELECT count(*)::int FROM seen_by(ARRAY['b1de0034-0034-4000-a000-000000000002'::uuid])),
  0,
  'seen_by: a video nobody has opened returns no rows (the UI shows "Not seen yet")'
);

SELECT is(
  (SELECT count(*)::int FROM comment_reads),
  1,
  'comment_reads: Alice still sees only her own row directly (the RPC did not widen RLS)'
);


-- ── Test 7: talent caller is denied ─────────────────────────────────
RESET ROLE;
SELECT set_config('request.jwt.claims',
  '{"sub":"dbeef034-0034-4000-a000-000000000003","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;

SELECT is(
  (SELECT count(*)::int FROM seen_by(ARRAY['b1de0034-0034-4000-a000-000000000001'::uuid])),
  0,
  'seen_by: talent caller gets no rows for their own video'
);


-- ── Test 8: staff of another agency is denied ───────────────────────
RESET ROLE;
SELECT set_config('request.jwt.claims',
  '{"sub":"dbeef034-0034-4000-a000-000000000005","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;

SELECT is(
  (SELECT count(*)::int FROM seen_by(ARRAY['b1de0034-0034-4000-a000-000000000001'::uuid])),
  0,
  'seen_by: staff of another agency get no rows (cross-tenant)'
);


-- ── Tests 9-11: anon cannot call it; grants are explicit ────────────
RESET ROLE;
SET LOCAL ROLE anon;

SELECT throws_ok(
  $$SELECT * FROM seen_by(ARRAY['b1de0034-0034-4000-a000-000000000001'::uuid])$$,
  '42501',
  NULL,
  'seen_by: anon cannot execute the function'
);

RESET ROLE;

SELECT is(
  has_function_privilege('anon', 'public.seen_by(uuid[])', 'EXECUTE'),
  false,
  'seen_by: anon holds no EXECUTE privilege'
);

SELECT is(
  has_function_privilege('authenticated', 'public.seen_by(uuid[])', 'EXECUTE'),
  true,
  'seen_by: authenticated holds EXECUTE (the membership checks are the gate)'
);


-- ── Tests 12-13: a new version is the only reset ────────────────────
-- Version 2 at 30 min ago: Alice (10 min ago) still counts, Priya (1 h ago) does not.
INSERT INTO video_versions (id, video_id, agency_id, version_number, r2_key, file_size_bytes, uploaded_by, created_at) VALUES
  ('bee00034-0034-4000-a000-000000000003'::uuid, 'b1de0034-0034-4000-a000-000000000001'::uuid, 'c0ffee34-0000-4000-a000-000000000001'::uuid, 2, 'k/seenby-1-v2.mp4', 1000, 'dbeef034-0034-4000-a000-000000000003'::uuid, now() - interval '30 minutes');

SELECT set_config('request.jwt.claims',
  '{"sub":"dbeef034-0034-4000-a000-000000000001","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;

SELECT is(
  (SELECT array_agg(user_name) FROM seen_by(ARRAY['b1de0034-0034-4000-a000-000000000001'::uuid])),
  ARRAY['Alice Agent'],
  'seen_by: opening before the new version does not count; opening after it does'
);

RESET ROLE;
-- Version 3 now: nobody has opened it yet.
INSERT INTO video_versions (id, video_id, agency_id, version_number, r2_key, file_size_bytes, uploaded_by, created_at) VALUES
  ('bee00034-0034-4000-a000-000000000004'::uuid, 'b1de0034-0034-4000-a000-000000000001'::uuid, 'c0ffee34-0000-4000-a000-000000000001'::uuid, 3, 'k/seenby-1-v3.mp4', 1000, 'dbeef034-0034-4000-a000-000000000003'::uuid, now());

SELECT set_config('request.jwt.claims',
  '{"sub":"dbeef034-0034-4000-a000-000000000001","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;

SELECT is(
  (SELECT count(*)::int FROM seen_by(ARRAY['b1de0034-0034-4000-a000-000000000001'::uuid])),
  0,
  'seen_by: a newer version resets everyone to "Not seen yet"'
);

SELECT * FROM finish();
ROLLBACK;
