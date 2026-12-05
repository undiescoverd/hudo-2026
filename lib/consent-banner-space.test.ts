import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { CONSENT_BANNER_HEIGHT_VAR, trackBannerHeight } from './consent-banner-space'

function fakeRoot() {
  const vars = new Map<string, string>()
  return {
    vars,
    style: {
      setProperty: (n: string, v: string) => void vars.set(n, v),
      removeProperty: (n: string) => void vars.delete(n),
    },
  }
}

class FakeObserver {
  static last: FakeObserver | undefined
  observed: unknown
  disconnected = false
  constructor(public callback: () => void) {
    FakeObserver.last = this
  }
  observe(t: unknown) {
    this.observed = t
  }
  disconnect() {
    this.disconnected = true
  }
}

describe('trackBannerHeight', () => {
  it('publishes the banner height on the root as soon as it is tracked', () => {
    const root = fakeRoot()
    trackBannerHeight({ getBoundingClientRect: () => ({ height: 81.2 }) }, root, FakeObserver)
    assert.equal(root.vars.get(CONSENT_BANNER_HEIGHT_VAR), '82px')
  })

  it('follows the banner when it resizes (text wraps at narrow widths)', () => {
    const root = fakeRoot()
    let height = 72
    const el = { getBoundingClientRect: () => ({ height }) }
    trackBannerHeight(el, root, FakeObserver)
    assert.equal(FakeObserver.last?.observed, el)
    height = 168
    FakeObserver.last?.callback()
    assert.equal(root.vars.get(CONSENT_BANNER_HEIGHT_VAR), '168px')
  })

  it('clears the variable and stops observing on cleanup (banner answered)', () => {
    const root = fakeRoot()
    const stop = trackBannerHeight(
      { getBoundingClientRect: () => ({ height: 72 }) },
      root,
      FakeObserver
    )
    stop()
    assert.equal(root.vars.has(CONSENT_BANNER_HEIGHT_VAR), false)
    assert.equal(FakeObserver.last?.disconnected, true)
  })

  it('still publishes and cleans up where ResizeObserver is unavailable', () => {
    const root = fakeRoot()
    const stop = trackBannerHeight(
      { getBoundingClientRect: () => ({ height: 60 }) },
      root,
      undefined
    )
    assert.equal(root.vars.get(CONSENT_BANNER_HEIGHT_VAR), '60px')
    stop()
    assert.equal(root.vars.size, 0)
  })
})
