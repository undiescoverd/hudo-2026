// hooks/useVideoComments.ts
'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { rowToComment, type Comment } from '@/lib/comments'
import { TEMP_COMMENT_ID_PREFIX } from '@/components/comments/comment-permissions'
import { useRealtimeComments } from './useRealtimeComments'

interface UseVideoCommentsResult {
  comments: Comment[]
  loading: boolean
  error: string | null
  handleInsert: (comment: Comment) => void
  handleOptimisticRollback: (tempId: string) => void
  /** Resolve (true) or unresolve (false). Optimistic; rejects with a message after rolling back.
   *  A 404 (comment already deleted) rejects with a CommentGoneError after marking it deleted. */
  resolveComment: (commentId: string, resolved: boolean) => Promise<void>
  /** Edit the content. Optimistic; rejects like resolveComment. */
  editComment: (commentId: string, content: string) => Promise<void>
  /** Soft delete. Not optimistic: the list changes once the server confirms (a 404 counts,
   *  and rejects with a CommentGoneError); any other failure rejects and leaves the list untouched. */
  deleteComment: (commentId: string) => Promise<void>
}

// ---------------------------------------------------------------------------
// State transitions. Pure, so the Realtime merge rules can be tested without a
// browser. The embed rule (CLAUDE.md Failure Log, Realtime, 2026-07-05): the
// comments GET/POST responses carry a `users` embed (authorName/authorAvatarUrl),
// but a Realtime payload is the raw row and does not. So an incoming copy must
// MERGE into the existing one, never replace it.
// ---------------------------------------------------------------------------

type Apply = (update: (prev: Comment[]) => Comment[]) => void

/**
 * Apply an updated copy of a comment (a Realtime UPDATE, a Realtime INSERT echo,
 * or a canonical POST response). Such a copy can lack the `users` embed, so
 * replacing the whole object would flip an already-named comment to "Unknown"
 * until the next GET; keep the existing author fields when the incoming copy has
 * none. A delete never reverses, so a stale copy (a resolve that raced the
 * delete, say) must not bring a deleted comment back.
 */
export function mergeUpdate(prev: Comment[], updated: Comment): Comment[] {
  return prev.map((c) =>
    c.id === updated.id
      ? {
          ...updated,
          authorName: updated.authorName ?? c.authorName,
          authorAvatarUrl: updated.authorAvatarUrl ?? c.authorAvatarUrl,
          deletedAt: c.deletedAt ?? updated.deletedAt,
        }
      : c
  )
}

/**
 * Add a comment, de-duping by id. An optimistic/canonical insert and its Realtime
 * echo can arrive in EITHER order, so on a collision merge exactly as an update
 * does: whichever copy has the author fields wins them, and arrival order stops
 * mattering (a racing echo can't leave the author's own comment as "Unknown").
 */
export function mergeInsert(prev: Comment[], comment: Comment): Comment[] {
  return prev.some((c) => c.id === comment.id) ? mergeUpdate(prev, comment) : [...prev, comment]
}

/**
 * Fold a fresh server list (the comments GET) into state. State is never replaced
 * wholesale: a Realtime event, a POST response or a local mutation can land while the
 * GET is in flight, and its snapshot may predate them. `touchedSince(id)` says whether
 * the row arrived or changed outside a GET after this GET started.
 * - a row in both: if touched since, keep our copy (only filling author fields it lacks
 *   from the server copy); otherwise merge the server copy like an update (a delete
 *   never reverses).
 * - a row only in state: kept if it is an optimistic temp row, already deleted, or
 *   touched since; otherwise the GET omitted it because it was soft-deleted while we
 *   weren't listening, so mark it deleted.
 * - rows of another version are dropped.
 */
export function mergeServerList(
  prev: Comment[],
  server: Comment[],
  opts: { touchedSince: (id: string) => boolean; versionId: string }
): Comment[] {
  const { touchedSince, versionId } = opts
  const mine = prev.filter((c) => c.videoVersionId === versionId)
  const prevById = new Map(mine.map((c) => [c.id, c]))
  const serverIds = new Set(server.map((c) => c.id))

  const merged = server
    .filter((s) => s.videoVersionId === versionId)
    .map((s) => {
      const p = prevById.get(s.id)
      if (!p) return s
      if (!touchedSince(s.id)) return mergeUpdate([p], s)[0]
      return {
        ...p,
        authorName: p.authorName ?? s.authorName,
        authorAvatarUrl: p.authorAvatarUrl ?? s.authorAvatarUrl,
      }
    })
  const now = new Date().toISOString()
  const extras = mine
    .filter((c) => !serverIds.has(c.id))
    .map((c) =>
      c.id.startsWith(TEMP_COMMENT_ID_PREFIX) || c.deletedAt !== null || touchedSince(c.id)
        ? c
        : { ...c, deletedAt: now }
    )
  return [...merged, ...extras]
}

/** userId -> author fields, learned only from comment data the client already received. */
export type AuthorMap = Map<string, { authorName: string | null; authorAvatarUrl: string | null }>

/** Map each user to the author fields of any comment that carries them. */
export function authorsOf(comments: Comment[]): AuthorMap {
  const map: AuthorMap = new Map()
  for (const c of comments) {
    if (c.authorName !== null || c.authorAvatarUrl !== null) {
      map.set(c.userId, { authorName: c.authorName, authorAvatarUrl: c.authorAvatarUrl })
    }
  }
  return map
}

/**
 * Fill in missing author fields from the map. A Realtime INSERT from another user
 * is the raw row (no `users` embed), so its author is looked up by userId. Fields
 * a comment already has are kept; comments with no map entry come back unchanged.
 */
export function fillAuthors(comments: Comment[], map: AuthorMap): Comment[] {
  return comments.map((c) => {
    const a = map.get(c.userId)
    if (!a || (c.authorName !== null && c.authorAvatarUrl !== null)) return c
    return {
      ...c,
      authorName: c.authorName ?? a.authorName,
      authorAvatarUrl: c.authorAvatarUrl ?? a.authorAvatarUrl,
    }
  })
}

/**
 * Re-reads the comment list (through the existing comments API) to learn the author of
 * a Realtime INSERT whose user is not known yet.
 * - At most one fetch in flight plus one queued: a user arriving mid-flight triggers a
 *   single follow-up fetch, so a response that predates them can't leave them "Unknown".
 * - Each userId is tried once: an author the API never returns can't cause a refetch storm.
 * - `dispose()` aborts the in-flight fetch and drops its response (version change/unmount).
 * A failed fetch leaves state untouched.
 */
export function createAuthorRefetcher(opts: {
  fetchList: (signal: AbortSignal) => Promise<Comment[] | null>
  onAuthors: (comments: Comment[]) => void
}): { request: (userId: string) => void; dispose: () => void } {
  const attempted = new Set<string>()
  let current: AbortController | null = null
  let queued = false

  async function run(): Promise<void> {
    const ctl = new AbortController()
    current = ctl
    try {
      const list = await opts.fetchList(ctl.signal)
      if (!ctl.signal.aborted && list) opts.onAuthors(list)
    } catch {
      // Leave the fallback name; the next load fixes it.
    }
    if (current !== ctl) return // disposed while in flight: the new owner has its own state
    current = null
    if (queued) {
      queued = false
      void run()
    }
  }

  return {
    request(userId) {
      if (attempted.has(userId)) return
      attempted.add(userId)
      if (current) queued = true
      else void run()
    },
    dispose() {
      current?.abort()
      current = null
      queued = false
    },
  }
}

/** Set specific fields on one comment, leaving every other field (and comment) as is. */
export function patchCommentFields(
  prev: Comment[],
  commentId: string,
  fields: Partial<Comment>
): Comment[] {
  return prev.map((c) => (c.id === commentId ? { ...c, ...fields } : c))
}

/** Soft-delete one comment in state. An existing deletedAt is kept. */
export function markDeleted(
  prev: Comment[],
  commentId: string,
  at: string = new Date().toISOString()
): Comment[] {
  return prev.map((c) => (c.id === commentId ? { ...c, deletedAt: c.deletedAt ?? at } : c))
}

/** Copy the named fields from `source` onto `target`. */
function copyFields<K extends keyof Comment>(
  target: Comment,
  source: Comment,
  keys: readonly K[]
): Comment {
  const next = { ...target }
  for (const key of keys) next[key] = source[key]
  return next
}

// ---------------------------------------------------------------------------
// Requests to the existing comment endpoints (permissions and rate limits are
// enforced there; the UI only hides controls).
// ---------------------------------------------------------------------------

export const COMMENT_GONE_MESSAGE = 'This comment was already deleted.'

/** PATCH or DELETE answered 404: the comment is deleted (or gone) on the server. */
export class CommentGoneError extends Error {
  constructor() {
    super(COMMENT_GONE_MESSAGE)
    this.name = 'CommentGoneError'
  }
}

async function errorMessage(res: Response, fallback: string): Promise<string> {
  const body = (await res.json().catch(() => ({}))) as { error?: string }
  return body.error ?? `${fallback} (${res.status})`
}

/** PATCH /api/comments/:id with `{ content }` or `{ resolved }`. Resolves to the updated comment. */
export async function requestPatchComment(
  commentId: string,
  patch: { content: string } | { resolved: boolean }
): Promise<Comment> {
  const res = await fetch(`/api/comments/${encodeURIComponent(commentId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  })
  if (res.status === 404) throw new CommentGoneError()
  if (!res.ok) throw new Error(await errorMessage(res, 'Failed to update comment'))
  const data = (await res.json().catch(() => null)) as { comment?: Record<string, unknown> } | null
  if (!data?.comment) throw new Error('Unexpected response from server')
  return rowToComment(data.comment)
}

/** DELETE /api/comments/:id (a soft delete on the server). */
export async function requestDeleteComment(commentId: string): Promise<void> {
  const res = await fetch(`/api/comments/${encodeURIComponent(commentId)}`, { method: 'DELETE' })
  if (res.status === 404) throw new CommentGoneError()
  if (!res.ok) throw new Error(await errorMessage(res, 'Failed to delete comment'))
}

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

/**
 * Optimistically change one comment, then confirm with the server's copy.
 *
 * Each mutation OWNS a list of fields (resolve: resolved/resolvedAt/resolvedBy,
 * edit: content) and only ever writes those, so a Realtime update to anything
 * else is never clobbered:
 * - on success only the owned fields are taken from the response (an edit's
 *   response must not reset `resolved` that someone else changed meanwhile);
 * - on failure the owned fields go back to `previous`, but only if they still hold
 *   exactly what this mutation left there. If any owned field has since changed,
 *   another update has superseded this one as a whole and wins (restoring just
 *   some of the fields would leave a mixed state such as resolved:false, resolvedBy:B).
 *
 * A 404 means the comment is gone: it is marked deleted instead of rolled back.
 * Either way the error is rethrown for the caller to show.
 */
export async function runCommentMutation<K extends keyof Comment>(opts: {
  apply: Apply
  commentId: string
  previous: Comment
  owned: readonly K[]
  /** The owned fields to change straight away; owned fields not listed keep their value. */
  optimistic: Partial<Pick<Comment, K>>
  request: () => Promise<Comment>
}): Promise<void> {
  const { apply, commentId, previous, owned, optimistic, request } = opts
  const expected: Comment = { ...previous, ...optimistic }
  const mapOne = (change: (c: Comment) => Comment) => (prev: Comment[]) =>
    prev.map((c) => (c.id === commentId ? change(c) : c))

  apply((prev) => patchCommentFields(prev, commentId, optimistic))
  try {
    const confirmed = await request()
    apply(mapOne((c) => copyFields(c, confirmed, owned)))
  } catch (err) {
    if (err instanceof CommentGoneError) {
      apply((prev) => markDeleted(prev, commentId))
    } else {
      apply(
        mapOne((c) =>
          owned.every((k) => c[k] === expected[k]) ? copyFields(c, previous, owned) : c
        )
      )
    }
    throw err
  }
}

/**
 * Soft-delete a comment. Not optimistic: the list only changes once the server
 * confirms (or says the comment is already gone, which comes to the same thing),
 * so on any other failure the list is untouched and the error is rethrown.
 */
export async function runCommentDelete(opts: {
  apply: Apply
  commentId: string
  request: () => Promise<void>
}): Promise<void> {
  const { apply, commentId, request } = opts
  try {
    await request()
  } catch (err) {
    if (err instanceof CommentGoneError) apply((prev) => markDeleted(prev, commentId))
    throw err
  }
  apply((prev) => markDeleted(prev, commentId))
}

/** Run `after` once `action` has resolved, not if it rejects. No action in, none out. */
export function afterAction<A extends unknown[]>(
  action: ((...args: A) => Promise<void>) | undefined,
  after: () => void
): ((...args: A) => Promise<void>) | undefined {
  if (!action) return undefined
  return async (...args: A) => {
    await action(...args)
    after()
  }
}

/**
 * Wrap a comment action so that "the comment is already gone" (after the list has
 * been healed) becomes a notice instead of an error: the comment disappearing is
 * the outcome. Anything else is rethrown. No action in, none out.
 */
export function handleCommentGone<A extends unknown[]>(
  action: ((...args: A) => Promise<void>) | undefined,
  onGone: (message: string) => void
): ((...args: A) => Promise<void>) | undefined {
  if (!action) return undefined
  return async (...args: A) => {
    try {
      await action(...args)
    } catch (err) {
      if (err instanceof CommentGoneError) {
        onGone(err.message)
        return
      }
      throw err
    }
  }
}

const RESOLVE_FIELDS = ['resolved', 'resolvedAt', 'resolvedBy'] as const
const EDIT_FIELDS = ['content'] as const

/**
 * Single source of truth for a video version's comments.
 *
 * Fetched exactly once here (per videoId/versionId) and shared by both
 * CommentPanel (thread + input) and VideoPlayer (CommentTimeline markers) —
 * this repo previously had CommentPanel self-fetch, which left VideoPlayer
 * with no comment data at all. Do not add a second fetch of this endpoint;
 * pass this hook's `comments` down instead.
 *
 * Realtime inserts/updates/deletes (scoped to video_version_id, per
 * CLAUDE.md) flow into the same state, so markers and the panel stay in
 * sync automatically — no separate wiring needed for either consumer.
 */
export function useVideoComments(
  videoId: string,
  versionId: string | null
): UseVideoCommentsResult {
  const [comments, setComments] = useState<Comment[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  // Latest list, read by the stable handlers below (and by the actions further down).
  const commentsRef = useRef(comments)
  commentsRef.current = comments
  const refetcherRef = useRef<ReturnType<typeof createAuthorRefetcher> | null>(null)
  const resyncRef = useRef<(() => void) | null>(null)
  // Client-side sequence: the seq at which each row last arrived/changed OUTSIDE a GET
  // (Realtime, POST response, optimistic row, local mutation). A GET only trusts its
  // snapshot for rows not touched since it started. Reset per version.
  const seqRef = useRef(0)
  const touchedRef = useRef(new Map<string, number>())
  const versionIdRef = useRef(versionId)
  versionIdRef.current = versionId
  const touch = useCallback((id: string) => {
    touchedRef.current.set(id, ++seqRef.current)
  }, [])

  useEffect(() => {
    if (!versionId) {
      setComments([])
      setLoading(false)
      setError(null)
      return
    }

    let cancelled = false
    setLoading(true)
    setError(null)
    // State holds one version's comments: drop the previous version's before loading.
    setComments([])
    seqRef.current = 0
    touchedRef.current = new Map()
    const touched = touchedRef.current

    const url = `/api/videos/${encodeURIComponent(videoId)}/versions/${encodeURIComponent(versionId)}/comments`
    const refetcher = createAuthorRefetcher({
      fetchList: async (signal) => {
        const res = await fetch(url, { signal })
        return res.ok ? ((await res.json()) as { comments: Comment[] }).comments : null
      },
      onAuthors: (list) => setComments((prev) => fillAuthors(prev, authorsOf(list))),
    })
    refetcherRef.current = refetcher

    // One GET-and-merge for the initial load and every resync. Any success clears
    // loading/error; only the initial load reports a failure (a failed resync is silent
    // and leaves state as is). A newer resync supersedes an in-flight resync.
    let loaded = false
    let resyncCtl: AbortController | null = null
    const initialCtl = new AbortController()
    const load = (initial: boolean) => {
      const ctl = initial ? initialCtl : new AbortController()
      if (!initial) {
        resyncCtl?.abort()
        resyncCtl = ctl
      }
      const startSeq = seqRef.current
      fetch(url, { signal: ctl.signal })
        .then(async (res) => {
          if (!res.ok) throw new Error(await errorMessage(res, 'Failed to load comments'))
          return res.json() as Promise<{ comments: Comment[] }>
        })
        .then(({ comments: data }) => {
          if (cancelled || ctl.signal.aborted) return
          loaded = true
          setComments((prev) =>
            mergeServerList(prev, data, {
              touchedSince: (id) => (touched.get(id) ?? 0) > startSeq,
              versionId,
            })
          )
          setError(null)
          setLoading(false)
        })
        .catch((err: unknown) => {
          if (cancelled || ctl.signal.aborted || !initial || loaded) return
          setError(err instanceof Error ? err.message : 'Failed to load comments')
          setLoading(false)
        })
    }
    load(true)
    resyncRef.current = () => load(false)

    return () => {
      cancelled = true
      initialCtl.abort()
      resyncCtl?.abort()
      resyncRef.current = null
      refetcher.dispose()
      if (refetcherRef.current === refetcher) refetcherRef.current = null
    }
  }, [videoId, versionId])

  // A Realtime INSERT is the raw row, so its author comes from comments already in the
  // list; for a user not seen yet the refetcher reads the list through the comments API.
  const handleInsert = useCallback(
    (comment: Comment) => {
      if (comment.videoVersionId !== versionIdRef.current) return
      touch(comment.id)
      const [filled] = fillAuthors([comment], authorsOf(commentsRef.current))
      const known = commentsRef.current.some((c) => c.id === comment.id)
      setComments((prev) => mergeInsert(prev, filled))
      if (filled.authorName === null && !known) refetcherRef.current?.request(comment.userId)
    },
    [touch]
  )

  const handleUpdate = useCallback(
    (updated: Comment) => {
      touch(updated.id)
      setComments((prev) => mergeUpdate(prev, updated))
    },
    [touch]
  )

  const handleDelete = useCallback(
    (commentId: string) => {
      touch(commentId)
      setComments((prev) => markDeleted(prev, commentId))
    },
    [touch]
  )

  // Local mutations count as touches too, so a GET that started before them can't undo them.
  const applyTouching = useCallback(
    (commentId: string): Apply =>
      (update) => {
        touch(commentId)
        setComments(update)
      },
    [touch]
  )

  const handleOptimisticRollback = useCallback((tempId: string) => {
    setComments((prev) => prev.filter((c) => c.id !== tempId))
  }, [])

  // The actions read the current comment (to roll back to) from a ref, so they stay
  // stable across renders and don't re-subscribe anything.
  const mutate = useCallback(
    <K extends keyof Comment>(
      commentId: string,
      owned: readonly K[],
      optimistic: Partial<Pick<Comment, K>>,
      request: () => Promise<Comment>
    ): Promise<void> => {
      const previous = commentsRef.current.find((c) => c.id === commentId)
      if (!previous) return Promise.reject(new Error('Comment not found'))
      return runCommentMutation({
        apply: applyTouching(commentId),
        commentId,
        previous,
        owned,
        optimistic,
        request,
      })
    },
    [applyTouching]
  )

  const resolveComment = useCallback(
    (commentId: string, resolved: boolean) =>
      // Only `resolved` flips straight away; resolvedAt/resolvedBy come from the response.
      mutate(commentId, RESOLVE_FIELDS, { resolved }, () =>
        requestPatchComment(commentId, { resolved })
      ),
    [mutate]
  )

  const editComment = useCallback(
    (commentId: string, content: string) =>
      mutate(commentId, EDIT_FIELDS, { content }, () =>
        requestPatchComment(commentId, { content })
      ),
    [mutate]
  )

  const deleteComment = useCallback(
    (commentId: string) =>
      runCommentDelete({
        apply: applyTouching(commentId),
        commentId,
        request: () => requestDeleteComment(commentId),
      }),
    [applyTouching]
  )

  useRealtimeComments({
    videoVersionId: versionId ?? '',
    onInsert: handleInsert,
    onUpdate: handleUpdate,
    onDelete: handleDelete,
    onResync: () => resyncRef.current?.(),
  })

  return {
    comments,
    loading,
    error,
    handleInsert,
    handleOptimisticRollback,
    resolveComment,
    editComment,
    deleteComment,
  }
}
