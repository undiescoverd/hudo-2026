/**
 * AppHeader — links per role, Billing rule, active states.
 *
 * Run: pnpm exec tsx --test components/layout/AppHeader.test.tsx
 */
import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

// tsx compiles JSX with the classic runtime; the components rely on Next's automatic one.
;(globalThis as unknown as { React: unknown }).React = React

type Link = { href: string; text: string; current: boolean }

async function renderHeader(
  role: string,
  pathname: string,
  billing: boolean,
  hasBillingAccess = role === 'owner'
) {
  process.env.NEXT_PUBLIC_BILLING_ENABLED = billing ? 'true' : 'false'
  const { PathnameContext } =
    await import('next/dist/shared/lib/hooks-client-context.shared-runtime')
  const { AppHeader } = await import('./AppHeader')
  return renderToStaticMarkup(
    React.createElement(
      PathnameContext.Provider,
      { value: pathname },
      React.createElement(AppHeader, { displayName: 'Jo Bloggs', role, hasBillingAccess })
    )
  )
}

function links(html: string): Link[] {
  return [...html.matchAll(/<a ([^>]*)>(.*?)<\/a>/g)].map((m) => ({
    href: /href="([^"]*)"/.exec(m[1])?.[1] ?? '',
    text: m[2].replace(/<[^>]+>/g, ''),
    current: /aria-current="page"/.test(m[1]),
  }))
}

const texts = (ls: Link[]) => ls.map((l) => l.text)

afterEach(() => {
  delete process.env.NEXT_PUBLIC_BILLING_ENABLED
})

describe('AppHeader — agent roles', () => {
  for (const role of ['owner', 'admin_agent', 'agent']) {
    it(`${role}: Dashboard, Videos, Settings; no Upload or Team`, async () => {
      const ls = links(await renderHeader(role, '/dashboard', false))
      const t = texts(ls)
      assert.ok(t.includes('Dashboard'))
      assert.ok(t.includes('Videos'))
      assert.ok(t.includes('Settings'))
      assert.ok(!t.includes('Upload'))
      assert.ok(!t.includes('Team'))
      assert.ok(!ls.some((l) => l.href === '/upload' || l.href === '/settings/team'))
    })

    it(`${role}: shows name, Sign out POST form, bell and a labelled menu button`, async () => {
      const html = await renderHeader(role, '/dashboard', false)
      assert.match(html, /Jo Bloggs/)
      assert.match(html, /<form action="\/api\/auth\/signout" method="POST"/)
      assert.match(html, /Notifications/)
      assert.match(
        html,
        /<button[^>]*aria-label="Open menu"[^>]*aria-expanded="false"[^>]*aria-controls="mobile-menu"/
      )
    })
  }

  it('logo links to /dashboard', async () => {
    const ls = links(await renderHeader('agent', '/videos', false))
    const logo = ls.find((l) => l.text === 'Hudo')
    assert.equal(logo?.href, '/dashboard')
  })

  it('Settings links to /settings', async () => {
    const ls = links(await renderHeader('agent', '/videos', false))
    assert.equal(ls.find((l) => l.text === 'Settings')?.href, '/settings')
  })

  it('marks Videos as the current page on /videos/abc', async () => {
    const ls = links(await renderHeader('agent', '/videos/abc', false))
    assert.equal(ls.find((l) => l.text === 'Videos')?.current, true)
    assert.equal(ls.find((l) => l.text === 'Dashboard')?.current, false)
  })
})

describe('AppHeader — Billing rule', () => {
  it('owner + billing enabled: Billing shown', async () => {
    const ls = links(await renderHeader('owner', '/dashboard', true, true))
    assert.equal(ls.find((l) => l.text === 'Billing')?.href, '/settings/billing')
  })

  it('admin_agent granted billing access + billing enabled: Billing shown', async () => {
    const ls = links(await renderHeader('admin_agent', '/dashboard', true, true))
    assert.equal(ls.find((l) => l.text === 'Billing')?.href, '/settings/billing')
  })

  for (const [role, billing, access] of [
    ['owner', false, true],
    ['admin_agent', true, false],
    ['admin_agent', false, true],
    ['agent', true, false],
    ['talent', true, true],
    ['mystery', true, true],
  ] as const) {
    it(`${role} billing ${billing ? 'on' : 'off'} access ${access}: Billing hidden`, async () => {
      const ls = links(await renderHeader(role, '/dashboard', billing, access))
      assert.ok(!texts(ls).includes('Billing'))
    })
  }
})

describe('AppHeader — unknown role', () => {
  it('gets the minimal talent-style header, no staff links', async () => {
    const t = texts(links(await renderHeader('mystery', '/dashboard', true, true)))
    assert.ok(!t.includes('Videos'))
    assert.ok(!t.includes('Billing'))
    assert.ok(t.includes('Dashboard'))
  })
})

describe('AppHeader — Settings vs Billing active state', () => {
  it('/settings/notifications: Settings active, Billing not', async () => {
    const ls = links(await renderHeader('owner', '/settings/notifications', true))
    assert.equal(ls.find((l) => l.text === 'Settings')?.current, true)
    assert.equal(ls.find((l) => l.text === 'Billing')?.current, false)
  })

  it('/settings/billing: Billing active, Settings not', async () => {
    const ls = links(await renderHeader('owner', '/settings/billing', true))
    assert.equal(ls.find((l) => l.text === 'Billing')?.current, true)
    assert.equal(ls.find((l) => l.text === 'Settings')?.current, false)
  })

  it('/settings/team: Settings active', async () => {
    const ls = links(await renderHeader('admin_agent', '/settings/team', false))
    assert.equal(ls.find((l) => l.text === 'Settings')?.current, true)
  })
})

describe('AppHeader — talent', () => {
  it('shows Dashboard and Upload; no Videos, Billing, Team, Settings link in the bar', async () => {
    const ls = links(await renderHeader('talent', '/dashboard', true))
    const t = texts(ls)
    assert.ok(t.includes('Dashboard'))
    assert.ok(t.includes('Upload'))
    assert.ok(!t.includes('Videos'))
    assert.ok(!t.includes('Billing'))
    assert.ok(!t.includes('Team'))
    assert.equal(ls.find((l) => l.text === 'Upload')?.href, '/upload')
  })

  it('nav pills are hidden below md (phones use the tab bar)', async () => {
    const html = await renderHeader('talent', '/dashboard', false)
    assert.match(html, /<nav aria-label="Main" class="hidden md:flex/)
  })

  it('has an account menu button with initials, collapsed by default', async () => {
    const html = await renderHeader('talent', '/dashboard', false)
    assert.match(
      html,
      /<button[^>]*aria-label="Account menu"[^>]*aria-expanded="false"[^>]*aria-controls="talent-name-menu"/
    )
    assert.match(html, />JB</)
    assert.doesNotMatch(html, /Open menu/)
  })

  it('marks Upload current on /upload', async () => {
    const ls = links(await renderHeader('talent', '/upload', false))
    assert.equal(ls.find((l) => l.text === 'Upload')?.current, true)
    assert.equal(ls.find((l) => l.text === 'Dashboard')?.current, false)
  })
})

describe('nav rules', () => {
  it('showBillingLink / isActivePath / isSettingsActive / initialsOf', async () => {
    const { showBillingLink, isActivePath, isSettingsActive, initialsOf } =
      await import('./AppHeader')
    assert.equal(showBillingLink('owner', true, true), true)
    assert.equal(showBillingLink('owner', false, true), false)
    assert.equal(showBillingLink('admin_agent', true, false), false)
    assert.equal(showBillingLink('admin_agent', true, true), true)
    assert.equal(showBillingLink('weird', true, true), false)
    assert.equal(isActivePath('/videos/1', '/videos'), true)
    assert.equal(isActivePath('/videosX', '/videos'), false)
    assert.equal(isSettingsActive('/settings'), true)
    assert.equal(isSettingsActive('/settings/billing'), false)
    assert.equal(isSettingsActive('/settings/billing/x'), false)
    assert.equal(initialsOf('Jo Bloggs'), 'JB')
    assert.equal(initialsOf('jo'), 'J')
    assert.equal(initialsOf('  '), '?')
  })
})
