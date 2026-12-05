import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

// tsx compiles JSX with the classic runtime; the component relies on Next's automatic one.
;(globalThis as unknown as { React: unknown }).React = React

const load = async () => (await import('./cookie-consent-banner')).CookieConsentBar

async function render() {
  const CookieConsentBar = await load()
  return renderToStaticMarkup(
    React.createElement(CookieConsentBar, { onAccept: () => {}, onDecline: () => {} })
  )
}

describe('CookieConsentBar', () => {
  it('is announced as a labelled region', async () => {
    const html = await render()
    assert.match(html, /role="region"/)
    assert.match(html, /aria-label="Cookie consent"/)
  })

  it('sits in normal flow: not fixed, sticky, absolute or stacked', async () => {
    const html = await render()
    assert.doesNotMatch(html, /\b(fixed|sticky|absolute|z-\d+)\b/)
  })

  it('offers Decline then Accept, and links the privacy policy', async () => {
    const html = await render()
    assert.ok(html.indexOf('Decline') < html.indexOf('Accept'))
    assert.match(html, /href="\/privacy"/)
  })

  it('wires the buttons to the supplied handlers', async () => {
    const CookieConsentBar = await load()
    const calls: string[] = []
    const el = CookieConsentBar({
      onAccept: () => calls.push('accept'),
      onDecline: () => calls.push('decline'),
    })
    const buttons: Array<{ onClick: () => void }> = []
    const walk = (n: React.ReactNode): void => {
      if (!React.isValidElement(n)) return
      const e = n as React.ReactElement<{ onClick?: () => void; children?: React.ReactNode }>
      if (e.type === 'button' && e.props.onClick) buttons.push({ onClick: e.props.onClick })
      React.Children.forEach(e.props.children, walk)
    }
    walk(el)
    for (const b of buttons) b.onClick()
    assert.deepEqual(calls.sort(), ['accept', 'decline'])
  })
})
