/**
 * TalentTabBar — Dashboard / Upload tabs and active state.
 *
 * Run: pnpm exec tsx --test components/layout/TalentTabBar.test.tsx
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

// tsx compiles JSX with the classic runtime; the components rely on Next's automatic one.
;(globalThis as unknown as { React: unknown }).React = React

async function render(pathname: string, role = 'talent') {
  const { PathnameContext } =
    await import('next/dist/shared/lib/hooks-client-context.shared-runtime')
  const { TalentTabBar } = await import('./TalentTabBar')
  return renderToStaticMarkup(
    React.createElement(
      PathnameContext.Provider,
      { value: pathname },
      React.createElement(TalentTabBar, { role })
    )
  )
}

function tabs(html: string) {
  return [...html.matchAll(/<a ([^>]*)>(.*?)<\/a>/g)].map((m) => ({
    href: /href="([^"]*)"/.exec(m[1])?.[1],
    text: m[2].replace(/<[^>]+>/g, ''),
    current: /aria-current="page"/.test(m[1]),
  }))
}

describe('TalentTabBar', () => {
  it('is a labelled primary nav, fixed to the bottom and hidden from md up', async () => {
    const html = await render('/dashboard')
    assert.match(html, /<nav aria-label="Primary"/)
    // Sits above the cookie banner while it shows (--consent-banner-h), else at the very bottom.
    assert.match(html, /fixed bottom-\[var\(--consent-banner-h,0px\)\]/)
    assert.match(html, /md:hidden/)
    assert.match(html, /safe-area-inset-bottom/)
  })

  it('has exactly Dashboard and Upload tabs with icons', async () => {
    const html = await render('/dashboard')
    const t = tabs(html)
    assert.deepEqual(
      t.map((x) => [x.text, x.href]),
      [
        ['Dashboard', '/dashboard'],
        ['Upload', '/upload'],
      ]
    )
    assert.equal((html.match(/<svg/g) ?? []).length, 2)
  })

  it('highlights Dashboard on /dashboard', async () => {
    const t = tabs(await render('/dashboard'))
    assert.deepEqual(
      t.map((x) => x.current),
      [true, false]
    )
  })

  it('highlights Upload on /upload', async () => {
    const t = tabs(await render('/upload'))
    assert.deepEqual(
      t.map((x) => x.current),
      [false, true]
    )
  })

  it('highlights neither elsewhere', async () => {
    const t = tabs(await render('/settings/account'))
    assert.deepEqual(
      t.map((x) => x.current),
      [false, false]
    )
  })
})

describe('TalentTabBar on the tape page', () => {
  it('renders nothing on /videos/[id], where the comment input owns the bottom edge', async () => {
    assert.equal(await render('/videos/abc-123'), '')
  })

  it('renders nothing for an unknown role', async () => {
    assert.equal(await render('/dashboard', 'mystery'), '')
  })
})
