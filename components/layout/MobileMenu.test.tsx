/**
 * MobileMenu — agent menu sheet items per role.
 *
 * Run: pnpm exec tsx --test components/layout/MobileMenu.test.tsx
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

// tsx compiles JSX with the classic runtime; the components rely on Next's automatic one.
;(globalThis as unknown as { React: unknown }).React = React

async function render(opts: { open?: boolean; showBilling?: boolean; active?: string }) {
  const { MobileMenu } = await import('./MobileMenu')
  return renderToStaticMarkup(
    React.createElement(MobileMenu, {
      open: opts.open ?? true,
      onClose: () => {},
      displayName: 'Jo Bloggs',
      showBilling: opts.showBilling ?? false,
      isActive: (href: string) => href === opts.active,
    })
  )
}

function links(html: string) {
  return [...html.matchAll(/<a ([^>]*)>(.*?)<\/a>/g)].map((m) => ({
    href: /href="([^"]*)"/.exec(m[1])?.[1],
    text: m[2],
    current: /aria-current="page"/.test(m[1]),
  }))
}

describe('MobileMenu', () => {
  it('renders nothing while closed', async () => {
    assert.equal(await render({ open: false }), '')
  })

  it('lists Dashboard, Videos, Settings (no Billing, Upload or Team) when billing is hidden', async () => {
    const t = links(await render({ showBilling: false }))
    assert.deepEqual(
      t.map((x) => [x.text, x.href]),
      [
        ['Dashboard', '/dashboard'],
        ['Videos', '/videos'],
        ['Settings', '/settings'],
      ]
    )
  })

  it('adds Billing for the owner', async () => {
    const t = links(await render({ showBilling: true }))
    assert.deepEqual(
      t.map((x) => x.text),
      ['Dashboard', 'Videos', 'Settings', 'Billing']
    )
    assert.equal(t[3].href, '/settings/billing')
  })

  it('marks only the active item as current', async () => {
    const t = links(await render({ showBilling: true, active: '/settings/billing' }))
    assert.deepEqual(
      t.map((x) => x.current),
      [false, false, false, true]
    )
  })

  it('is a modal dialog with a close button, display name and Sign out form', async () => {
    const html = await render({})
    assert.match(html, /role="dialog"[^>]*aria-modal="true"/)
    assert.match(html, /id="mobile-menu"/)
    assert.match(html, /<button[^>]*aria-label="Close menu"/)
    assert.match(html, /Jo Bloggs/)
    assert.match(html, /<form action="\/api\/auth\/signout" method="POST">/)
    assert.match(html, />Sign out</)
    assert.match(html, /md:hidden/)
  })
})
