import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { TalentDashboard } from '@/components/dashboard/TalentDashboard'
import type { TalentVideo } from '@/lib/talent-dashboard'

const video = (i: number, over: Partial<TalentVideo> = {}): TalentVideo => ({
  id: `v${i}`,
  title: `Video ${i}`,
  status: 'in_review',
  thumbnail_r2_key: null,
  created_at: '2026-01-01T00:00:00Z',
  latest_version: 1,
  unread_count: 0,
  ...over,
})

const render = (videos: TalentVideo[]) =>
  renderToStaticMarkup(createElement(TalentDashboard, { videos }))

describe('TalentDashboard — agency label', () => {
  it('renders the agency name on each row for talent in more than one agency', () => {
    const html = render([
      video(1, { agency_name: 'Agency A' }),
      video(2, { agency_name: 'Agency B' }),
    ])

    assert.equal(html.match(/data-testid="tracker-row"/g)?.length, 2)
    assert.ok(html.includes('Agency A'))
    assert.ok(html.includes('Agency B'))
  })

  it('renders no agency label for talent in a single agency', () => {
    const html = render([video(1, { agency_name: null }), video(2)])

    assert.equal(html.match(/data-testid="tracker-row"/g)?.length, 2)
    assert.ok(!html.includes('Agency A'))
    assert.ok(!html.includes('Agency B'))
  })

  it('adds no agency picker or filter control', () => {
    const html = render([
      video(1, { agency_name: 'Agency A' }),
      video(2, { agency_name: 'Agency B' }),
    ])

    assert.doesNotMatch(html, /<select/)
    assert.doesNotMatch(html, /<input/)
    assert.doesNotMatch(html, /role="combobox"/)
    assert.doesNotMatch(html, /role="listbox"/)
  })
})

const count = (html: string, key: string) =>
  Number(new RegExp(`data-testid="tile-${key}-count"[^>]*>(\\d+)<`).exec(html)?.[1])

describe('TalentDashboard — overview', () => {
  const videos = [
    video(1, { status: 'changes_requested' }),
    video(2, { status: 'in_review' }),
    video(3, { status: 'pending_review' }),
    video(4, { status: 'approved' }),
    video(5, { status: 'changes_requested' }),
  ]

  it('shows tile counts for the three groups', () => {
    const html = render(videos)
    assert.equal(count(html, 'needs-you'), 2)
    assert.equal(count(html, 'with-agent'), 2)
    assert.equal(count(html, 'approved'), 1)
  })

  it('lists rows in the three groups, each opening the video page', () => {
    const html = render(videos)
    assert.ok(html.includes('aria-label="Needs you"'))
    assert.ok(html.includes('aria-label="With your agent"'))
    assert.ok(html.includes('aria-label="Approved"'))
    assert.equal(html.match(/data-testid="tracker-row"/g)?.length, 5)
    for (let i = 1; i <= 5; i++) assert.ok(html.includes(`href="/videos/v${i}"`))
  })

  it('omits a group with no videos', () => {
    const html = render([video(1, { status: 'approved' })])
    assert.ok(!html.includes('aria-label="Needs you"'))
    assert.equal(count(html, 'needs-you'), 0)
  })

  it('shows an Upload button when the talent has videos', () => {
    assert.match(render(videos), /<a[^>]*href="\/upload"[^>]*>Upload<\/a>/)
  })

  it('has no "Open to submit" row for a draft', () => {
    assert.ok(!render([video(1, { status: 'draft' })]).includes('Open to submit'))
  })
})

describe('TalentDashboard — first visit', () => {
  it('shows a welcome, how it works and one Upload button, with no tiles', () => {
    const html = render([])
    assert.ok(html.includes('Welcome to Hudo'))
    assert.ok(html.includes('Your agent reviews it and leaves comments'))
    assert.equal(html.match(/href="\/upload"/g)?.length, 1)
    assert.ok(!html.includes('data-testid="tile-needs-you"'))
    assert.ok(!/\bnotes?\b/i.test(html))
  })
})

describe('TalentDashboard — multi-agency and header count', () => {
  const multi = [
    video(1, { status: 'changes_requested', agency_name: 'Agency A' }),
    video(2, { status: 'in_review', unread_count: 4, agency_name: 'Agency B' }),
    video(3, { status: 'approved', unread_count: 2, agency_name: 'Agency B' }),
  ]

  it('shows the Upload button alongside the tiles for talent in 2+ agencies', () => {
    const html = render(multi)
    assert.match(html, /<a[^>]*href="\/upload"[^>]*>Upload<\/a>/)
    assert.ok(html.includes('data-testid="tile-needs-you"'))
    assert.ok(html.includes('Agency A') && html.includes('Agency B'))
  })

  it('the page header count equals the Needs you tile when unread comments sit on other videos', async () => {
    const { groupTalentVideos } = await import('@/components/dashboard/talent/tracker')
    const headerCount = groupTalentVideos(multi).needsYou.length
    assert.equal(headerCount, count(render(multi), 'needs-you'))
    assert.equal(headerCount, 1)
  })
})

describe('TalentDashboard — draft with a version', () => {
  it('sits under With your agent and is not counted in Needs you', () => {
    const html = render([video(1, { status: 'draft' })])
    assert.equal(count(html, 'needs-you'), 0)
    assert.equal(count(html, 'with-agent'), 1)
    assert.ok(html.includes('aria-label="With your agent"'))
    assert.ok(!html.includes('aria-label="Needs you"'))
    assert.ok(html.includes('Uploaded, with your agent'))
    assert.ok(!html.includes('Submitted, waiting for your agent'))
    assert.ok(!html.includes('Not submitted yet'))
  })
})
