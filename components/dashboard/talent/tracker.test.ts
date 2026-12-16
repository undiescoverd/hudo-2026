/**
 * Talent tracker: stage mapping, grouping and row CTA.
 * Run: pnpm exec tsx --test components/dashboard/talent/tracker.test.ts
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { TalentVideo } from '@/lib/talent-dashboard'
import { getRowAction, getRowReason, getTrackerSteps, groupTalentVideos } from './tracker'

const v = (over: Partial<TalentVideo>): TalentVideo => ({
  id: 'v1',
  title: 'T',
  status: 'in_review',
  thumbnail_r2_key: null,
  created_at: '2026-01-01',
  latest_version: 2,
  unread_count: 0,
  ...over,
})

describe('getTrackerSteps', () => {
  it('maps each status to the right current step', () => {
    const now = (s: TalentVideo['status']) => getTrackerSteps(s).findIndex((x) => x.state === 'now')
    assert.equal(now('draft'), 0)
    assert.equal(now('pending_review'), 1)
    assert.equal(now('in_review'), 2)
    assert.equal(now('changes_requested'), 2)
    assert.equal(now('approved'), 3)
  })

  it('marks earlier steps done and later steps todo', () => {
    assert.deepEqual(
      getTrackerSteps('in_review').map((s) => s.state),
      ['done', 'done', 'now', 'todo']
    )
  })

  it('relabels step 3 for changes requested', () => {
    assert.equal(getTrackerSteps('changes_requested')[2].label, 'Changes requested')
    assert.equal(getTrackerSteps('in_review')[2].label, 'In review')
  })
})

describe('groupTalentVideos', () => {
  it('splits into Needs you, With your agent and Approved, keeping order', () => {
    const list = [
      v({ id: 'a', status: 'approved' }),
      v({ id: 'b', status: 'in_review', unread_count: 2 }),
      v({ id: 'c', status: 'changes_requested' }),
      v({ id: 'd', status: 'pending_review' }),
      v({ id: 'e', status: 'changes_requested' }),
    ]
    const g = groupTalentVideos(list)
    assert.deepEqual(
      g.needsYou.map((x) => x.id),
      ['c', 'e']
    )
    assert.deepEqual(
      g.withAgent.map((x) => x.id),
      ['b', 'd']
    )
    assert.deepEqual(
      g.approved.map((x) => x.id),
      ['a']
    )
  })

  it('ignores unread comments: only changes_requested and drafts need the talent', () => {
    const g = groupTalentVideos([
      v({ id: 'a', status: 'in_review', unread_count: 3 }),
      v({ id: 'b', status: 'approved', unread_count: 1 }),
      v({ id: 'c', status: 'changes_requested' }),
    ])
    assert.deepEqual(
      g.needsYou.map((x) => x.id),
      ['c']
    )
  })

  it('puts a draft that has a version under With your agent', () => {
    const g = groupTalentVideos([v({ status: 'draft' })])
    assert.equal(g.needsYou.length, 0)
    assert.equal(g.withAgent.length, 1)
  })
})

describe('getRowAction', () => {
  it('links changes_requested to Upload v{n+1} on /upload?videoId=<id>', () => {
    const a = getRowAction(v({ id: 'abc', status: 'changes_requested', latest_version: 3 }))
    assert.deepEqual(a, { kind: 'link', label: 'Upload v4', href: '/upload?videoId=abc' })
  })

  it('has no upload CTA for non-changes statuses, and a draft reads like a submitted video', () => {
    for (const status of ['draft', 'pending_review', 'in_review', 'approved'] as const) {
      assert.equal(getRowAction(v({ status })).kind, 'none')
    }
  })

  it('offers Read comments when unread', () => {
    const a = getRowAction(v({ status: 'in_review', unread_count: 1 }))
    assert.equal(a.kind === 'link' && a.label, 'Read comments')
  })
})

describe('getRowReason', () => {
  it('does not call a draft "submitted", matching its Uploaded tracker step', () => {
    const video = v({ status: 'draft' })
    assert.equal(getRowReason(video).text, 'Uploaded, with your agent')
    assert.equal(getTrackerSteps('draft').find((s) => s.state === 'now')?.label, 'Uploaded')
  })

  it('counts comments to address for changes_requested', () => {
    assert.equal(
      getRowReason(v({ status: 'changes_requested', unread_count: 1 })).emphasis,
      '1 comment to address'
    )
  })
})

describe('TrackerRow changes_requested link (S4-REVIEW-003)', () => {
  const row = fs.readFileSync(
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'TrackerRow.tsx'),
    'utf8'
  )
  it('the stretched title link goes to the video page for every status', () => {
    assert.match(row, /href=\{`\/videos\/\$\{video\.id\}`\}\s*className="block truncate/)
  })
  it('a changes_requested row keeps the direct upload CTA alongside the row link', () => {
    const a = getRowAction(v({ status: 'changes_requested', id: 'abc', latest_version: 2 }))
    assert.deepEqual(a, { kind: 'link', label: 'Upload v3', href: '/upload?videoId=abc' })
  })
})
