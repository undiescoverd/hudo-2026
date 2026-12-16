/**
 * lib/seen-by.ts
 * "Seen by" for the agent dashboard (S5-FLOW-009, GH #176).
 *
 * Reads the seen_by(video_ids) SECURITY DEFINER RPC (migration 0034), which
 * only answers for a caller with a staff membership in each video's agency and
 * only returns colleagues who are themselves staff. Talent never reach this
 * code (the talent dashboard does not call it) and guests have no Supabase
 * access at all.
 *
 * Computed on dashboard load; there is no Realtime on comment_reads.
 */

import type { SupabaseClient } from '@supabase/supabase-js'

export type SeenByEntry = {
  name: string
  /** ISO timestamp of the reader's last visit to the current version. */
  seen_at: string
  /** True when the entry is the signed-in viewer. */
  is_you: boolean
}

/** Names listed in the one-line label before the "+N" tail. */
export const SEEN_BY_MAX_NAMES = 2

type SeenByRpcRow = {
  video_id: string
  user_name: string | null
  seen_at: string
  is_you: boolean | null
}

/**
 * Fetch seen-by entries for a set of videos, grouped by video id, most recent
 * first. Returns null when the lookup failed so the UI can show nothing rather
 * than a misleading "Not seen yet". A video nobody has opened is simply absent
 * from the map (callers treat that as an empty list).
 */
export async function fetchSeenBy(
  supabase: Pick<SupabaseClient, 'rpc'>,
  videoIds: string[]
): Promise<Map<string, SeenByEntry[]> | null> {
  if (videoIds.length === 0) return new Map()

  try {
    const { data, error } = await supabase.rpc('seen_by', { p_video_ids: videoIds })
    if (error) {
      console.error('[seen-by] rpc failed:', error.message)
      return null
    }

    const map = new Map<string, SeenByEntry[]>()
    for (const row of (data ?? []) as SeenByRpcRow[]) {
      const list = map.get(row.video_id) ?? []
      list.push({
        name: row.user_name?.trim() || 'Unknown',
        seen_at: row.seen_at,
        is_you: row.is_you === true,
      })
      map.set(row.video_id, list)
    }
    for (const list of map.values()) {
      list.sort((a, b) => b.seen_at.localeCompare(a.seen_at))
    }
    return map
  } catch (err) {
    console.error('[seen-by] rpc threw:', err)
    return null
  }
}

export function formatAgo(iso: string, now: Date = new Date()): string {
  const ms = now.getTime() - new Date(iso).getTime()
  if (Number.isNaN(ms) || ms < 0) return 'just now'
  const mins = Math.floor(ms / 60_000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days}d ago`
  return `${Math.floor(days / 7)}w ago`
}

export type SeenBySummary = {
  /** One line: "Seen by Sam, Priya +2" or "Not seen yet". */
  label: string
  /** One line per reader, most recent first: "Sam · 2h ago". */
  details: string[]
}

/**
 * Summarise a video's seen-by entries for display. `null`/`undefined` means the
 * data is unavailable (lookup failed or not requested): returns null so the UI
 * renders nothing. An empty list is a real "nobody yet".
 */
export function summariseSeenBy(
  entries: SeenByEntry[] | null | undefined,
  now: Date = new Date()
): SeenBySummary | null {
  if (!entries) return null
  if (entries.length === 0) return { label: 'Not seen yet', details: [] }

  const sorted = [...entries].sort((a, b) => b.seen_at.localeCompare(a.seen_at))
  const display = (e: SeenByEntry) => (e.is_you ? 'You' : e.name)
  const shown = sorted.slice(0, SEEN_BY_MAX_NAMES).map(display)
  const extra = sorted.length - shown.length

  return {
    label: `Seen by ${shown.join(', ')}${extra > 0 ? ` +${extra}` : ''}`,
    details: sorted.map((e) => `${display(e)} · ${formatAgo(e.seen_at, now)}`),
  }
}
