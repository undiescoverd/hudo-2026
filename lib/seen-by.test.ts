import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { fetchSeenBy, summariseSeenBy, type SeenByEntry } from '@/lib/seen-by'

const NOW = new Date('2026-11-29T12:00:00Z')

function stubRpc(result: { data: unknown; error: { message: string } | null }) {
  const calls: Array<{ fn: string; args: unknown }> = []
  const supabase = {
    rpc: (fn: string, args: unknown) => {
      calls.push({ fn, args })
      return Promise.resolve(result)
    },
  }
  return { supabase: supabase as never, calls }
}

describe('fetchSeenBy', () => {
  it('skips the round trip for an empty video list', async () => {
    const { supabase, calls } = stubRpc({ data: [], error: null })
    const map = await fetchSeenBy(supabase, [])
    assert.equal(map?.size, 0)
    assert.equal(calls.length, 0)
  })

  it('calls the seen_by RPC and groups rows by video, most recent first', async () => {
    const { supabase, calls } = stubRpc({
      data: [
        { video_id: 'v1', user_name: 'Priya', seen_at: '2026-11-29T10:00:00Z', is_you: false },
        { video_id: 'v1', user_name: 'Sam', seen_at: '2026-11-29T11:00:00Z', is_you: false },
        { video_id: 'v2', user_name: 'Ian', seen_at: '2026-11-29T09:00:00Z', is_you: true },
      ],
      error: null,
    })
    const map = await fetchSeenBy(supabase, ['v1', 'v2', 'v3'])
    assert.deepEqual(calls, [{ fn: 'seen_by', args: { p_video_ids: ['v1', 'v2', 'v3'] } }])
    assert.deepEqual(
      map?.get('v1')?.map((e) => e.name),
      ['Sam', 'Priya']
    )
    assert.equal(map?.get('v2')?.[0].is_you, true)
    assert.equal(map?.has('v3'), false)
  })

  it('returns null (not an empty map) when the RPC errors', async () => {
    const { supabase } = stubRpc({ data: null, error: { message: 'boom' } })
    assert.equal(await fetchSeenBy(supabase, ['v1']), null)
  })

  it('returns null when the RPC throws', async () => {
    const supabase = {
      rpc: () => Promise.reject(new Error('network')),
    } as never
    assert.equal(await fetchSeenBy(supabase, ['v1']), null)
  })
})

describe('summariseSeenBy', () => {
  const entry = (name: string, iso: string, is_you = false): SeenByEntry => ({
    name,
    seen_at: iso,
    is_you,
  })

  it('renders nothing when the data is unavailable', () => {
    assert.equal(summariseSeenBy(null, NOW), null)
    assert.equal(summariseSeenBy(undefined, NOW), null)
  })

  it('says "Not seen yet" for an empty list', () => {
    assert.deepEqual(summariseSeenBy([], NOW), { label: 'Not seen yet', details: [] })
  })

  it('lists the two most recent names and counts the rest', () => {
    const out = summariseSeenBy(
      [
        entry('Dee', '2026-11-27T12:00:00Z'),
        entry('Sam', '2026-11-29T10:00:00Z'),
        entry('Priya', '2026-11-29T11:30:00Z'),
        entry('Kit', '2026-11-28T12:00:00Z'),
      ],
      NOW
    )
    assert.equal(out?.label, 'Seen by Priya, Sam +2')
    assert.deepEqual(out?.details, [
      'Priya · 30m ago',
      'Sam · 2h ago',
      'Kit · 1d ago',
      'Dee · 2d ago',
    ])
  })

  it('shows the viewer as "You"', () => {
    const out = summariseSeenBy(
      [entry('Ian Vincent', '2026-11-29T11:59:30Z', true), entry('Sam', '2026-11-29T10:00:00Z')],
      NOW
    )
    assert.equal(out?.label, 'Seen by You, Sam')
    assert.equal(out?.details[0], 'You · just now')
  })

  it('has no "+N" tail at or under the name cap', () => {
    const out = summariseSeenBy(
      [entry('A', '2026-11-29T11:00:00Z'), entry('B', '2026-11-29T10:00:00Z')],
      NOW
    )
    assert.equal(out?.label, 'Seen by A, B')
  })
})
