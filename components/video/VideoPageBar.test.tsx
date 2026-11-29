/**
 * VideoPageBar: back link per role, talent status pill, resubmit CTA (S5-NAV-004).
 *
 * Run: npx tsx --test components/video/VideoPageBar.test.tsx
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ResubmitBanner, VideoPageBar, backLinkFor } from './VideoPageBar'

type BarProps = React.ComponentProps<typeof VideoPageBar>

function render(over: Partial<BarProps> = {}) {
  return renderToStaticMarkup(
    React.createElement(VideoPageBar, {
      videoId: 'vid-1',
      role: 'talent',
      status: 'in_review',
      canUploadNewVersion: false,
      needsResubmit: false,
      ...over,
    })
  )
}

describe('VideoPageBar back link', () => {
  it('sends talent to their Dashboard', () => {
    const html = render({ role: 'talent' })
    assert.match(html, /href="\/dashboard"[^>]*>← Back to Dashboard</)
    assert.doesNotMatch(html, /Back to videos/)
  })

  for (const role of ['owner', 'admin_agent', 'agent']) {
    it(`keeps ${role} on the Videos library`, () => {
      const html = render({ role })
      assert.match(html, /href="\/videos"[^>]*>← Back to videos</)
      assert.doesNotMatch(html, /Back to Dashboard/)
    })
  }

  it('falls back to Videos while the role is unknown (/videos redirects talent home)', () => {
    assert.deepEqual(backLinkFor(null), { href: '/videos', label: '← Back to videos' })
  })
})

describe('VideoPageBar status pill', () => {
  const labels: Record<string, string> = {
    draft: 'Draft',
    pending_review: 'Pending review',
    in_review: 'In review',
    changes_requested: 'Changes requested',
    approved: 'Approved',
  }
  for (const [status, label] of Object.entries(labels)) {
    it(`shows the ${label} pill to talent`, () => {
      assert.match(render({ role: 'talent', status }), new RegExp(`>${label}</span>`))
    })
  }

  it('shows no pill to agents (they have the status control) or before the status loads', () => {
    assert.doesNotMatch(render({ role: 'agent', status: 'approved' }), /rounded-full/)
    assert.doesNotMatch(render({ role: 'talent', status: null }), /rounded-full/)
  })
})

describe('VideoPageBar upload CTA', () => {
  it('hides Upload new version unless the viewer may upload', () => {
    assert.doesNotMatch(render({ canUploadNewVersion: false }), /Upload new version/)
  })

  it('links to the upload page for this video', () => {
    const html = render({ canUploadNewVersion: true })
    assert.match(html, /href="\/upload\?videoId=vid-1"[^>]*>Upload new version</)
  })

  it('is the primary (coral) button on Changes requested, ghost otherwise', () => {
    const primary = render({ canUploadNewVersion: true, needsResubmit: true })
    const ghost = render({ canUploadNewVersion: true, needsResubmit: false })
    assert.notEqual(
      primary.match(/<a [^>]*>Upload new version/)?.[0],
      ghost.match(/<a [^>]*>Upload new version/)?.[0]
    )
    assert.match(ghost, /ring-1 ring-inset/)
    assert.doesNotMatch(primary, /ring-1 ring-inset/)
  })

  it('renders the slot content (Share) beside it', () => {
    const html = renderToStaticMarkup(
      React.createElement(
        VideoPageBar,
        {
          videoId: 'v',
          role: 'agent',
          status: null,
          canUploadNewVersion: false,
          needsResubmit: false,
        },
        React.createElement('span', null, 'share-slot')
      )
    )
    assert.match(html, /share-slot/)
  })

  it('has a resubmit banner with the call to action text', () => {
    const html = renderToStaticMarkup(React.createElement(ResubmitBanner))
    assert.match(html, /Changes requested\. Upload a new version/)
    assert.match(html, /role="status"/)
  })
})
