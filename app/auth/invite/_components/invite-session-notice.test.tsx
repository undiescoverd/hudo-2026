/**
 * InviteSessionNotice: what a signed-in visitor sees on an invite link.
 *
 * Run: pnpm exec tsx --test app/auth/invite/_components/invite-session-notice.test.tsx
 */
import assert from 'node:assert/strict'
import { before, describe, it } from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import type * as NoticeMod from './invite-session-notice'
type Mod = typeof NoticeMod
let mod: Mod

describe('InviteSessionNotice', () => {
  before(async () => {
    ;(globalThis as { React?: unknown }).React = React
    mod = await import('./invite-session-notice')
  })

  it('matching account: says who you are signed in as, no sign-out button', () => {
    const html = renderToStaticMarkup(
      React.createElement(mod.InviteSessionNotice, {
        mode: 'signed-in',
        signedInEmail: 'talent@example.com',
        inviteEmail: 'talent@example.com',
      })
    )
    assert.match(html, /signed in as <strong>talent@example\.com<\/strong>/)
    assert.doesNotMatch(html, /<button/)
  })

  it('mismatch: names both accounts and offers sign out', () => {
    const html = renderToStaticMarkup(
      React.createElement(mod.InviteSessionNotice, {
        mode: 'mismatch',
        signedInEmail: 'me@example.com',
        inviteEmail: 'talent@example.com',
      })
    )
    assert.match(html, /role="alert"/)
    assert.match(html, /me@example\.com/)
    assert.match(html, /talent@example\.com/)
    assert.match(html, /<button[^>]*>Sign out<\/button>/)
  })
})
