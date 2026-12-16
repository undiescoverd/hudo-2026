// React is imported for the tsx test runner's classic JSX transform (renderToStaticMarkup tests).
import React from 'react'
import Link from 'next/link'
import { buttonVariants } from '@/components/ui/button'
import { StatusBadge } from '@/lib/video-status'
import { cn } from '@/lib/utils'

/**
 * Where the video page's back link goes (S5-NAV-004). Talent's home is their Dashboard;
 * every other role (and a role that hasn't loaded yet) keeps the Videos library. /videos
 * redirects talent to the Dashboard anyway, so the fallback is safe for any role.
 */
export function backLinkFor(role: string | null): { href: string; label: string } {
  return role === 'talent'
    ? { href: '/dashboard', label: '← Back to Dashboard' }
    : { href: '/videos', label: '← Back to videos' }
}

interface VideoPageBarProps {
  videoId: string
  /** Viewer's role in the video's agency; null until the versions endpoint answers. */
  role: string | null
  /** The video's current status; null until it loads. */
  status: string | null
  canUploadNewVersion: boolean
  /** Changes requested on the viewer's own video: makes the upload button primary. */
  needsResubmit: boolean
  /** Right-hand slot (the agent-only Share control). */
  children?: React.ReactNode
}

export function VideoPageBar({
  videoId,
  role,
  status,
  canUploadNewVersion,
  needsResubmit,
  children,
}: VideoPageBarProps) {
  const back = backLinkFor(role)
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-surface px-5 py-3">
      <div className="flex items-center gap-3">
        <Link
          href={back.href}
          className="text-sm text-faint transition-colors hover:text-foreground"
        >
          {back.label}
        </Link>
        {/* Agents change status with VideoStatusControl below; talent only read it. */}
        {role === 'talent' && status && <StatusBadge status={status} />}
      </div>
      <div className="flex items-center gap-2">
        {canUploadNewVersion && (
          <Link
            href={`/upload?videoId=${videoId}`}
            className={cn(
              buttonVariants({ variant: needsResubmit ? 'primary' : 'ghost' }),
              'h-[34px]',
              !needsResubmit && 'ring-1 ring-inset ring-line hover:bg-surface-2'
            )}
          >
            Upload new version
          </Link>
        )}
        {children}
      </div>
    </div>
  )
}

export function ResubmitBanner() {
  return (
    <div
      data-testid="resubmit-banner"
      role="status"
      className="border-b border-line bg-coral-soft px-5 py-2.5 text-sm font-semibold text-coral-text"
    >
      Changes requested. Upload a new version
    </div>
  )
}
