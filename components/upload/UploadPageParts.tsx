// React is imported for the tsx test runner's classic JSX transform (renderToStaticMarkup tests).
import React from 'react'
import Link from 'next/link'
import { Button, buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export const NEW_VERSION_HINT =
  'Drag and drop or select an MP4 or MOV file. It goes back to your agent for review.'
export const FIRST_UPLOAD_HINT = 'Drag and drop or select an MP4 or MOV file'

export function UploadHeader({
  isNewVersion,
  targetTitle,
}: {
  isNewVersion: boolean
  targetTitle: string | null
}) {
  return (
    <div className="mb-6">
      <h1 className="text-[26px] font-semibold leading-tight tracking-tight text-gray-900">
        {isNewVersion ? 'Upload new version' : 'Upload video'}
      </h1>
      {isNewVersion && targetTitle && (
        <p className="mt-1 text-sm font-medium text-gray-900">of “{targetTitle}”</p>
      )}
      <p className="mt-1 text-sm text-gray-600">
        {isNewVersion ? NEW_VERSION_HINT : FIRST_UPLOAD_HINT}
      </p>
    </div>
  )
}

/** Shown once an upload has finished (and its title is saved or skipped). Talent only. */
export function UploadSent({
  agencyName,
  videoId,
  isNewVersion,
  onUploadAnother,
}: {
  agencyName: string | null
  videoId: string
  isNewVersion: boolean
  /** Back to the picker for another video. First uploads only: a version belongs to one video. */
  onUploadAnother?: () => void
}) {
  return (
    <div data-testid="upload-sent" role="status" className="space-y-5 py-6 text-center">
      <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-status-approved-bg">
        <svg
          aria-hidden="true"
          className="h-6 w-6 text-status-approved-fg"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
        </svg>
      </span>
      <div className="space-y-1.5">
        <h1 className="text-[26px] font-semibold leading-tight tracking-tight text-gray-900">
          {isNewVersion ? 'New version sent' : 'Sent'}
        </h1>
        <p className="text-sm font-medium text-gray-900">
          {agencyName ? `Sent to ${agencyName}` : 'Sent to your agent'}
        </p>
        <p className="mx-auto max-w-sm text-sm text-gray-600">
          Your agent will review it and leave comments. Its status is on your Dashboard.
        </p>
      </div>
      <div className="flex flex-col items-center justify-center gap-2 sm:flex-row">
        <Link href="/dashboard" className={cn(buttonVariants({ variant: 'primary' }), 'h-[38px]')}>
          Back to Dashboard
        </Link>
        <Link href={`/videos/${videoId}`} className={cn(buttonVariants({ variant: 'ghost' }))}>
          View video
        </Link>
        {!isNewVersion && onUploadAnother && (
          <Button type="button" variant="ghost" onClick={onUploadAnother}>
            Upload another
          </Button>
        )}
      </div>
    </div>
  )
}
