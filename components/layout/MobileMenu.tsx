'use client'

import { useEffect, useRef } from 'react'
import Link from 'next/link'
import { X } from 'lucide-react'

export const MOBILE_MENU_ID = 'mobile-menu'

type Props = {
  open: boolean
  onClose: () => void
  /** Called when a link is followed; defaults to onClose. Lets the header skip restoring focus. */
  onNavigate?: () => void
  displayName: string
  /** Whether to list Billing (owner-only; computed by the header). */
  showBilling: boolean
  /** Which nav entry is active — computed by the header so rules live in one place. */
  isActive: (href: string) => boolean
}

/** Agent menu sheet shown below md: Dashboard, Videos, Settings, Billing, Sign out. */
export function MobileMenu({
  open,
  onClose,
  onNavigate,
  displayName,
  showBilling,
  isActive,
}: Props) {
  const closeRef = useRef<HTMLButtonElement>(null)
  const sheetRef = useRef<HTMLDivElement>(null)

  // Focus moves into the sheet on open and Tab stays inside it (aria-modal);
  // Escape closes it, and so does widening past md, where the sheet is hidden.
  useEffect(() => {
    if (!open) return
    closeRef.current?.focus()
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onClose()
        return
      }
      if (e.key !== 'Tab' || !sheetRef.current) return
      const focusable = sheetRef.current.querySelectorAll<HTMLElement>('a[href], button')
      if (focusable.length === 0) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    const wide = window.matchMedia('(min-width: 768px)')
    function onWide(e: MediaQueryListEvent) {
      if (e.matches) onClose()
    }
    document.addEventListener('keydown', onKey)
    wide.addEventListener('change', onWide)
    return () => {
      document.removeEventListener('keydown', onKey)
      wide.removeEventListener('change', onWide)
    }
  }, [open, onClose])

  if (!open) return null

  const items = [
    { label: 'Dashboard', href: '/dashboard' },
    { label: 'Videos', href: '/videos' },
    { label: 'Settings', href: '/settings' },
    ...(showBilling ? [{ label: 'Billing', href: '/settings/billing' }] : []),
  ]

  return (
    <div className="fixed inset-0 z-50 md:hidden">
      {/* Backdrop: tapping outside the sheet closes it */}
      <div aria-hidden="true" onClick={onClose} className="absolute inset-0 bg-black/30" />
      <div
        ref={sheetRef}
        id={MOBILE_MENU_ID}
        role="dialog"
        aria-modal="true"
        aria-label="Menu"
        className="absolute inset-x-0 top-0 bg-surface border-b border-line shadow-lg"
      >
        <div className="flex h-14 items-center justify-between px-4">
          <span className="font-display text-[20px] font-semibold tracking-[-0.02em] text-foreground">
            Hudo
          </span>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close menu"
            className="flex h-9 w-9 items-center justify-center rounded-md border border-line text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <nav aria-label="Mobile" className="flex flex-col gap-1 px-3 pb-3">
          {items.map((item) => {
            const active = isActive(item.href)
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onNavigate ?? onClose}
                aria-current={active ? 'page' : undefined}
                className={
                  active
                    ? 'rounded-md bg-surface-2 px-3 py-2.5 text-sm font-medium text-foreground'
                    : 'rounded-md px-3 py-2.5 text-sm text-muted-foreground hover:bg-surface-2 hover:text-foreground'
                }
              >
                {item.label}
              </Link>
            )
          })}
        </nav>
        <div className="flex items-center justify-between border-t border-line px-4 py-3">
          <span className="truncate text-sm text-muted-foreground">{displayName}</span>
          <form action="/api/auth/signout" method="POST">
            <button
              type="submit"
              className="rounded-md border border-line px-3 py-1.5 text-sm text-foreground hover:bg-surface-2"
            >
              Sign out
            </button>
          </form>
        </div>
      </div>
    </div>
  )
}
