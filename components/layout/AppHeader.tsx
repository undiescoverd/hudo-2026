'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { ChevronDown, Menu } from 'lucide-react'
import { NotificationBell } from '@/components/notifications/NotificationBell'
import { isBillingEnabled } from '@/lib/feature-flags'
import { MobileMenu, MOBILE_MENU_ID } from './MobileMenu'

type Props = {
  displayName: string
  role: string
  /** Owner, or an admin agent the owner granted billing access to (lib/billing-access). */
  hasBillingAccess: boolean
}

// ---------------------------------------------------------------------------
// Pure nav rules (exported for tests and the tab bar)
// ---------------------------------------------------------------------------

export function isActivePath(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(href + '/')
}

const STAFF_ROLES: ReadonlySet<string> = new Set(['owner', 'admin_agent', 'agent'])

/**
 * Explicit role set (never `roleAtLeast`, which fails open). Anything that is not a known staff
 * role, including talent and unknown roles, gets the minimal talent-style header.
 */
export function isStaffRole(role: string): boolean {
  return STAFF_ROLES.has(role)
}

/**
 * Billing link rule (S5-ADMIN-001, unchanged): billing enabled and the user has billing access
 * (owner, or an admin agent granted `can_manage_billing`). Staff headers only.
 */
export function showBillingLink(
  role: string,
  billingEnabled: boolean,
  hasBillingAccess: boolean
): boolean {
  return isStaffRole(role) && billingEnabled && hasBillingAccess
}

/** Settings is active on every /settings/* page except /settings/billing (Billing owns that one). */
export function isSettingsActive(pathname: string): boolean {
  return isActivePath(pathname, '/settings') && !isActivePath(pathname, '/settings/billing')
}

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  const letters = parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : parts[0][0]
  return letters.toUpperCase()
}

const NAV_ACTIVE = 'rounded-md bg-surface-2 px-3 py-1.5 text-sm font-medium text-foreground'
const NAV_IDLE =
  'rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors'
const LINK_ACTIVE = 'text-sm font-medium text-foreground'
const LINK_IDLE = 'text-sm text-muted-foreground hover:text-foreground transition-colors'

function Logo() {
  return (
    <Link
      href="/dashboard"
      className="font-display text-[20px] font-semibold tracking-[-0.02em] text-foreground"
    >
      Hudo
    </Link>
  )
}

export function AppHeader({ displayName, role, hasBillingAccess }: Props) {
  const pathname = usePathname() ?? ''
  const isTalent = !isStaffRole(role)
  const showBilling = showBillingLink(role, isBillingEnabled(), hasBillingAccess)

  const activeAt = (href: string) => isActivePath(pathname, href)
  const settingsActive = isSettingsActive(pathname)
  const billingActive = activeAt('/settings/billing')

  const [menuOpen, setMenuOpen] = useState(false)
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  const closeMenu = useCallback(() => {
    setMenuOpen(false)
    menuButtonRef.current?.focus()
  }, [])

  // Close the sheet on route change (without stealing focus from the new page).
  useEffect(() => {
    setMenuOpen(false)
  }, [pathname])

  const pill = (href: string, label: string) => (
    <Link
      href={href}
      aria-current={activeAt(href) ? 'page' : undefined}
      className={activeAt(href) ? NAV_ACTIVE : NAV_IDLE}
    >
      {label}
    </Link>
  )

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-surface">
      <div className="max-w-7xl mx-auto px-4 h-14 flex items-center gap-6">
        <Logo />

        {/* Talent phones use the bottom tab bar instead of these pills */}
        <nav aria-label="Main" className="hidden md:flex items-center gap-1">
          {pill('/dashboard', 'Dashboard')}
          {isTalent ? pill('/upload', 'Upload') : pill('/videos', 'Videos')}
        </nav>

        <div className="ml-auto flex items-center gap-3">
          {isTalent ? (
            <>
              <NotificationBell />
              <TalentNameMenu displayName={displayName} pathname={pathname} />
            </>
          ) : (
            <>
              <span className="text-sm text-muted-foreground hidden md:block">{displayName}</span>
              <NotificationBell />
              {showBilling && (
                <Link
                  href="/settings/billing"
                  aria-current={billingActive ? 'page' : undefined}
                  className={`hidden md:block ${billingActive ? LINK_ACTIVE : LINK_IDLE}`}
                >
                  Billing
                </Link>
              )}
              <Link
                href="/settings"
                aria-current={settingsActive ? 'page' : undefined}
                className={`hidden md:block ${settingsActive ? LINK_ACTIVE : LINK_IDLE}`}
              >
                Settings
              </Link>
              <form action="/api/auth/signout" method="POST" className="hidden md:block">
                <button
                  type="submit"
                  className="rounded-md border border-line px-3 py-1 text-sm text-muted-foreground hover:text-foreground transition-colors"
                >
                  Sign out
                </button>
              </form>
              <button
                ref={menuButtonRef}
                type="button"
                aria-label="Open menu"
                aria-expanded={menuOpen}
                aria-controls={MOBILE_MENU_ID}
                onClick={() => setMenuOpen((o) => !o)}
                className="md:hidden flex h-9 w-9 items-center justify-center rounded-md border border-line text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Menu className="h-4 w-4" aria-hidden="true" />
              </button>
            </>
          )}
        </div>
      </div>

      {!isTalent && (
        <MobileMenu
          open={menuOpen}
          onClose={closeMenu}
          displayName={displayName}
          showBilling={showBilling}
          isActive={(href) =>
            href === '/settings'
              ? settingsActive
              : href === '/settings/billing'
                ? billingActive
                : activeAt(href)
          }
        />
      )}
    </header>
  )
}

/** Talent name menu: avatar + name + chevron (avatar only on phones) opening Settings / Sign out. */
function TalentNameMenu({ displayName, pathname }: { displayName: string; pathname: string }) {
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const firstItemRef = useRef<HTMLAnchorElement>(null)
  const settingsActive = isSettingsActive(pathname)

  const close = useCallback((restoreFocus: boolean) => {
    setOpen(false)
    if (restoreFocus) buttonRef.current?.focus()
  }, [])

  useEffect(() => {
    setOpen(false)
  }, [pathname])

  useEffect(() => {
    if (!open) return
    firstItemRef.current?.focus()
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') close(true)
    }
    function onDown(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) close(false)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onDown)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onDown)
    }
  }, [open, close])

  return (
    <div
      ref={containerRef}
      className="relative"
      onBlur={(e) => {
        // Tabbing out of the open panel closes it.
        if (open && !containerRef.current?.contains(e.relatedTarget as Node | null)) close(false)
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-label="Account menu"
        aria-expanded={open}
        aria-controls="talent-name-menu"
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 rounded-md p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span
          aria-hidden="true"
          className="flex h-8 w-8 items-center justify-center rounded-full bg-surface-2 text-xs font-medium text-foreground"
        >
          {initialsOf(displayName)}
        </span>
        <span className="hidden md:block text-sm text-muted-foreground">{displayName}</span>
        <ChevronDown className="hidden md:block h-4 w-4 text-faint" aria-hidden="true" />
      </button>
      {open && (
        <div
          id="talent-name-menu"
          className="absolute right-0 mt-1 w-44 rounded-md border border-line bg-surface p-1 shadow-lg"
        >
          <Link
            ref={firstItemRef}
            href="/settings"
            onClick={() => close(false)}
            aria-current={settingsActive ? 'page' : undefined}
            className={`block rounded-md px-3 py-2 text-sm hover:bg-surface-2 ${
              settingsActive ? 'font-medium text-foreground' : 'text-muted-foreground'
            }`}
          >
            Settings
          </Link>
          <form action="/api/auth/signout" method="POST">
            <button
              type="submit"
              className="block w-full rounded-md px-3 py-2 text-left text-sm text-muted-foreground hover:bg-surface-2"
            >
              Sign out
            </button>
          </form>
        </div>
      )}
    </div>
  )
}
