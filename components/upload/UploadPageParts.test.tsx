/**
 * Upload page parts: header text and the Sent screen (S5-NAV-004).
 *
 * Run: npx tsx --test components/upload/UploadPageParts.test.tsx
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { UploadHeader, UploadSent } from './UploadPageParts'

describe('UploadHeader', () => {
  it('says a new version goes back to the agent for review, not "Status stays as it is."', () => {
    const html = renderToStaticMarkup(
      React.createElement(UploadHeader, { isNewVersion: true, targetTitle: 'Showreel' })
    )
    assert.match(html, /Upload new version/)
    assert.match(html, /of “Showreel”/)
    assert.match(html, /It goes back to your agent for review\./)
    assert.doesNotMatch(html, /Status stays as it is/)
  })

  it('keeps the first-upload text plain', () => {
    const html = renderToStaticMarkup(
      React.createElement(UploadHeader, { isNewVersion: false, targetTitle: null })
    )
    assert.match(html, /Upload video/)
    assert.doesNotMatch(html, /goes back to your agent/)
  })
})

describe('UploadSent', () => {
  const render = (over: Partial<React.ComponentProps<typeof UploadSent>> = {}) =>
    renderToStaticMarkup(
      React.createElement(UploadSent, {
        agencyName: 'Acme Talent',
        videoId: 'vid-9',
        isNewVersion: false,
        ...over,
      })
    )

  it('says who it went to and what happens next', () => {
    const html = render()
    assert.match(html, />Sent</)
    assert.match(html, /Sent to Acme Talent/)
    assert.match(html, /Your agent will review it and leave comments/)
  })

  it('falls back to "your agent" when the agency name is unknown', () => {
    assert.match(render({ agencyName: null }), /Sent to your agent/)
  })

  it('links back to the Dashboard and on to the video', () => {
    const html = render()
    assert.match(html, /href="\/dashboard"[^>]*>Back to Dashboard</)
    assert.match(html, /href="\/videos\/vid-9"[^>]*>View video</)
  })

  it('has its own heading for a new version', () => {
    assert.match(render({ isNewVersion: true }), />New version sent</)
  })

  it('never uses "notes" for comments', () => {
    assert.doesNotMatch(render().toLowerCase(), /\bnotes?\b/)
  })

  it('offers "Upload another" on a first upload and calls the reset when clicked', () => {
    let resets = 0
    const props = {
      agencyName: 'Acme Talent',
      videoId: 'vid-9',
      isNewVersion: false,
      onUploadAnother: () => {
        resets += 1
      },
    }
    assert.match(renderToStaticMarkup(React.createElement(UploadSent, props)), />Upload another</)
    const clickables = findClickables(UploadSent(props))
    assert.equal(clickables.length, 1)
    clickables[0]()
    assert.equal(resets, 1)
  })

  it('hides "Upload another" for a new version or when no reset is given', () => {
    const html = renderToStaticMarkup(
      React.createElement(UploadSent, {
        agencyName: null,
        videoId: 'v',
        isNewVersion: true,
        onUploadAnother: () => {},
      })
    )
    assert.doesNotMatch(html, /Upload another/)
    assert.doesNotMatch(render(), /Upload another/)
  })
})

// Walk the element tree a component returns and collect onClick handlers.
function findClickables(node: unknown, out: Array<() => void> = []): Array<() => void> {
  if (Array.isArray(node)) {
    node.forEach((n) => findClickables(n, out))
  } else if (node && typeof node === 'object' && 'props' in node) {
    const props = (node as { props: { onClick?: () => void; children?: unknown } }).props
    if (typeof props.onClick === 'function') out.push(props.onClick)
    findClickables(props.children, out)
  }
  return out
}
