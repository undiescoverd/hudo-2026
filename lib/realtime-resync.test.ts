import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createResync, uniqueChannelName } from './realtime-resync'

function fakeDoc() {
  const listeners = new Set<() => void>()
  const doc = {
    visibilityState: 'hidden',
    addEventListener: (_t: 'visibilitychange', l: () => void) => void listeners.add(l),
    removeEventListener: (_t: 'visibilitychange', l: () => void) => void listeners.delete(l),
  }
  return {
    doc,
    listeners,
    show() {
      doc.visibilityState = 'visible'
      listeners.forEach((l) => l())
    },
    hide() {
      doc.visibilityState = 'hidden'
      listeners.forEach((l) => l())
    },
  }
}

describe('uniqueChannelName', () => {
  it('differs per call so a remount never reuses a leaving channel', () => {
    assert.notEqual(uniqueChannelName('video-version:v1'), uniqueChannelName('video-version:v1'))
    assert.ok(uniqueChannelName('videos:a1').startsWith('videos:a1:'))
    assert.equal(uniqueChannelName('x', 'id'), 'x:id')
  })

  it('still works without crypto.randomUUID (insecure context)', () => {
    const desc = Object.getOwnPropertyDescriptor(globalThis, 'crypto')
    Object.defineProperty(globalThis, 'crypto', { value: {}, configurable: true })
    try {
      const a = uniqueChannelName('t')
      const b = uniqueChannelName('t')
      assert.notEqual(a, b)
      assert.ok(a.startsWith('t:') && a.length > 3)
    } finally {
      if (desc) Object.defineProperty(globalThis, 'crypto', desc)
    }
  })
})

describe('createResync', () => {
  it('resyncOnFirst:true fires on first and on every rejoin', () => {
    const calls: string[] = []
    const r = createResync({ onResync: () => calls.push('r'), resyncOnFirst: true, doc: null })
    r.onStatus('SUBSCRIBED')
    r.onStatus('CLOSED')
    r.onStatus('SUBSCRIBED')
    r.onStatus('SUBSCRIBED')
    assert.deepEqual(calls, ['r', 'r', 'r'])
  })

  it('resyncOnFirst:false skips the first SUBSCRIBED but not rejoins', () => {
    const calls: string[] = []
    const r = createResync({ onResync: () => calls.push('r'), resyncOnFirst: false, doc: null })
    r.onStatus('SUBSCRIBED')
    assert.deepEqual(calls, [])
    r.onStatus('CHANNEL_ERROR')
    r.onStatus('SUBSCRIBED')
    assert.deepEqual(calls, ['r'])
  })

  it('resyncs when the tab becomes visible, not when it hides', () => {
    const f = fakeDoc()
    const calls: string[] = []
    createResync({ onResync: () => calls.push('r'), resyncOnFirst: false, doc: f.doc })
    f.hide()
    f.show()
    assert.deepEqual(calls, ['r'])
  })

  it('dispose removes the listener and silences late statuses', () => {
    const f = fakeDoc()
    const calls: string[] = []
    const r = createResync({ onResync: () => calls.push('r'), resyncOnFirst: true, doc: f.doc })
    assert.equal(f.listeners.size, 1)
    r.dispose()
    assert.equal(f.listeners.size, 0)
    f.show()
    r.onStatus('SUBSCRIBED')
    assert.deepEqual(calls, [])
  })
})
