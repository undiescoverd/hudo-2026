/**
 * Pure nav rules. Deliberately has no 'use client' directive: server components (the dashboard
 * layout) call these, and a function exported from a client module is only a client reference there.
 */

import { isAgentPlusRole } from '@/lib/roles'

export function isActivePath(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(href + '/')
}

/** The canonical agent-plus set from lib/roles (never `roleAtLeast`, which fails open). */
export function isStaffRole(role: string): boolean {
  return isAgentPlusRole(role)
}

export function isTalentRole(role: string): boolean {
  return role === 'talent'
}

/**
 * Billing link rule (S5-ADMIN-001, unchanged): billing enabled and the user has billing access
 * (owner, or an admin agent granted `can_manage_billing`). Staff only.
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

/** Active state for a header / menu entry, so the header and the mobile menu agree. */
export function isNavItemActive(pathname: string, href: string): boolean {
  if (href === '/settings') return isSettingsActive(pathname)
  return isActivePath(pathname, href)
}

/**
 * The talent phone tab bar. Not on /videos/*: that page has a back link and its own sticky
 * comment input, which the bar would cover. Only for exactly `talent`; an unknown role gets none.
 */
export function showTalentTabBar(role: string, pathname: string): boolean {
  return isTalentRole(role) && !isActivePath(pathname, '/videos')
}

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  const letters = parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : parts[0][0]
  return letters.toUpperCase()
}
