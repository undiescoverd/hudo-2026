import type { RenderedEmail } from './erasure-confirmation'

export type EmailedStatus = 'changes_requested' | 'approved'

export interface StatusChangeEmailData {
  recipientName: string
  videoTitle: string
  agentName: string
  status: EmailedStatus
  videoUrl: string
}

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** Instant email to the owning talent when an agent sets Changes requested or Approved. */
export function renderStatusChangeEmail({
  recipientName,
  videoTitle,
  agentName,
  status,
  videoUrl,
}: StatusChangeEmailData): RenderedEmail {
  const subject =
    status === 'approved' ? `${videoTitle} was approved` : `Changes requested on ${videoTitle}`
  const body =
    status === 'approved'
      ? `${agentName} approved ${videoTitle}.`
      : `${agentName} requested changes on ${videoTitle}. Open the video to see their comments.`

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="font-family:sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#111827">
  <h2 style="margin:0 0 12px;font-size:20px">${esc(subject)}</h2>
  <p style="margin:0 0 16px;color:#374151">Hi ${esc(recipientName)},</p>
  <p style="margin:0 0 16px;color:#374151">${esc(body)}</p>
  <p style="margin:0 0 16px"><a href="${esc(videoUrl)}" style="color:#2563eb">Open the video</a></p>
</body>
</html>`

  return { subject, html, text: `Hi ${recipientName},\n\n${body}\n\n${videoUrl}\n` }
}
