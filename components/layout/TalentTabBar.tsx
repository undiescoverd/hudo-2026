'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Home, Upload } from 'lucide-react'
import { isActivePath } from './AppHeader'

const TABS = [
  { label: 'Dashboard', href: '/dashboard', Icon: Home },
  { label: 'Upload', href: '/upload', Icon: Upload },
] as const

/** Talent phone bottom tab bar (below md). z-30 keeps it under the header (z-40) and cookie banner (z-50). */
export function TalentTabBar() {
  const pathname = usePathname() ?? ''
  return (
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
  )
}
