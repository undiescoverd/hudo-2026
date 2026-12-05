import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  MAX_NEEDS_YOU,
  NEEDS_ATTENTION_STATUSES,
  NeedsYouStrip,
  SeenBy,
  formatAgo,
  selectNeedsYou,
} from '@/components/dashboard/NeedsYouStrip'
import { TalentDashboard } from '@/components/dashboard/TalentDashboard'
import type { AgencyVideoRow } from '@/lib/dashboard'
import type { SeenByEntry } from '@/lib/seen-by'

/** Depth-first search of a React element tree (no DOM needed). */
function findElement(
  node: ReactNode,
  match: (props: Record<string, unknown>) => boolean
): ReactElement<Record<string, unknown>> | null {
  if (!isValidElement(node)) return null
  const el = node as ReactElement<Record<string, unknown>>
  if (match(el.props)) return el
  const children = el.props.children as ReactNode
  for (const child of Array.isArray(children) ? children : [children]) {
    const hit = findElement(child, match)
    if (hit) return hit
  }
  return null
}

const row = (i: number, status: AgencyVideoRow['status'] = 'pending_review'): AgencyVideoRow => ({
  id: `v${i}`,
  title: `Video ${i}`,
  status,
  thumbnail_r2_key: null,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  talent_id: 't1',
  talent_name: 'Anna Bell',
  latest_version: 1,
  comment_count: 0,
  last_activity: `2026-01-0${i}T00:00:00Z`,
})

const render = (videos: AgencyVideoRow[]) =>
  renderToStaticMarkup(createElement(NeedsYouStrip, { videos }))

describe('NeedsYouStrip', () => {
  it('selects pending_review then in_review, newest activity first within each', () => {
    const out = selectNeedsYou([
      row(1),
      row(2, 'approved'),
      row(3, 'in_review'),
      row(4, 'draft'),
      row(5),
      row(6, 'in_review'),
      row(7, 'changes_requested'),
    ])
    assert.deepEqual(
      out.map((v) => v.id),
      ['v5', 'v1', 'v6', 'v3']
    )
  })

  it('is headed "Needs attention", not "Needs you"', () => {
    const html = render([row(1)])
    assert.match(html, />Needs attention</)
    assert.doesNotMatch(html, />Needs you</)
  })

  it('keeps 4 cards when pending and in-review videos overflow, with a "+N more" tail', () => {
    const html = render([
      row(1),
      row(2),
      row(3, 'in_review'),
      row(4, 'in_review'),
      row(5, 'in_review'),
    ])
    assert.equal(html.match(/data-testid="needs-you-card"/g)?.length, 4)
    assert.match(html, /\+1 more/)
    // The in-review video that did not fit is the oldest one.
    assert.doesNotMatch(html, /Video 3</)
  })

  it('"+N more" applies the Pending review + In review table filter', () => {
    assert.deepEqual(NEEDS_ATTENTION_STATUSES, ['pending_review', 'in_review'])
    let calls = 0
    const tree = NeedsYouStrip({
      videos: [1, 2, 3, 4, 5, 6].map((i) => row(i)),
      onShowMore: () => (calls += 1),
    }) as ReactElement
    const more = findElement(tree, (p) => p['data-testid'] === 'needs-you-more')
    assert.ok(more, 'a "+N more" control is rendered')
    assert.equal(more.type, 'button')
    ;(more.props.onClick as () => void)()
    assert.equal(calls, 1)
  })

  it('renders "+N more" as plain text when no handler is given', () => {
    const tree = NeedsYouStrip({ videos: [1, 2, 3, 4, 5].map((i) => row(i)) }) as ReactElement
    const more = findElement(tree, (p) => p['data-testid'] === 'needs-you-more')
    assert.equal(more?.type, 'span')
  })

  it('renders nothing when no video needs the agent', () => {
    assert.equal(render([row(1, 'approved'), row(2, 'draft')]), '')
  })

  it('renders every card and no "+N more" when at or under the cap', () => {
    const html = render([row(1), row(2), row(3), row(4)])
    assert.equal(html.match(/data-testid="needs-you-card"/g)?.length, MAX_NEEDS_YOU)
    assert.doesNotMatch(html, /more</)
  })

  it('caps at 4 cards and shows "+N more" for the rest', () => {
    const html = render([1, 2, 3, 4, 5, 6, 7].map((i) => row(i)))
    assert.equal(html.match(/data-testid="needs-you-card"/g)?.length, 4)
    assert.match(html, /\+3 more/)
  })

  it('links cards to the video and uses the fixed status label', () => {
    const html = render([row(1)])
    assert.match(html, /href="\/videos\/v1"/)
    assert.match(html, /Pending review/)
  })

  it('formats relative time', () => {
    const now = new Date('2026-01-10T12:00:00Z')
    assert.equal(formatAgo('2026-01-10T11:35:00Z', now), '25m ago')
    assert.equal(formatAgo('2026-01-10T09:00:00Z', now), '3h ago')
    assert.equal(formatAgo('2026-01-08T12:00:00Z', now), '2d ago')
  })
})

describe('seen by', () => {
  const NOW = new Date('2026-11-29T12:00:00Z')
  const seen = (name: string, iso: string, is_you = false): SeenByEntry => ({
    name,
    seen_at: iso,
    is_you,
  })

  it('shows "Seen by" names on a Needs attention card', () => {
    const html = render([
      {
        ...row(1),
        seen_by: [
          seen('Sam', '2026-11-29T10:00:00Z'),
          seen('Priya', '2026-11-29T09:00:00Z'),
          seen('Kit', '2026-11-28T09:00:00Z'),
        ],
      },
    ])
    assert.match(html, /Seen by Sam, Priya \+1/)
  })

  it('shows "Not seen yet" when nobody has opened the current version', () => {
    assert.match(render([{ ...row(1), seen_by: [] }]), /Not seen yet/)
  })

  it('shows nothing when the seen-by lookup was unavailable', () => {
    const html = render([{ ...row(1), seen_by: null }, row(2)])
    assert.doesNotMatch(html, /Seen by/)
    assert.doesNotMatch(html, /Not seen yet/)
  })

  it('keeps the seen-by control outside the card link (no button inside an anchor)', () => {
    const html = render([{ ...row(1), seen_by: [seen('Sam', '2026-11-29T10:00:00Z')] }])
    const link = html.match(/<a [^>]*>[\s\S]*?<\/a>/)?.[0] ?? ''
    assert.ok(link.length > 0)
    assert.doesNotMatch(link, /Seen by/)
    assert.match(html, /<button[^>]*>Seen by Sam<\/button>/)
  })

  it('lists each reader with when, and "You" for the viewer, once expanded', () => {
    const html = renderToStaticMarkup(
      createElement(SeenBy, {
        entries: [
          seen('Ian Vincent', '2026-11-29T11:59:30Z', true),
          seen('Sam', '2026-11-29T10:00:00Z'),
        ],
        now: NOW,
        defaultOpen: true,
      })
    )
    assert.match(html, /Seen by You, Sam/)
    assert.match(html, /<li>You · just now<\/li>/)
    assert.match(html, /<li>Sam · 2h ago<\/li>/)
  })

  it('keeps the reader list collapsed until tapped', () => {
    const html = renderToStaticMarkup(
      createElement(SeenBy, { entries: [seen('Sam', '2026-11-29T10:00:00Z')], now: NOW })
    )
    assert.doesNotMatch(html, /<li>/)
    assert.match(html, /aria-expanded="false"/)
  })

  it('never renders seen-by on the talent dashboard', () => {
    const html = renderToStaticMarkup(
      createElement(TalentDashboard, {
        videos: [
          {
            id: 'v1',
            title: 'Talent video',
            status: 'in_review',
            thumbnail_r2_key: null,
            created_at: '2026-01-01T00:00:00Z',
            latest_version: 1,
            unread_count: 0,
          },
        ],
      })
    )
    assert.match(html, /Talent video/)
    assert.doesNotMatch(html, /Seen by/i)
    assert.doesNotMatch(html, /Not seen yet/)
  })
})
