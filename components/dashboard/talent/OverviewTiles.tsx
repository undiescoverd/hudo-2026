/**
 * OverviewTiles — the three counts at the top of the talent Dashboard (S5-NAV-003).
 * Server-component-safe.
 */

// React is imported for the tsx test runner's classic JSX transform (renderToStaticMarkup tests).
import React from 'react'
import { cn } from '@/lib/utils'

type Props = {
  needsYou: number
  withAgent: number
  approved: number
}

export function OverviewTiles({ needsYou, withAgent, approved }: Props) {
  const tiles = [
    { key: 'needs-you', label: 'Needs you', count: needsYou, accent: needsYou > 0 },
    { key: 'with-agent', label: 'With your agent', count: withAgent, accent: false },
    { key: 'approved', label: 'Approved', count: approved, accent: false },
  ]
  return (
    <ul aria-label="Overview" className="grid grid-cols-3 gap-3">
      {tiles.map((t) => (
        <li
          key={t.key}
          data-testid={`tile-${t.key}`}
          className="rounded-xl bg-surface px-4 py-3.5 shadow-[inset_0_0_0_1px_var(--line)]"
        >
          <p className="text-[11.5px] font-medium uppercase tracking-[0.06em] text-faint">
            {t.label}
          </p>
          <p
            data-testid={`tile-${t.key}-count`}
            className={cn(
              'mt-1 text-2xl font-semibold tracking-tight',
              t.accent && 'text-coral-text'
            )}
          >
            {t.count}
          </p>
        </li>
      ))}
    </ul>
  )
}
