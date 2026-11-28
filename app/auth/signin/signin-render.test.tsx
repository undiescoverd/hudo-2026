/**
 * SignInForm — rendered behaviour: email prefill and footer copy.
 *
 * Run: pnpm exec tsx --test app/auth/signin/signin-render.test.tsx
 */
import assert from 'node:assert/strict'
import { before, describe, it } from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { SearchParamsContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime'
import { safeRedirect } from '@/lib/auth-validation'

import type * as SignInMod from './signin-form'
type Mod = typeof SignInMod
let mod: Mod

function render(query: string): string {
  const Form = mod.default
  return renderToStaticMarkup(
    React.createElement(
      SearchParamsContext.Provider,
      { value: new URLSearchParams(query) as never },
      React.createElement(Form)
    )
  )
}

describe('SignInForm rendering', () => {
  before(async () => {
    ;(globalThis as { React?: unknown }).React = React
    mod = await import('./signin-form')
  })

  it('prefills the email from ?email=', () => {
    const html = render('email=talent%40example.com&redirect=/dashboard')
    assert.match(html, /<input[^>]*id="email"[^>]*value="talent@example.com"/)
  })

  it('leaves the email empty with no param or a junk param', () => {
    assert.doesNotMatch(render(''), /id="email"[^>]*value="[^"]/)
    assert.doesNotMatch(render('email=not-an-email'), /id="email"[^>]*value="[^"]/)
    assert.doesNotMatch(render('email=%3Cscript%3E'), /<script>/)
  })

  it('never prefills the password', () => {
    assert.doesNotMatch(render('email=a%40b.co&password=Secret1x'), /Secret1x/)
  })

  it('footer: "New agency? Create an account" linking to register, then the talent line', () => {
    const html = render('')
    assert.match(html, /New agency\?/)
    assert.match(html, /<a[^>]*href="\/auth\/register"[^>]*>Create an account<\/a>/)
    assert.match(html, /Talent: ask your agent for an invite/)
    assert.ok(html.indexOf('Create an account') < html.indexOf('Talent: ask your agent'))
  })

  it('prefillEmail trims and validates', () => {
    assert.equal(mod.prefillEmail('  a@b.co '), 'a@b.co')
    assert.equal(mod.prefillEmail(null), '')
    assert.equal(mod.prefillEmail('nope'), '')
  })
})

describe('email param is dropped from the URL', () => {
  before(async () => {
    mod = await import('./signin-form')
  })
  it('keeps redirect=/dashboard and removes email', () => {
    assert.equal(
      mod.urlWithoutEmail('/auth/signin', '?email=a%40b.co&redirect=/dashboard'),
      '/auth/signin?redirect=%2Fdashboard'
    )
    assert.equal(mod.urlWithoutEmail('/auth/signin', '?email=a%40b.co'), '/auth/signin')
  })
  it('the redirect that remains still resolves to /dashboard', () => {
    const q = mod.urlWithoutEmail('/auth/signin', '?email=a%40b.co&redirect=/dashboard')
    const redirect = new URL(q, 'http://localhost').searchParams.get('redirect')
    assert.equal(safeRedirect(redirect), '/dashboard')
  })
  it('the page still renders with redirect and email present', () => {
    assert.match(render('email=a%40b.co&redirect=/dashboard'), /value="a@b.co"/)
  })
})

describe('sign-in redirect param', () => {
  it('rejects malicious redirects and keeps /dashboard', () => {
    assert.equal(safeRedirect('//evil.com'), '/dashboard')
    assert.equal(safeRedirect('https://evil.com'), '/dashboard')
    assert.equal(safeRedirect('/\\evil.com'), '/dashboard')
    assert.equal(safeRedirect('/dashboard'), '/dashboard')
  })
})
