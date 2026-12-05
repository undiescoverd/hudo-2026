'use client'

/**
 * NeedsYouStrip — the "Needs attention" strip above the video table (layout E).
 * (Component and file keep their original name; the user-facing heading is
 * "Needs attention" since S5-FLOW-009, GH #176.)
 *
 * Shows Pending review first, then In review (newest activity first within each),
 * capped at MAX_NEEDS_YOU cards with a "+N more" tail that applies the table
 * filter. Both statuses are listed because opening a video flips it to In review.
 * Derived from rows the dashboard already loads; no extra query.
 *
 * Each card (and each table row, via <SeenBy />) shows which staff opened the
 * current version. That data only ever reaches agent dashboards.
 */

import React, { useState } from 'react'
import Link from 'next/link'
import { Film } from 'lucide-react'
import { StatusPill } from '@/components/ui/status-pill'
import type { AgencyVideoRow } from '@/lib/dashboard'
import type { VideoStatus } from '@/lib/video-status'
import { formatAgo, summariseSeenBy, type SeenByEntry } from '@/lib/seen-by'

export { formatAgo }

export const MAX_NEEDS_YOU = 4

/** Statuses that need an agent's attention, in display order. */
export const NEEDS_ATTENTION_STATUSES: VideoStatus[] = ['pending_review', 'in_review']

export function selectNeedsYou(videos: AgencyVideoRow[]): AgencyVideoRow[] {
  const rank = (s: VideoStatus) => NEEDS_ATTENTION_STATUSES.indexOf(s)
  return videos
    .filter((v) => rank(v.status) !== -1)
    .sort(
      (a, b) => rank(a.status) - rank(b.status) || b.last_activity.localeCompare(a.last_activity)
    )
}

/**
 * "Seen by Sam, Priya +2" / "Not seen yet". Tap or click lists each reader with
 * when ("Sam · 2h ago"); hover shows the same list as a tooltip. Renders
 * nothing when the lookup was unavailable, so a failed RPC never reads as
 * "Not seen yet".
 */
export function SeenBy({
  entries,
  now,
  defaultOpen = false,
}: {
  entries: SeenByEntry[] | null | undefined
  now?: Date
  defaultOpen?: boolean
}) {
  const [open, setOpen] = useState(defaultOpen)
  const summary = summariseSeenBy(entries, now)
  if (!summary) return null

  if (summary.details.length === 0) {
    return (
      <span data-testid="seen-by" className="block truncate text-xs text-faint">
        {summary.label}
      </span>
    )
  }

  return (
    <span data-testid="seen-by" className="block text-xs text-muted-foreground">
      <button
        type="button"
        aria-expanded={open}
        title={summary.details.join('\n')}
        suppressHydrationWarning
        onClick={() => setOpen((o) => !o)}
        className="max-w-full truncate text-left hover:underline"
      >
        {summary.label}
      </button>
      {open && (
        <ul data-testid="seen-by-details" className="mt-1 space-y-0.5 text-faint">
          {summary.details.map((d) => (
            <li key={d}>{d}</li>
          ))}
        </ul>
      )}
    </span>
  )
}

export function NeedsYouStrip({
  videos,
  onShowMore,
}: {
  videos: AgencyVideoRow[]
  /** Called by the "+N more" tail; the dashboard sets the table filter to Pending review + In review. */
  onShowMore?: () => void
}) {
  const queue = selectNeedsYou(videos)
  if (queue.length === 0) return null
  const shown = queue.slice(0, MAX_NEEDS_YOU)
  const extra = queue.length - shown.length
  const moreClass =
    'grid place-items-center rounded-[10px] bg-surface px-4 text-[13px] font-medium text-coral-text shadow-[inset_0_0_0_1px_var(--line)]'

  return (
    <section aria-labelledby="needs-you-heading" data-testid="needs-you-strip">
      <div className="mb-2.5 flex items-baseline gap-2">
        <h2 id="needs-you-heading" className="text-[15px] font-semibold">
          Needs attention
        </h2>
        <span className="rounded-full bg-coral px-[7px] font-mono text-[11.5px] text-coral-on">
          {queue.length}
        </span>
        <span className="text-[12.5px] text-faint">Pending review or in review</span>
      </div>
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-[repeat(4,1fr)_auto]">
        {shown.map((v) => (
          <div
            key={v.id}
            data-testid="needs-you-card"
            className="flex min-w-0 flex-col rounded-[10px] bg-surface p-2 pb-3 shadow-[inset_0_0_0_1px_var(--line)] hover:shadow-[inset_0_0_0_1px_var(--faint)]"
          >
            <Link href={`/videos/${v.id}`} className="flex min-w-0 flex-col">
              <span className="relative flex aspect-video items-center justify-center overflow-hidden rounded-lg bg-stage">
                {v.thumbnail_r2_key ? (
                  // ?v= busts the browser cache when a new version overwrites the same key.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={`/api/videos/${v.id}/thumbnail?v=${v.latest_version}`}
                    alt=""
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <Film aria-hidden="true" className="h-5 w-5 text-white/40" />
                )}
                <span className="absolute left-1.5 top-1.5 rounded bg-black/55 px-1.5 font-mono text-[10.5px] text-white">
                  v{v.latest_version}
                </span>
              </span>
              <span className="flex min-w-0 flex-col gap-1.5 px-1 pt-2.5">
                <b className="truncate text-[13.5px] font-semibold leading-snug">{v.title}</b>
                <span className="flex flex-col items-start gap-1.5 text-xs text-muted-foreground">
                  <StatusPill status={v.status} />
                  <span className="max-w-full truncate">
                    <em className="font-semibold not-italic text-coral-text">
                      {v.status === 'pending_review' ? 'Submitted' : 'Updated'}{' '}
                      {formatAgo(v.last_activity)}
                    </em>{' '}
                    · {v.talent_name}
                  </span>
                </span>
              </span>
            </Link>
            {/* Outside the Link: it is a button, and a button inside an anchor is invalid. */}
            <div className="min-w-0 px-1 pt-1.5">
              <SeenBy entries={v.seen_by} />
            </div>
          </div>
        ))}
        {extra > 0 &&
          (onShowMore ? (
            <button
              type="button"
              data-testid="needs-you-more"
              onClick={onShowMore}
              className={`${moreClass} hover:bg-surface-2`}
            >
              +{extra} more
            </button>
          ) : (
            <span data-testid="needs-you-more" className={moreClass}>
              +{extra} more
            </span>
          ))}
      </div>
    </section>
  )
}
