import type { SupabaseClient } from '@supabase/supabase-js'
import * as Sentry from '@sentry/nextjs'
import { sendEmail as defaultSendEmail } from '@/lib/email'
import {
  renderCommentsBatchEmail,
  type CommentEntry,
  type VideoGroup,
} from '@/lib/email-templates/comments-batch'
import { renderStatusChangeEmail } from '@/lib/email-templates/status-change'
import { createAdminClient } from '@/lib/supabase-admin'
import { isEmailLike } from '@/lib/video-status'
import { isValidUUID } from '@/lib/validation'

/**
 * Inserts one notification row per eligible agency member (excluding the comment author).
 * Talent users are only notified if the video belongs to them (`talent_id`).
 * Caller wraps in .catch() — this function must not throw.
 */
export async function enqueueCommentNotification({
  agencyId,
  videoId,
  commentId,
  commentAuthorId,
}: {
  agencyId: string
  videoId: string
  commentId: string
  commentAuthorId: string
}): Promise<void> {
  let admin: SupabaseClient
  try {
    admin = createAdminClient()
  } catch (err) {
    console.error('[notifications:enqueue] Config error:', err)
    return
  }

  // Fetch video to know which talent owns it
  const { data: video, error: videoErr } = await admin
    .from('videos')
    .select('talent_id')
    .eq('id', videoId)
    .single()
  if (videoErr) {
    console.error('[notifications:enqueue] Failed to fetch video:', videoErr)
    return
  }

  const { data: members, error } = await admin
    .from('memberships')
    .select('user_id, role')
    .eq('agency_id', agencyId)
    .neq('user_id', commentAuthorId)

  if (error) {
    console.error('[notifications:enqueue] Failed to fetch members:', error)
    return
  }

  if (!members?.length) return

  // Talent members only receive notifications for their own video
  const eligible = members.filter((m) => m.role !== 'talent' || m.user_id === video.talent_id)
  if (!eligible.length) return

  const rows = eligible.map((m) => ({
    agency_id: agencyId,
    recipient_id: m.user_id,
    type: 'new_comment' as const,
    video_id: videoId,
    comment_id: commentId,
  }))

  const { error: insertError } = await admin.from('notifications').insert(rows)
  if (insertError) {
    console.error('[notifications:enqueue] Insert failed:', insertError)
  }
}

/**
 * Inserts one 'status_changed' notification per eligible agency member when a
 * talent self-upload auto-flips a video to pending_review. Modeled directly on
 * enqueueCommentNotification above (admin client via createAdminClient inside
 * try/catch; must never throw — caller uses .catch() anyway).
 *
 * Recipients: agency members where role !== 'talent', excluding the uploader.
 * `deps.admin` mirrors the injectable-client pattern already used by
 * batchAndSendNotifications below — it exists only so unit tests can stub the
 * Supabase client (no ESM module-mocking is set up for this test runner); real
 * call sites never pass it and get createAdminClient() as usual.
 */
export async function enqueueUploadNotification(
  {
    agencyId,
    videoId,
    uploaderId,
  }: {
    agencyId: string
    videoId: string
    uploaderId: string
  },
  deps?: { admin?: SupabaseClient }
): Promise<void> {
  let admin: SupabaseClient
  try {
    admin = deps?.admin ?? createAdminClient()
  } catch (err) {
    console.error('[notifications:enqueueUpload] Config error:', err)
    return
  }

  const { data: members, error } = await admin
    .from('memberships')
    .select('user_id, role')
    .eq('agency_id', agencyId)
    .neq('user_id', uploaderId)

  if (error) {
    console.error('[notifications:enqueueUpload] Failed to fetch members:', error)
    return
  }

  if (!members?.length) return

  const eligible = members.filter((m) => m.role !== 'talent')
  if (!eligible.length) return

  const rows = eligible.map((m) => ({
    agency_id: agencyId,
    recipient_id: m.user_id,
    type: 'status_changed' as const,
    video_id: videoId,
    comment_id: null,
  }))

  const { error: insertError } = await admin.from('notifications').insert(rows)
  if (insertError) {
    console.error('[notifications:enqueueUpload] Insert failed:', insertError)
  }
}

/**
 * Inserts one 'guest_viewed' bell notification for the agent who created a guest
 * link, on the link's first watch only (S5-GUEST-004, GH #170). The caller decides
 * "first" from the atomic increment_guest_link_view result.
 *
 * Privacy: the payload is just a display message built from the video title. No guest identity, IP, user agent,
 * link or token is ever included. Skips silently if the creator is no longer a
 * member of the agency (left, or erased). Must not throw.
 */
export async function enqueueGuestViewNotification(
  {
    agencyId,
    videoId,
    creatorId,
    videoTitle,
  }: {
    agencyId: string
    videoId: string
    creatorId: string
    videoTitle?: string | null
  },
  deps?: { admin?: SupabaseClient }
): Promise<void> {
  let admin: SupabaseClient
  try {
    admin = deps?.admin ?? createAdminClient()
  } catch (err) {
    console.error('[notifications:enqueueGuestView] Config error:', err)
    return
  }

  const { data: member, error: memberErr } = await admin
    .from('memberships')
    .select('user_id')
    .eq('agency_id', agencyId)
    .eq('user_id', creatorId)
    .maybeSingle()
  if (memberErr) {
    console.error('[notifications:enqueueGuestView] Membership lookup failed:', memberErr.message)
    Sentry.captureException(
      new Error(`guest-view notify: membership lookup failed: ${memberErr.message}`)
    )
    return
  }
  if (!member) return

  const { error: insertError } = await admin.from('notifications').insert({
    agency_id: agencyId,
    recipient_id: creatorId,
    type: 'guest_viewed',
    video_id: videoId,
    comment_id: null,
    // Stored as the display line (the panel shows `message` as the title for this
    // type). The video title is internal and only the link creator sees it.
    payload: {
      message: videoTitle?.trim()
        ? `Guest watched ${videoTitle.trim()}`
        : 'A guest watched your shared video.',
    },
  })
  if (insertError) {
    console.error('[notifications:enqueueGuestView] Insert failed:', insertError.message)
    Sentry.captureException(new Error(`guest-view notify: insert failed: ${insertError.message}`))
  }
}

export type TalentStatusNotice = 'changes_requested' | 'approved' | 'in_review'

export function talentStatusMessage(status: TalentStatusNotice, title: string): string {
  switch (status) {
    case 'changes_requested':
      return `Changes requested on ${title}`
    case 'approved':
      return `${title} was approved`
    case 'in_review':
      return `Your agent is reviewing ${title}`
  }
}

/**
 * Tells the video's talent that an agent changed its status (S5-NOTIF-001).
 * Always a bell row (type 'status_changed', payload.message is the display line).
 * changes_requested and approved also email straight away (awaited by the caller, since
 * Vercel freezes the function at response time) unless notification_preferences.email_enabled
 * is false; in_review (automatic on first open) is bell only. An instantly emailed row is
 * stamped sent_at; the digest only reads type 'new_comment' and sent_at IS NULL, so it never
 * re-sends these. Never throws: failures are logged and sent to Sentry; the status stands.
 */
export async function notifyTalentOfStatusChange(
  {
    agencyId,
    videoId,
    videoTitle,
    talentId,
    actorId,
    actorName,
    status,
  }: {
    agencyId: string
    videoId: string
    videoTitle?: string | null
    talentId: string | null
    actorId: string
    actorName: string
    status: TalentStatusNotice
  },
  deps?: { admin?: SupabaseClient; emailSender?: typeof defaultSendEmail }
): Promise<void> {
  if (!talentId || talentId === actorId) return
  try {
    const admin = deps?.admin ?? createAdminClient()
    const emailSender = deps?.emailSender ?? defaultSendEmail
    const title = videoTitle?.trim() || 'your video'
    // The route falls back to the agent's email or id when they have no full name; never
    // put either in the talent's email.
    const agentLabel =
      actorName.trim() && !isEmailLike(actorName) && !isValidUUID(actorName.trim())
        ? actorName.trim()
        : 'Your agent'

    const { data: row, error: insertError } = await admin
      .from('notifications')
      .insert({
        agency_id: agencyId,
        recipient_id: talentId,
        type: 'status_changed',
        video_id: videoId,
        comment_id: null,
        payload: { message: talentStatusMessage(status, title), new_status: status },
      })
      .select('id')
      .single()
    if (insertError) {
      console.error('[notifications:talentStatus] Insert failed:', insertError.message)
      Sentry.captureException(
        new Error(`talent status notify: insert failed: ${insertError.message}`)
      )
      return
    }
    if (status === 'in_review') return

    const [prefRes, userRes] = await Promise.all([
      admin
        .from('notification_preferences')
        .select('email_enabled')
        .eq('user_id', talentId)
        .maybeSingle(),
      admin.from('users').select('email, full_name').eq('id', talentId).maybeSingle(),
    ])
    if (prefRes.data?.email_enabled === false) return
    const email = userRes.data?.email as string | undefined
    if (!email) return

    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'
    const rendered = renderStatusChangeEmail({
      recipientName: (userRes.data?.full_name as string) || 'there',
      videoTitle: title,
      agentName: agentLabel,
      status,
      videoUrl: `${appUrl}/videos/${videoId}`,
    })
    await emailSender({
      to: email,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    })
    const { error: stampError } = await admin
      .from('notifications')
      .update({ sent_at: new Date().toISOString() })
      .eq('id', row.id as string)
    if (stampError) {
      console.error('[notifications:talentStatus] sent_at stamp failed:', stampError.message)
    }
  } catch (err) {
    // Class label + error name only: provider messages can echo the recipient's address.
    const errName = err instanceof Error ? err.name : 'UnknownError'
    console.error(`[notifications:talentStatus] talent status email failed (${errName})`)
    Sentry.captureException(new Error(`talent status email failed (${errName})`))
  }
}

export type BatchSendDeps = {
  admin?: SupabaseClient
  emailSender?: typeof defaultSendEmail
}

export type BatchSendResult = { sent: number; errors: number }

/**
 * Cron-driven batch sender. Fetches all unsent new_comment notifications, groups
 * by recipient, respects each user's batch_window_minutes (default 15), and sends
 * one digest email per recipient. Sets sent_at only after a successful send.
 */
export async function batchAndSendNotifications(deps?: BatchSendDeps): Promise<BatchSendResult> {
  const admin = deps?.admin ?? createAdminClient()
  const emailSender = deps?.emailSender ?? defaultSendEmail

  const { data: unsent, error: fetchErr } = await admin
    .from('notifications')
    .select('id, recipient_id, video_id, comment_id, created_at, agency_id')
    .is('sent_at', null)
    .eq('type', 'new_comment')

  if (fetchErr) {
    console.error('[notifications:batch] Fetch failed:', fetchErr)
    return { sent: 0, errors: 1 }
  }

  if (!unsent?.length) return { sent: 0, errors: 0 }

  const recipientIds = [...new Set(unsent.map((n) => n.recipient_id))]

  const [prefsRes, recipientsRes] = await Promise.all([
    admin
      .from('notification_preferences')
      .select('user_id, email_enabled, batch_window_minutes')
      .in('user_id', recipientIds),
    admin.from('users').select('id, email, full_name').in('id', recipientIds),
  ])

  const prefs = prefsRes.data ?? []
  const recipients = recipientsRes.data ?? []
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'
  const now = Date.now()
  let sent = 0
  let errors = 0

  for (const recipientId of recipientIds) {
    const pref = prefs.find((p) => p.user_id === recipientId)
    if (pref?.email_enabled === false) continue

    const windowMs = (pref?.batch_window_minutes ?? 15) * 60_000

    const due = unsent.filter(
      (n) => n.recipient_id === recipientId && now - new Date(n.created_at).getTime() >= windowMs
    )
    if (!due.length) continue

    const videoIds = [...new Set(due.map((n) => n.video_id).filter(Boolean))]
    const commentIds = [...new Set(due.map((n) => n.comment_id).filter(Boolean))]

    if (!videoIds.length) continue

    const [videosRes, commentsRes] = await Promise.all([
      admin.from('videos').select('id, title').in('id', videoIds),
      commentIds.length
        ? admin
            .from('comments')
            .select('id, content, timestamp_seconds, user_id')
            .in('id', commentIds)
            .is('deleted_at', null)
        : Promise.resolve({ data: [], error: null }),
    ])

    const videos = videosRes.data ?? []
    const comments = commentsRes.data ?? []
    const commenterIds = [...new Set(comments.map((c) => c.user_id))]

    const commenterMap: Record<string, string> = {}
    if (commenterIds.length) {
      const { data: commenters } = await admin
        .from('users')
        .select('id, full_name')
        .in('id', commenterIds)
      for (const u of commenters ?? []) {
        commenterMap[u.id] = u.full_name
      }
    }

    const videoGroups: VideoGroup[] = videos
      .map((v) => {
        const vComments: CommentEntry[] = due
          .filter((n) => n.video_id === v.id)
          .flatMap((n) => {
            const c = comments.find((c) => c.id === n.comment_id)
            if (!c) return []
            return [
              {
                authorName: commenterMap[c.user_id] ?? 'Unknown',
                content: c.content as string,
                timestampSeconds: c.timestamp_seconds ?? undefined,
              },
            ]
          })
        return {
          title: v.title as string,
          videoUrl: `${appUrl}/videos/${v.id}`,
          comments: vComments,
        }
      })
      .filter((g) => g.comments.length > 0)

    if (!videoGroups.length) continue

    const recipient = recipients.find((r) => r.id === recipientId)
    if (!recipient?.email) continue

    try {
      const html = renderCommentsBatchEmail({
        recipientName: (recipient.full_name as string) ?? 'there',
        videos: videoGroups,
      })
      await emailSender({
        to: recipient.email as string,
        subject: 'New comments on your Hudo videos',
        html,
      })
      const { error: updateErr } = await admin
        .from('notifications')
        .update({ sent_at: new Date().toISOString() })
        .in(
          'id',
          due.map((n) => n.id)
        )
      if (updateErr) {
        console.error(
          `[notifications:batch] sent_at stamp failed for ${recipientId} — will retry next tick:`,
          updateErr
        )
        errors++
      } else {
        sent++
      }
    } catch (err) {
      console.error(`[notifications:batch] Send failed for ${recipientId}:`, err)
      errors++
      // Leave sent_at = NULL — retry next tick
    }
  }

  return { sent, errors }
}
