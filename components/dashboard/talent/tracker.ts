/**
 * Pure helpers for the talent progress tracker (layout C).
 * No React, so the grouping and stage mapping are unit-testable.
 */

import type { TalentVideo } from '@/lib/talent-dashboard'
import type { VideoStatus } from '@/lib/video-status'

export const TRACKER_STEPS = ['Uploaded', 'Submitted', 'In review', 'Approved'] as const

/** Index of the current step in TRACKER_STEPS for each status. */
export const STATUS_STEP: Record<VideoStatus, number> = {
  draft: 0,
  pending_review: 1,
  in_review: 2,
  changes_requested: 2,
  approved: 3,
}

export type StepState = 'done' | 'now' | 'todo'

export type TrackerStep = { label: string; state: StepState }

/** Four-step bar for a status. Step 3 reads "Changes requested" when changes are requested. */
export function getTrackerSteps(status: VideoStatus): TrackerStep[] {
  const current = STATUS_STEP[status]
  return TRACKER_STEPS.map((label, i) => ({
    label: i === 2 && status === 'changes_requested' ? 'Changes requested' : label,
    state: i < current ? 'done' : i === current ? 'now' : 'todo',
  }))
}

/** A video needs the talent when changes are requested, it is still a draft, or it has unread comments. */
export function needsTalent(video: TalentVideo): boolean {
  return video.status === 'changes_requested' || video.status === 'draft' || video.unread_count > 0
}

export type TalentGroups = {
  /** changes_requested (plus any submitted-never draft that has a version). */
  needsYou: TalentVideo[]
  /** pending_review + in_review. */
  withAgent: TalentVideo[]
  approved: TalentVideo[]
}

/**
 * Split into the three overview groups, preserving input order within each.
 * Zero-version drafts are already dropped by getTalentVideos. A draft that does
 * have a version has not reached the agent, so it stays with the talent.
 */
export function groupTalentVideos(videos: TalentVideo[]): TalentGroups {
  const groups: TalentGroups = { needsYou: [], withAgent: [], approved: [] }
  for (const v of videos) {
    if (v.status === 'changes_requested' || v.status === 'draft') groups.needsYou.push(v)
    else if (v.status === 'approved') groups.approved.push(v)
    else groups.withAgent.push(v)
  }
  return groups
}

/** The "why" line under the title. `emphasis` is rendered in coral text. */
export function getRowReason(video: TalentVideo): { emphasis?: string; text: string } {
  const n = video.unread_count
  const newComments = `${n} new comment${n === 1 ? '' : 's'}`
  switch (video.status) {
    case 'changes_requested':
      return {
        emphasis: n ? `${n} comment${n === 1 ? '' : 's'} to address` : 'Comments to address',
        text: '',
      }
    case 'draft':
      return { emphasis: 'Not submitted yet', text: '' }
    case 'pending_review':
      return { text: 'Submitted, waiting for your agent' }
    case 'in_review':
      return n
        ? { emphasis: newComments, text: 'your agent is reviewing' }
        : { text: 'Your agent is reviewing' }
    case 'approved':
      return n ? { emphasis: newComments, text: 'approved' } : { text: 'Approved, nothing to do' }
  }
}

export type RowAction =
  | { kind: 'link'; label: string; href: string }
  | { kind: 'none'; label: string }

/** Next-step CTA. Changes requested uploads the next version (which auto-submits). */
export function getRowAction(video: TalentVideo): RowAction {
  if (video.status === 'changes_requested') {
    return {
      kind: 'link',
      label: `Upload v${video.latest_version + 1}`,
      href: `/upload?videoId=${video.id}`,
    }
  }
  if (video.unread_count > 0) {
    return { kind: 'link', label: 'Read comments', href: `/videos/${video.id}` }
  }
  return {
    kind: 'none',
    label:
      video.status === 'approved'
        ? 'Done'
        : video.status === 'draft'
          ? 'Draft'
          : 'Waiting on agent',
  }
}
