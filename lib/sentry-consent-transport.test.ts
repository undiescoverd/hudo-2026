import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { makeConsentGatedTransport } from './sentry-consent-transport'

type Base = Parameters<typeof makeConsentGatedTransport>[1]

function fakeBase() {
  const sent: unknown[] = []
  let flushed = 0
  const base = (() => ({
    send: async (envelope: unknown) => {
      sent.push(envelope)
      return { statusCode: 200 }
    },
    flush: async (timeout?: number) => {
      flushed += 1
      return timeout === 123
    },
  })) as unknown as NonNullable<Base>
  return { base, sent, flushedCount: () => flushed }
}

const options = { url: 'https://example.invalid/api/1/envelope/', recordDroppedEvent: () => {} }
const envelope = [{ sent_at: 'x' }, [[{ type: 'session' }, { sid: '1' }]]] as never

describe('makeConsentGatedTransport', () => {
  it('drops the envelope without calling the base when consent is absent', async () => {
    const { base, sent } = fakeBase()
    const transport = makeConsentGatedTransport(() => false, base)(options as never)
    const result = await transport.send(envelope)
    assert.deepEqual(result, {})
    assert.equal(sent.length, 0)
  })

  it('forwards the same envelope to the base when consent is granted', async () => {
    const { base, sent } = fakeBase()
    const transport = makeConsentGatedTransport(() => true, base)(options as never)
    await transport.send(envelope)
    assert.equal(sent.length, 1)
    assert.equal(sent[0], envelope)
  })

  it('reads consent on every send: granted mid-session starts sending with no rebuild', async () => {
    const { base, sent } = fakeBase()
    let consent = false
    const transport = makeConsentGatedTransport(() => consent, base)(options as never)
    await transport.send(envelope)
    consent = true
    await transport.send(envelope)
    assert.equal(sent.length, 1)
  })

  it('stops sending again when consent is withdrawn', async () => {
    const { base, sent } = fakeBase()
    let consent = true
    const transport = makeConsentGatedTransport(() => consent, base)(options as never)
    await transport.send(envelope)
    consent = false
    await transport.send(envelope)
    assert.equal(sent.length, 1)
  })

  it('delegates flush to the base transport', async () => {
    const { base, flushedCount } = fakeBase()
    const transport = makeConsentGatedTransport(() => false, base)(options as never)
    assert.equal(await transport.flush(123), true)
    assert.equal(flushedCount(), 1)
  })
})
