/**
 * Unit tests for the browser upload client (B1 request body, B2 retry reuse, B3 error messages).
 *
 * Run: npx tsx --test lib/upload-client.test.ts
 */

import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it } from 'node:test'
import {
  UploadCancelledError,
  UploadHttpError,
  buildPresignBody,
  createUploadRunGuard,
  formatWait,
  isQuotaMessage,
  parseRetryAfterSeconds,
  performUpload,
  presignErrorMessage,
  putFileWithXhr,
  withRetry,
} from './upload-client'

const QUOTA_MSG = 'Storage quota exceeded. Please upgrade your plan or delete unused videos.'
const PAST_DUE_MSG = 'Your plan is past due — please update payment to continue uploading.'

interface Call {
  url: string
  body: Record<string, unknown>
}

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  })
}

const realFetch = globalThis.fetch
let calls: Call[] = []
let responder: (call: Call) => Response

function stubFetch() {
  calls = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const call: Call = {
      url: String(input),
      body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {},
    }
    calls.push(call)
    return responder(call)
  }) as typeof fetch
}

const file = new File([new Uint8Array(10)], 'clip.mp4', { type: 'video/mp4' })
const presignCalls = () => calls.filter((c) => c.url === '/api/videos/upload/presign')

describe('performUpload', () => {
  beforeEach(stubFetch)
  afterEach(() => {
    globalThis.fetch = realFetch
  })

  it('B2: reports the videoId and a retry sends it; presign is not called without it', async () => {
    let putShouldFail = true
    responder = (call) => {
      if (call.url === '/api/videos/upload/presign') {
        return jsonResponse(200, {
          videoId: 'vid-1',
          r2Key: 'k',
          multipart: false,
          uploadUrl: 'https://r2.example/put',
        })
      }
      return jsonResponse(200, { videoId: 'vid-1' })
    }
    const putSingle = async () => {
      if (putShouldFail) throw new Error('Network error during upload')
    }

    let draft: string | undefined
    const run = () =>
      performUpload(file, {
        agencyId: 'ag-1',
        onProgress: () => {},
        videoId: draft,
        onVideoId: (id) => {
          draft = id
        },
        putSingle,
      })

    await assert.rejects(run(), /Network error/)
    assert.equal(draft, 'vid-1', 'videoId is reported even though the PUT failed')
    assert.equal('videoId' in presignCalls()[0].body, false, 'first presign has no videoId')

    putShouldFail = false
    const result = await run()
    assert.equal(result, 'vid-1')
    assert.equal(presignCalls().length, 2)
    assert.equal(presignCalls()[1].body.videoId, 'vid-1', 'retry reuses the first presign videoId')
  })

  it('B1: agent request body includes talentId', async () => {
    responder = () => jsonResponse(402, { error: QUOTA_MSG })
    await assert.rejects(
      performUpload(file, { agencyId: 'ag-1', talentId: 'talent-9', onProgress: () => {} })
    )
    assert.equal(presignCalls()[0].body.talentId, 'talent-9')
  })

  it('B1: talent request body has no talentId key', async () => {
    responder = () => jsonResponse(402, { error: QUOTA_MSG })
    await assert.rejects(performUpload(file, { agencyId: 'ag-1', onProgress: () => {} }))
    assert.equal('talentId' in presignCalls()[0].body, false)
    assert.equal('videoId' in presignCalls()[0].body, false)
  })

  it('B3: 402 quota and 402 past-due messages pass through verbatim', async () => {
    responder = () => jsonResponse(402, { error: QUOTA_MSG })
    await assert.rejects(performUpload(file, { agencyId: 'a', onProgress: () => {} }), {
      message: QUOTA_MSG,
    })

    responder = () => jsonResponse(402, { error: PAST_DUE_MSG })
    await assert.rejects(performUpload(file, { agencyId: 'a', onProgress: () => {} }), {
      message: PAST_DUE_MSG,
    })
  })

  it('B3: 429 message includes the Retry-After wait', async () => {
    responder = () =>
      jsonResponse(
        429,
        { error: 'Too many upload requests. Please try again later.' },
        { 'Retry-After': '42' }
      )
    await assert.rejects(performUpload(file, { agencyId: 'a', onProgress: () => {} }), {
      message: 'Too many upload requests. Try again in 42 seconds.',
    })
  })
})

describe('presignErrorMessage', () => {
  it('formats minutes and hours', () => {
    assert.equal(
      presignErrorMessage(429, {}, '300'),
      'Too many upload requests. Try again in 5 minutes.'
    )
    assert.equal(
      presignErrorMessage(429, {}, '3600'),
      'Too many upload requests. Try again in 1 hour.'
    )
  })

  it('falls back gracefully when Retry-After is missing or invalid', () => {
    const fallback = 'Too many upload requests. Please try again later.'
    assert.equal(presignErrorMessage(429, {}, null), fallback)
    assert.equal(presignErrorMessage(429, {}, 'soon'), fallback)
    assert.equal(presignErrorMessage(429, {}, '0'), fallback)
  })

  it('passes the server error through, with a status fallback', () => {
    assert.equal(presignErrorMessage(400, { error: 'File too large' }, null), 'File too large')
    assert.equal(presignErrorMessage(500, {}, null), 'Presign failed: 500')
  })
})

describe('formatWait / parseRetryAfterSeconds', () => {
  it('formats units with correct pluralisation', () => {
    assert.equal(formatWait(1), '1 second')
    assert.equal(formatWait(59), '59 seconds')
    assert.equal(formatWait(60), '1 minute')
    assert.equal(formatWait(61), '2 minutes')
    assert.equal(formatWait(3900), '1 hour 5 minutes')
    assert.equal(formatWait(7200), '2 hours')
  })

  it('parses delta-seconds and HTTP-dates', () => {
    assert.equal(parseRetryAfterSeconds('42'), 42)
    const now = Date.parse('2026-01-01T00:00:00Z')
    assert.equal(parseRetryAfterSeconds('Thu, 01 Jan 2026 00:01:00 GMT', now), 60)
    assert.equal(parseRetryAfterSeconds(null), null)
  })
})

describe('isQuotaMessage', () => {
  it('is true only for the real quota message', () => {
    assert.equal(isQuotaMessage(QUOTA_MSG), true)
    assert.equal(isQuotaMessage(PAST_DUE_MSG), false)
    assert.equal(isQuotaMessage('Too many upload requests. Try again in 42 seconds.'), false)
    assert.equal(isQuotaMessage('Failed to verify storage quota'), false)
    assert.equal(isQuotaMessage(null), false)
  })
})

describe('buildPresignBody', () => {
  it('omits optional keys when unset', () => {
    const body = buildPresignBody({
      agencyId: 'a',
      fileName: 'f.mp4',
      contentType: 'video/mp4',
      fileSizeBytes: 1,
    })
    assert.deepEqual(Object.keys(body).sort(), [
      'agencyId',
      'contentType',
      'fileName',
      'fileSizeBytes',
    ])
  })
})

// ---------------------------------------------------------------------------
// Cancel an upload in progress
// ---------------------------------------------------------------------------

class FakeXhr {
  static last: FakeXhr | null = null
  upload: { onprogress: ((e: unknown) => void) | null } = { onprogress: null }
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  onabort: (() => void) | null = null
  status = 0
  abortCalls = 0
  open() {}
  setRequestHeader() {}
  send() {
    FakeXhr.last = this
  }
  abort() {
    this.abortCalls += 1
    this.onabort?.()
  }
}

function abortError(): Error {
  const e = new Error('The operation was aborted')
  e.name = 'AbortError'
  return e
}

/** A fetch() stand-in whose pending request rejects like the real one when its signal aborts. */
function hangUntilAborted(init?: RequestInit): Promise<Response> {
  return new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(abortError()))
  })
}

describe('putFileWithXhr cancellation', () => {
  const realXhr = (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest
  beforeEach(() => {
    FakeXhr.last = null
    ;(globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest = FakeXhr
  })
  afterEach(() => {
    ;(globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest = realXhr
  })

  it('aborting the signal calls xhr.abort() and rejects with UploadCancelledError', async () => {
    const controller = new AbortController()
    const pending = putFileWithXhr('https://r2.example/put', file, () => {}, controller.signal)
    assert.ok(FakeXhr.last, 'the request was sent')
    controller.abort()
    await assert.rejects(pending, UploadCancelledError)
    assert.equal(FakeXhr.last?.abortCalls, 1)
  })

  it('a signal that is already aborted rejects without sending', async () => {
    const controller = new AbortController()
    controller.abort()
    await assert.rejects(
      putFileWithXhr('https://r2.example/put', file, () => {}, controller.signal),
      UploadCancelledError
    )
    assert.equal(FakeXhr.last, null)
  })
})

describe('withRetry cancellation', () => {
  it('a pending backoff sleep ends immediately on abort', async () => {
    const controller = new AbortController()
    let attempts = 0
    const run = withRetry(
      async () => {
        attempts++
        throw new UploadHttpError('Network error during upload')
      },
      { sleep: () => new Promise<void>(() => {}), signal: controller.signal }
    )
    await new Promise((r) => setTimeout(r, 5))
    controller.abort()
    await assert.rejects(run, UploadCancelledError)
    assert.equal(attempts, 1)
  })
})

describe('performUpload cancellation', () => {
  const bigFile = new File([new Uint8Array(10 * 1024 * 1024 + 10)], 'big.mp4', {
    type: 'video/mp4',
  })
  const multipartPresign = {
    videoId: 'vid-1',
    r2Key: 'ag-1/vid-1/k.mp4',
    multipart: true,
    r2UploadId: 'up-1',
    partCount: 2,
    partUrls: [
      { partNumber: 1, url: 'https://r2.example/p1' },
      { partNumber: 2, url: 'https://r2.example/p2' },
    ],
  }
  const singlePresign = {
    videoId: 'vid-1',
    r2Key: 'k',
    multipart: false,
    uploadUrl: 'https://r2.example/put',
  }
  let urls: string[] = []
  let inits: Record<string, RequestInit | undefined> = {}

  beforeEach(() => {
    urls = []
    inits = {}
  })
  afterEach(() => {
    globalThis.fetch = realFetch
  })

  it('an already-aborted signal rejects before the presign request', async () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      urls.push(String(input))
      return jsonResponse(200, singlePresign)
    }) as typeof fetch
    const controller = new AbortController()
    controller.abort()
    await assert.rejects(
      performUpload(file, { agencyId: 'ag-1', onProgress: () => {}, signal: controller.signal }),
      UploadCancelledError
    )
    assert.deepEqual(urls, [])
  })

  it('aborting during presign rejects with UploadCancelledError', async () => {
    globalThis.fetch = ((_input: RequestInfo | URL, init?: RequestInit) =>
      hangUntilAborted(init)) as typeof fetch
    const controller = new AbortController()
    const run = performUpload(file, {
      agencyId: 'ag-1',
      onProgress: () => {},
      signal: controller.signal,
    })
    await new Promise((r) => setTimeout(r, 5))
    controller.abort()
    await assert.rejects(run, UploadCancelledError)
  })

  it('multipart: aborting mid part-PUT aborts that request, stops, calls abortMultipart once', async () => {
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      urls.push(url)
      inits[url] = init
      if (url === '/api/videos/upload/presign') return jsonResponse(200, multipartPresign)
      if (url === 'https://r2.example/p1') return hangUntilAborted(init)
      return jsonResponse(200, { videoId: 'vid-1' })
    }) as typeof fetch
    const controller = new AbortController()
    const aborted: string[][] = []
    const run = performUpload(bigFile, {
      agencyId: 'ag-1',
      onProgress: () => {},
      signal: controller.signal,
      retry: { sleep: async () => {} },
      abortMultipart: async (k, u) => void aborted.push([k, u]),
    })
    await new Promise((r) => setTimeout(r, 5))
    assert.ok(urls.includes('https://r2.example/p1'), 'part 1 is in flight')
    controller.abort()
    await assert.rejects(run, UploadCancelledError)
    assert.equal(inits['https://r2.example/p1']?.signal?.aborted, true)
    assert.equal(urls.filter((u) => u === 'https://r2.example/p1').length, 1, 'not retried')
    assert.equal(urls.includes('https://r2.example/p2'), false, 'no further part PUT')
    assert.equal(urls.includes('/api/videos/upload/multipart-url'), false)
    assert.equal(urls.includes('/api/videos/upload/complete'), false)
    assert.deepEqual(aborted, [['ag-1/vid-1/k.mp4', 'up-1']])
  })

  it('an abort after presign headers arrive but before the body is read is a cancel', async () => {
    const controller = new AbortController()
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      urls.push(String(input))
      const res = jsonResponse(200, singlePresign)
      res.json = async () => {
        controller.abort()
        throw abortError()
      }
      return res
    }) as typeof fetch
    await assert.rejects(
      performUpload(file, { agencyId: 'ag-1', onProgress: () => {}, signal: controller.signal }),
      UploadCancelledError
    )
  })

  it('same for a non-ok presign body: cancel, not the server message', async () => {
    const controller = new AbortController()
    globalThis.fetch = (async () => {
      const res = jsonResponse(500, { error: 'boom' })
      res.json = async () => {
        controller.abort()
        throw abortError()
      }
      return res
    }) as typeof fetch
    await assert.rejects(
      performUpload(file, { agencyId: 'ag-1', onProgress: () => {}, signal: controller.signal }),
      UploadCancelledError
    )
  })

  it('multipart-url: abort while its body is read is a cancel, not retried', async () => {
    const controller = new AbortController()
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input)
      urls.push(url)
      if (url === '/api/videos/upload/presign')
        return jsonResponse(200, { ...multipartPresign, partUrls: [] })
      const res = jsonResponse(200, { partUrls: [{ url: 'https://r2.example/p1' }] })
      res.json = async () => {
        controller.abort()
        throw abortError()
      }
      return res
    }) as typeof fetch
    const aborted: string[][] = []
    await assert.rejects(
      performUpload(bigFile, {
        agencyId: 'ag-1',
        onProgress: () => {},
        signal: controller.signal,
        retry: { sleep: async () => {} },
        abortMultipart: async (k, u) => void aborted.push([k, u]),
      }),
      UploadCancelledError
    )
    assert.equal(urls.filter((u) => u.endsWith('/multipart-url')).length, 1, 'not retried')
    assert.equal(aborted.length, 1)
  })

  it('single PUT: cancelling rejects with UploadCancelledError and never calls complete', async () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      urls.push(String(input))
      return jsonResponse(200, singlePresign)
    }) as typeof fetch
    const controller = new AbortController()
    const putSingle = (_url: string, _file: File, _p: unknown, signal?: AbortSignal) =>
      new Promise<void>((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(new UploadCancelledError()))
      })
    const run = performUpload(file, {
      agencyId: 'ag-1',
      onProgress: () => {},
      signal: controller.signal,
      putSingle,
      retry: { sleep: async () => {} },
    })
    await new Promise((r) => setTimeout(r, 5))
    controller.abort()
    await assert.rejects(run, UploadCancelledError)
    assert.equal(urls.includes('/api/videos/upload/complete'), false)
  })

  it('an abort that lands after the PUT but before complete starts still cancels', async () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      urls.push(String(input))
      return jsonResponse(200, singlePresign)
    }) as typeof fetch
    const controller = new AbortController()
    await assert.rejects(
      performUpload(file, {
        agencyId: 'ag-1',
        onProgress: () => {},
        signal: controller.signal,
        putSingle: async () => controller.abort(),
      }),
      UploadCancelledError
    )
    assert.equal(urls.includes('/api/videos/upload/complete'), false)
  })

  it('/complete is never passed the signal: aborting once it has started does not abort it', async () => {
    const controller = new AbortController()
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      urls.push(url)
      inits[url] = init
      if (url === '/api/videos/upload/presign') return jsonResponse(200, singlePresign)
      controller.abort() // the user hits Cancel just as /complete is in flight
      return jsonResponse(200, { videoId: 'vid-1' })
    }) as typeof fetch
    const id = await performUpload(file, {
      agencyId: 'ag-1',
      onProgress: () => {},
      signal: controller.signal,
      putSingle: async () => {},
    })
    assert.equal(id, 'vid-1')
    assert.equal(inits['/api/videos/upload/complete']?.signal, undefined)
  })
})

describe('createUploadRunGuard', () => {
  it('cancel aborts the active run and marks it stale', () => {
    const guard = createUploadRunGuard()
    const run = guard.begin()
    assert.equal(run.isCurrent(), true)
    assert.equal(run.signal.aborted, false)
    guard.cancel()
    assert.equal(run.signal.aborted, true)
    assert.equal(run.isCurrent(), false)
  })

  it('a newer run supersedes (and aborts) the previous one; the new run stays current', () => {
    const guard = createUploadRunGuard()
    const first = guard.begin()
    const second = guard.begin()
    assert.equal(first.isCurrent(), false)
    assert.equal(first.signal.aborted, true)
    assert.equal(second.isCurrent(), true)
    assert.equal(second.signal.aborted, false)
  })

  it('cancel with no active run is a no-op', () => {
    const guard = createUploadRunGuard()
    assert.doesNotThrow(() => guard.cancel())
  })
})

describe('createUploadRunGuard draft id', () => {
  it('a stale run reports itself not current, so its onVideoId must be ignored', () => {
    const guard = createUploadRunGuard()
    const stale = guard.begin()
    guard.cancel()
    const fresh = guard.begin()
    let draft: string | undefined
    const report = (run: typeof stale, id: string) => {
      if (run.isCurrent()) draft = id
    }
    report(stale, 'old')
    assert.equal(draft, undefined)
    report(fresh, 'new')
    assert.equal(draft, 'new')
  })
})
