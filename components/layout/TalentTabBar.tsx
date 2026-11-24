'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Home, Upload } from 'lucide-react'
import { isActivePath } from './AppHeader'

const TABS = [
  { label: 'Dashboard', href: '/dashboard', Icon: Home },
  { label: 'Upload', href: '/upload', Icon: Upload },
] as const

/**
 * The tape page (/videos/[id]) has no tab bar: it has a back link and its own
 * sticky comment input at the bottom, which the bar would cover (Paper T7).
 */
export function showTalentTabBar(pathname: string): boolean {
  return !isActivePath(pathname, '/videos')
}

/** Talent phone bottom tab bar (below md). z-30 keeps it under the header (z-40) and cookie banner (z-50). */
export function TalentTabBar() {
  const pathname = usePathname() ?? ''
  if (!showTalentTabBar(pathname)) return null
  return (
    <>
      {/* In-flow spacer the same height as the bar, so page content never sits under it. */}
      <div aria-hidden="true" className="h-[calc(3.5rem+env(safe-area-inset-bottom))] md:hidden" />
      <nav
        aria-label="Primary"
        className="fixed bottom-0 left-0 right-0 z-30 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        <ul className="flex">
          {TABS.map(({ label, href, Icon }) => {
            const active = isActivePath(pathname, href)
            return (
              <li key={href} className="flex-1">
                <Link
                  href={href}
                  aria-current={active ? 'page' : undefined}
                  className={`flex h-14 flex-col items-center justify-center gap-0.5 text-xs ${
                    active ? 'font-medium text-primary' : 'text-muted-foreground'
                  }`}
                >
                  <Icon className="h-5 w-5" aria-hidden="true" />
                  {label}
                </Link>
              </li>
            )
          })}
        </ul>
      </nav>
    </>
  )
}
