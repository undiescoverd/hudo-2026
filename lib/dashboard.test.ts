/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Unit tests for lib/dashboard.ts — getAgencyVideos query builder shape.
 * Uses the Node.js built-in test runner.
 *
 * Run: npx tsx --test lib/dashboard.test.ts
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

// ---------------------------------------------------------------------------
// Stub helpers
// ---------------------------------------------------------------------------

type Call = {
  table: string
  select?: string
  filters: Array<{ method: string; args: unknown[] }>
}

/**
 * Creates a minimal Supabase stub that records the query chain
 * and returns the provided data.
 */
function makeQueryStub(
  videoData: unknown[],
  commentData: unknown[],
  seenByResult: { data: unknown; error: { message: string } | null } = { data: [], error: null }
): { supabase: unknown; calls: Call[]; rpcCalls: Array<{ fn: string; args: unknown }> } {
  const calls: Call[] = []
  const rpcCalls: Array<{ fn: string; args: unknown }> = []

  let callCount = 0

  const makeChain = (table: string, data: unknown[]): unknown => {
    const call: Call = { table, filters: [] }
    calls.push(call)

    const chain: Record<string, unknown> = {}

    const resolveWith = { data, error: null }

    // All chain methods return the same chain (or resolve)
    const methods = ['select', 'in', 'order', 'range', 'ilike', 'is']
    for (const m of methods) {
      chain[m] = (...args: unknown[]) => {
        if (m === 'select') call.select = args[0] as string
        else call.filters.push({ method: m, args })
        return chain
      }
    }

    // Make chain thenable so await works
    chain.then = (resolve: (v: unknown) => void) => {
      resolve(resolveWith)
      return Promise.resolve(resolveWith)
    }

    // Make chain awaitable via Promise protocol
    Object.assign(chain, resolveWith)

    return chain
  }

  const supabase = {
    from: (table: string) => {
      callCount++
      // First call = videos query, second = comment count query
      const data = callCount === 1 ? videoData : commentData
      return makeChain(table, data)
    },
    rpc: (fn: string, args: unknown) => {
      rpcCalls.push({ fn, args })
      return Promise.resolve(seenByResult)
    },
  }

  return { supabase, calls, rpcCalls }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('getAgencyVideos — returns empty array when no agency_ids', async () => {
  it('returns empty data for empty agency_ids', async () => {
    const { getAgencyVideos } = await import('./dashboard')
    const { supabase } = makeQueryStub([], [])

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await getAgencyVideos({ supabase: supabase as any, agency_ids: [] })
    assert.deepEqual(result.data, [])
    assert.equal(result.error, null)
  })
})

describe('getAgencyVideos — query builder shape', async () => {
  it('queries the videos table with correct agency_id filter', async () => {
    const { getAgencyVideos } = await import('./dashboard')
    const { supabase, calls } = makeQueryStub([], [])

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await getAgencyVideos({ supabase: supabase as any, agency_ids: ['ag1', 'ag2'] })

    const videosCall = calls.find((c) => c.table === 'videos')
    assert.ok(videosCall, 'should query videos table')

    const inFilter = videosCall!.filters.find((f) => f.method === 'in')
    assert.ok(inFilter, 'should have .in() filter for agency_id')
    assert.deepEqual(inFilter!.args[1], ['ag1', 'ag2'])
  })

  it('applies status filter when provided', async () => {
    const { getAgencyVideos } = await import('./dashboard')
    const { supabase, calls } = makeQueryStub([], [])

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await getAgencyVideos({
      supabase: supabase as any,
      agency_ids: ['ag1'],
      status: ['draft', 'in_review'],
    })

    const videosCall = calls.find((c) => c.table === 'videos')!
    const statusFilter = videosCall.filters.find(
      (f) => f.method === 'in' && (f.args[1] as string[]).includes('draft')
    )
    assert.ok(statusFilter, 'should apply status filter')
  })

  it('applies ilike title search when q is provided', async () => {
    const { getAgencyVideos } = await import('./dashboard')
    const { supabase, calls } = makeQueryStub([], [])

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await getAgencyVideos({
      supabase: supabase as any,
      agency_ids: ['ag1'],
      q: 'test video',
    })

    const videosCall = calls.find((c) => c.table === 'videos')!
    const ilikeFilter = videosCall.filters.find((f) => f.method === 'ilike')
    assert.ok(ilikeFilter, 'should apply ilike filter for title search')
    assert.ok((ilikeFilter!.args[1] as string).includes('test video'))
  })

  it('does NOT apply ilike filter when q is empty', async () => {
    const { getAgencyVideos } = await import('./dashboard')
    const { supabase, calls } = makeQueryStub([], [])

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await getAgencyVideos({
      supabase: supabase as any,
      agency_ids: ['ag1'],
      q: '   ',
    })

    const videosCall = calls.find((c) => c.table === 'videos')!
    const ilikeFilter = videosCall.filters.find((f) => f.method === 'ilike')
    assert.equal(ilikeFilter, undefined, 'should not apply ilike for whitespace-only q')
  })

  it('selects full_name from users join and version_number from video_versions', async () => {
    const { getAgencyVideos } = await import('./dashboard')
    const { supabase, calls } = makeQueryStub([], [])

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await getAgencyVideos({ supabase: supabase as any, agency_ids: ['ag1'] })

    const videosCall = calls.find((c) => c.table === 'videos')!
    assert.ok(videosCall.select?.includes('full_name'), 'select should include full_name')
    assert.ok(videosCall.select?.includes('version_number'), 'select should include version_number')
  })

  it('does NOT apply status filter when status array is empty', async () => {
    const { getAgencyVideos } = await import('./dashboard')
    const { supabase, calls } = makeQueryStub([], [])

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await getAgencyVideos({
      supabase: supabase as any,
      agency_ids: ['ag1'],
      status: [],
    })

    const videosCall = calls.find((c) => c.table === 'videos')!
    // The only .in() should be for agency_id, not status
    const inFilters = videosCall.filters.filter((f) => f.method === 'in')
    const statusInFilter = inFilters.find(
      (f) =>
        (f.args[1] as string[]).includes?.('draft') ||
        (f.args[1] as string[]).includes?.('approved')
    )
    assert.equal(statusInFilter, undefined, 'should not apply status in-filter for empty array')
  })
})

describe('getAgencyVideos — data transformation', async () => {
  const sampleVideoRow = {
    id: 'v1',
    title: 'My Video',
    status: 'in_review',
    thumbnail_r2_key: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-05T00:00:00Z',
    talent_id: 'u1',
    agency_id: 'ag1',
    users: { full_name: 'Jane Talent' },
    video_versions: [
      { version_number: 2, created_at: '2026-01-05T00:00:00Z' },
      { version_number: 1, created_at: '2026-01-01T00:00:00Z' },
    ],
  }

  it('extracts talent_name from the to-one users embed (an object, as PostgREST returns it)', async () => {
    const { getAgencyVideos } = await import('./dashboard')
    const { supabase } = makeQueryStub([sampleVideoRow], [])

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data } = await getAgencyVideos({ supabase: supabase as any, agency_ids: ['ag1'] })
    assert.equal(data[0]?.talent_name, 'Jane Talent')
  })

  it('still reads talent_name if the embed arrives as an array', async () => {
    const { getAgencyVideos } = await import('./dashboard')
    const { supabase } = makeQueryStub(
      [{ ...sampleVideoRow, users: [{ full_name: 'Jane Talent' }] }],
      []
    )

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data } = await getAgencyVideos({ supabase: supabase as any, agency_ids: ['ag1'] })
    assert.equal(data[0]?.talent_name, 'Jane Talent')
  })

  it("falls back to 'Unknown' when the embed is null", async () => {
    const { getAgencyVideos } = await import('./dashboard')
    const { supabase } = makeQueryStub([{ ...sampleVideoRow, users: null }], [])

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data } = await getAgencyVideos({ supabase: supabase as any, agency_ids: ['ag1'] })
    assert.equal(data[0]?.talent_name, 'Unknown')
  })

  it('picks the highest version_number as latest_version', async () => {
    const { getAgencyVideos } = await import('./dashboard')
    const { supabase } = makeQueryStub([sampleVideoRow], [])

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data } = await getAgencyVideos({ supabase: supabase as any, agency_ids: ['ag1'] })
    assert.equal(data[0]?.latest_version, 2)
  })

  it('hides an empty draft (no versions) but keeps a draft that has a version', async () => {
    const { getAgencyVideos } = await import('./dashboard')
    const emptyDraft = { ...sampleVideoRow, id: 'v-empty', status: 'draft', video_versions: [] }
    const draftWithVersion = {
      ...sampleVideoRow,
      id: 'v-draft',
      status: 'draft',
      video_versions: [{ version_number: 1, created_at: '2026-01-01T00:00:00Z' }],
    }
    const { supabase } = makeQueryStub([emptyDraft, draftWithVersion, sampleVideoRow], [])

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data } = await getAgencyVideos({ supabase: supabase as any, agency_ids: ['ag1'] })
    assert.deepEqual(
      data.map((v) => v.id),
      ['v-draft', 'v1']
    )
  })

  it('returns comment_count 0 when no comments exist', async () => {
    const { getAgencyVideos } = await import('./dashboard')
    const { supabase } = makeQueryStub([sampleVideoRow], [])

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data } = await getAgencyVideos({ supabase: supabase as any, agency_ids: ['ag1'] })
    assert.equal(data[0]?.comment_count, 0)
  })
})

describe('getAgencyVideos — seen_by (S5-FLOW-009)', async () => {
  const videoRow = (id: string) => ({
    id,
    title: id,
    status: 'pending_review',
    thumbnail_r2_key: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-05T00:00:00Z',
    talent_id: 'u1',
    agency_id: 'ag1',
    users: { full_name: 'Jane Talent' },
    video_versions: [{ version_number: 1, created_at: '2026-01-01T00:00:00Z' }],
  })

  it('asks the seen_by RPC about exactly the fetched videos and attaches the entries', async () => {
    const { getAgencyVideos } = await import('./dashboard')
    const { supabase, rpcCalls } = makeQueryStub([videoRow('v1'), videoRow('v2')], [], {
      data: [
        { video_id: 'v1', user_name: 'Sam', seen_at: '2026-01-06T10:00:00Z', is_you: false },
        { video_id: 'v1', user_name: 'Ian', seen_at: '2026-01-06T11:00:00Z', is_you: true },
      ],
      error: null,
    })

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data } = await getAgencyVideos({ supabase: supabase as any, agency_ids: ['ag1'] })

    assert.deepEqual(rpcCalls, [{ fn: 'seen_by', args: { p_video_ids: ['v1', 'v2'] } }])
    assert.deepEqual(
      data.find((v) => v.id === 'v1')?.seen_by?.map((e) => [e.name, e.is_you]),
      [
        ['Ian', true],
        ['Sam', false],
      ]
    )
    // A video nobody opened is an empty list ("Not seen yet"), not missing data.
    assert.deepEqual(data.find((v) => v.id === 'v2')?.seen_by, [])
  })

  it('marks seen_by unavailable (null) when the RPC fails, without failing the dashboard', async () => {
    const { getAgencyVideos } = await import('./dashboard')
    const { supabase } = makeQueryStub([videoRow('v1')], [], {
      data: null,
      error: { message: 'rpc down' },
    })

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await getAgencyVideos({
      supabase: supabase as any,
      agency_ids: ['ag1'],
    })
    assert.equal(error, null)
    assert.equal(data.length, 1)
    assert.equal(data[0]?.seen_by, null)
  })

  it('does not call the RPC when there are no videos', async () => {
    const { getAgencyVideos } = await import('./dashboard')
    const { supabase, rpcCalls } = makeQueryStub([], [])

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await getAgencyVideos({ supabase: supabase as any, agency_ids: ['ag1'] })
    assert.equal(rpcCalls.length, 0)
  })
})

describe('isEmptyDraft', async () => {
  it('is true only for a draft with no versions', async () => {
    const { isEmptyDraft } = await import('./dashboard')
    assert.equal(isEmptyDraft({ status: 'draft', video_versions: [] }), true)
    assert.equal(isEmptyDraft({ status: 'draft', video_versions: null }), true)
    assert.equal(isEmptyDraft({ status: 'draft' }), true)
    assert.equal(isEmptyDraft({ status: 'draft', video_versions: [{ id: 'x' }] }), false)
    assert.equal(isEmptyDraft({ status: 'in_review', video_versions: [] }), false)
  })
})
