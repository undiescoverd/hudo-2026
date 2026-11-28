/**
 * TalentDashboard — the talent's overview (S5-NAV-003, v3 layout C).
 * Server-component-safe. Receives pre-fetched videos prop from the page.
 * Three tiles (Needs you / With your agent / Approved) over the same three
 * groups of tracker rows. First visit shows a welcome and one Upload button.
 */

// React is imported for the tsx test runner's classic JSX transform (renderToStaticMarkup tests).
import React from 'react'
import Link from 'next/link'
import { buttonVariants } from '@/components/ui/button'
import { TrackerRow } from './talent/TrackerRow'
import { OverviewTiles } from './talent/OverviewTiles'
import { groupTalentVideos } from './talent/tracker'
import type { TalentVideo } from '@/lib/talent-dashboard'

type Props = {
  videos: TalentVideo[]
}

const HOW_IT_WORKS = [
  'Upload your video.',
  'Your agent reviews it and leaves comments.',
  'You get changes to make, or an approval.',
]

function GroupLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="border-b border-line bg-background px-4 py-2.5 text-[11.5px] font-medium uppercase tracking-[0.06em] text-faint">
      {children}
    </div>
  )
}

function Group({ label, videos }: { label: string; videos: TalentVideo[] }) {
  if (videos.length === 0) return null
  return (
    <section aria-label={label}>
      <GroupLabel>
        {label} · {videos.length}
      </GroupLabel>
      <ul>
        {videos.map((video) => (
          <TrackerRow key={video.id} video={video} />
        ))}
      </ul>
    </section>
  )
}

export function TalentDashboard({ videos }: Props) {
  if (videos.length === 0) {
    return (
      <div
        data-testid="talent-welcome"
        className="flex flex-col items-center justify-center gap-4 py-20 text-center"
      >
        <h2 className="text-xl font-semibold tracking-tight">Welcome to Hudo</h2>
        <p className="max-w-sm text-sm text-muted-foreground">
          Send your agent a video and get their comments in one place.
        </p>
        <ol className="max-w-sm list-inside list-decimal space-y-1 text-left text-sm text-muted-foreground">
          {HOW_IT_WORKS.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <Link href="/upload" className={buttonVariants({ variant: 'primary' })}>
          Upload
        </Link>
      </div>
    )
  }

  const { needsYou, withAgent, approved } = groupTalentVideos(videos)

  return (
    <div className="space-y-5">
      <div className="flex justify-end">
        <Link href="/upload" className={buttonVariants({ variant: 'primary' })}>
          Upload
        </Link>
      </div>
      <OverviewTiles
        needsYou={needsYou.length}
        withAgent={withAgent.length}
        approved={approved.length}
      />
      <div className="overflow-hidden rounded-xl bg-surface shadow-[inset_0_0_0_1px_var(--line)]">
        <Group label="Needs you" videos={needsYou} />
        <Group label="With your agent" videos={withAgent} />
        <Group label="Approved" videos={approved} />
      </div>
    </div>
  )
}
