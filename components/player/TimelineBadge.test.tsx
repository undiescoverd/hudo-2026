import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { TimelineBadge } from '@/components/player/TimelineBadge'
import type { Comment } from '@/lib/comments'

const base: Comment = {
  id: 'c1',
  videoVersionId: 'v1',
  agencyId: 'a1',
  userId: 'u1',
  content: 'Great energy here',
  commentType: 'point',
  timestampSeconds: 75,
  endTimestampSeconds: null,
  parentId: null,
  resolved: false,
  resolvedAt: null,
  resolvedBy: null,
  deletedAt: null,
  createdAt: '2026-01-01T00:00:00Z',
  authorName: 'Ann',
  authorAvatarUrl: null,
}

const render = (comment: Comment) =>
  renderToStaticMarkup(createElement(TimelineBadge, { comment, duration: 100, onSeek: () => {} }))

const labelOf = (html: string) => {
  const match = html.match(/aria-label="([^"]*)"/)
  assert.ok(match, `expected an aria-label in: ${html}`)
  return match[1]
}

describe('TimelineBadge accessible name', () => {
  it('labels a point comment with its timecode and content', () => {
    assert.equal(labelOf(render(base)), 'Comment at 1:15: Great energy here')
  })

  it('labels a range comment with its start and end timecodes', () => {
    const html = render({
      ...base,
      commentType: 'range',
      timestampSeconds: 10,
      endTimestampSeconds: 20,
    })
    assert.equal(labelOf(html), 'Comment from 0:10 to 0:20: Great energy here')
  })

  it('cuts the content at 50 characters', () => {
    const long = 'x'.repeat(80)
    const label = labelOf(render({ ...base, content: long }))
    assert.equal(label, `Comment at 1:15: ${'x'.repeat(50)}`)
  })

  it('appends the resolved suffix to a resolved comment', () => {
    const label = labelOf(render({ ...base, resolved: true }))
    assert.equal(label, 'Comment at 1:15: Great energy here (resolved)')
  })

  it('keeps the title tooltip alongside the aria-label', () => {
    const html = render(base)
    assert.match(html, /title="Great energy here"/)
  })
})
