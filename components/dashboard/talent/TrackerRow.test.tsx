/**
 * TrackerRow / NeedsYouStrip thumbnails: a neutral placeholder when there is no thumbnail, and a
 * cache-busted <img> when there is one.
 *
 * Run: pnpm exec tsx --test components/dashboard/talent/TrackerRow.test.tsx
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import React, { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { NeedsYouStrip } from '@/components/dashboard/NeedsYouStrip'
import { TrackerRow } from '@/components/dashboard/talent/TrackerRow'
import type { AgencyVideoRow } from '@/lib/dashboard'
import type { TalentVideo } from '@/lib/talent-dashboard'

// tsx compiles JSX with the classic runtime, so React must be global for lucide-react etc.
;(globalThis as { React?: unknown }).React = React

const talentVideo = (over: Partial<TalentVideo> = {}): TalentVideo => ({
  id: 'v1',
  title: 'Video 1',
  status: 'in_review',
  thumbnail_r2_key: null,
  created_at: '2026-01-01T00:00:00Z',
  latest_version: 3,
  unread_count: 0,
  ...over,
})

const agencyRow = (over: Partial<AgencyVideoRow> = {}): AgencyVideoRow => ({
  id: 'v1',
  title: 'Video 1',
  status: 'pending_review',
  thumbnail_r2_key: null,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  talent_id: 't1',
  talent_name: 'Anna Bell',
  latest_version: 3,
  comment_count: 0,
  last_activity: '2026-01-01T00:00:00Z',
  seen_by: null,
  ...over,
})

/** An aria-hidden film icon (lucide renders class="lucide lucide-film ..."). */
const FILM_ICON = /<svg(?=[^>]*aria-hidden="true")(?=[^>]*lucide-film)[^>]*>/

describe('TrackerRow thumbnail', () => {
  it('renders an aria-hidden film placeholder and no <img> when there is no thumbnail', () => {
    const html = renderToStaticMarkup(createElement(TrackerRow, { video: talentVideo() }))
    assert.doesNotMatch(html, /<img/)
    assert.match(html, FILM_ICON)
  })

  it('renders the <img> with a version cache-buster when a thumbnail exists', () => {
    const html = renderToStaticMarkup(
      createElement(TrackerRow, { video: talentVideo({ thumbnail_r2_key: 'a/v1/thumbnail.jpg' }) })
    )
    assert.match(html, /<img[^>]*src="\/api\/videos\/v1\/thumbnail\?v=3"/)
    assert.doesNotMatch(html, /lucide-film/)
  })
})

describe('NeedsYouStrip thumbnail', () => {
  it('renders the placeholder with no thumbnail, and the cache-busted <img> with one', () => {
    const without = renderToStaticMarkup(createElement(NeedsYouStrip, { videos: [agencyRow()] }))
    assert.doesNotMatch(without, /<img/)
    assert.match(without, FILM_ICON)

    const withKey = renderToStaticMarkup(
      createElement(NeedsYouStrip, { videos: [agencyRow({ thumbnail_r2_key: 'k' })] })
    )
    assert.match(withKey, /<img[^>]*src="\/api\/videos\/v1\/thumbnail\?v=3"/)
  })
})
