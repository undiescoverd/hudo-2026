-- HUDO — "SEEN BY" READ PATH (S5-FLOW-009, GH #176)
--
-- seen_by(video_ids) tells an agency staff member which colleagues have opened
-- each video since its current version was created. It reads comment_reads,
-- whose own-row RLS (0014) stays exactly as it is, so unread counts can never
-- pick up a colleague's row. The RPC is the only cross-user read path.
--
-- Rules, all enforced inside the function (SECURITY DEFINER bypasses RLS):
--   * Caller must hold owner / admin_agent / agent in the video's agency
--     (via memberships). Talent, other agencies and anon get no rows
--     (anon cannot even call it: EXECUTE is revoked below).
--   * Only staff are counted. A marker whose user has no staff membership in
--     that agency (talent, erased or departed members, other agencies) is left
--     out, because the marker's owner is joined through memberships too.
--   * "Seen" = last_seen_at >= the latest version's created_at, so uploading a
--     new version is the only reset.
--   * Returns name, time and an is_you flag only; no user ids leave the DB.
--   * Input is capped at 200 video ids (the dashboard page size is <= 100).
--
-- Idempotent: safe to re-run.

CREATE OR REPLACE FUNCTION public.seen_by(p_video_ids uuid[])
RETURNS TABLE (
  video_id  uuid,
  user_name text,
  seen_at   timestamptz,
  is_you    boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT cr.video_id,
         u.full_name,
         cr.last_seen_at,
         (cr.user_id = auth.uid())
    FROM public.videos v
    -- caller must be staff in the video's agency
    JOIN public.memberships caller
      ON caller.agency_id = v.agency_id
     AND caller.user_id = auth.uid()
     AND caller.role IN ('owner', 'admin_agent', 'agent')
    JOIN public.comment_reads cr
      ON cr.video_id = v.id
    -- the reader must be staff in the same agency (drops talent, erased, departed)
    JOIN public.memberships reader
      ON reader.agency_id = v.agency_id
     AND reader.user_id = cr.user_id
     AND reader.role IN ('owner', 'admin_agent', 'agent')
    JOIN public.users u
      ON u.id = cr.user_id
   WHERE v.id = ANY (p_video_ids[1:200])
     AND cr.last_seen_at >= COALESCE(
           (SELECT max(vv.created_at)
              FROM public.video_versions vv
             WHERE vv.video_id = v.id),
           '-infinity'::timestamptz)
   ORDER BY cr.last_seen_at DESC;
$$;

-- Supabase also grants EXECUTE directly to anon/authenticated (see GH #186), and
-- REVOKE FROM PUBLIC does not remove those, so revoke explicitly. Signed-in
-- users only; the membership checks above are the real gate.
REVOKE ALL ON FUNCTION public.seen_by(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.seen_by(uuid[]) TO authenticated;
