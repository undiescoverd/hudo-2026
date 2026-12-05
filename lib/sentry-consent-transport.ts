import { makeFetchTransport } from '@sentry/nextjs'

type TransportFactory = typeof makeFetchTransport

/**
 * Wraps Sentry's fetch transport so NOTHING leaves the browser without consent.
 *
 * `beforeSend` / `beforeSendTransaction` only see events. Session envelopes and the
 * `client_report` envelopes that Sentry queues for every event those hooks drop are sent
 * straight through the transport, so they bypass the hooks. Gating `send` covers every
 * envelope type. Consent is read on each send, so granting it mid-session takes effect
 * immediately without a reload.
 *
 * Must not import browser-only modules (e.g. lib/posthog.ts): it is loaded from
 * instrumentation-client.ts, which inlines its own consent check.
 */
export function makeConsentGatedTransport(
  hasConsent: () => boolean,
  base: TransportFactory = makeFetchTransport
): TransportFactory {
  return (options: Parameters<TransportFactory>[0]) => {
    const inner = base(options)
    return {
      send: (envelope: Parameters<ReturnType<TransportFactory>['send']>[0]) =>
        hasConsent() ? inner.send(envelope) : Promise.resolve({}),
      flush: (timeout?: number) => inner.flush(timeout),
    } as ReturnType<TransportFactory>
  }
}
