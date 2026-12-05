// lib/realtime-resync.ts
//
// Shared by the Realtime hooks (comments, notifications, video status).
// Supabase Realtime does not replay events missed while the socket was down or
// the tab was throttled, so each hook re-reads its data over the existing API
// when (a) the channel reports SUBSCRIBED (the first join AND every rejoin after
// a reconnect: realtime-js keeps the subscribe() callback on the join push and
// resends it, so it fires again) and (b) the tab becomes visible again.

/**
 * A unique channel topic per subscription. `supabase.channel(topic)` returns an
 * existing channel with the same topic even while it is leaving, and subscribe()
 * is a no-op on a non-closed channel, so a quick remount would get a dead
 * channel. postgres_changes are filtered by the `filter` param, not the topic.
 */
export function uniqueChannelName(base: string, id: string = randomId()): string {
  return `${base}:${id}`
}

let counter = 0
/** crypto.randomUUID needs a secure context (it is missing over plain http on a LAN IP). */
function randomId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2)}`
}

type VisibilityTarget = {
  visibilityState: string
  addEventListener: (type: 'visibilitychange', listener: () => void) => void
  removeEventListener: (type: 'visibilitychange', listener: () => void) => void
}

/**
 * Wires the resync triggers for one channel. Pass `onStatus` to `.subscribe()`;
 * call `dispose()` in the effect cleanup (also silences any late status).
 * `resyncOnFirst: false` skips the first SUBSCRIBED (data was just loaded).
 */
export function createResync(opts: {
  onResync: () => void
  resyncOnFirst: boolean
  doc?: VisibilityTarget | null
}): { onStatus: (status: string) => void; dispose: () => void } {
  const doc =
    opts.doc === undefined ? (typeof document === 'undefined' ? null : document) : opts.doc
  let seenSubscribed = false
  let disposed = false

  const onVisibility = () => {
    if (!disposed && doc?.visibilityState === 'visible') opts.onResync()
  }
  doc?.addEventListener('visibilitychange', onVisibility)

  return {
    onStatus(status) {
      if (disposed) return
      if (status !== 'SUBSCRIBED') return
      const first = !seenSubscribed
      seenSubscribed = true
      if (!first || opts.resyncOnFirst) opts.onResync()
    },
    dispose() {
      disposed = true
      doc?.removeEventListener('visibilitychange', onVisibility)
    },
  }
}
