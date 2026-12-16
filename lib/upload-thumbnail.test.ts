/**
 * captureAndUploadThumbnail: best-effort thumbnail after an upload (behavioural).
 *
 * Run: pnpm exec tsx --test lib/upload-thumbnail.test.ts
 */
import assert from 'node:assert/strict'
import { resolveObjectURL } from 'node:buffer'
import { describe, it } from 'node:test'
import { captureAndUploadThumbnail } from './upload-thumbnail'

const file = new File([new Uint8Array(16)], 'clip.mp4', { type: 'video/mp4' })
const frame = new Blob([new Uint8Array(4)], { type: 'image/jpeg' })

describe('captureAndUploadThumbnail', () => {
  it('captures from a blob: URL of the file, uploads for the video id, and returns true', async () => {
    let capturedSrc = ''
    const uploads: Array<{ videoId: string; blob: Blob }> = []
    const ok = await captureAndUploadThumbnail(file, 'vid-1', {
      capture: async (src) => {
        capturedSrc = src
        return frame
      },
      upload: async (videoId, blob) => {
        uploads.push({ videoId, blob })
        return { success: true }
      },
    })
    assert.equal(ok, true)
    assert.match(capturedSrc, /^blob:/)
    assert.equal(uploads.length, 1)
    assert.equal(uploads[0].videoId, 'vid-1')
    assert.equal(uploads[0].blob, frame)
    assert.equal(resolveObjectURL(capturedSrc), undefined, 'object URL is revoked')
  })

  it('returns false when capture throws (e.g. an undecodable codec), skips upload, revokes the URL', async () => {
    let capturedSrc = ''
    let uploads = 0
    const ok = await captureAndUploadThumbnail(file, 'vid-1', {
      capture: async (src) => {
        capturedSrc = src
        throw new Error('Failed to load video for thumbnail capture')
      },
      upload: async () => {
        uploads += 1
        return { success: true }
      },
    })
    assert.equal(ok, false)
    assert.equal(uploads, 0)
    assert.equal(resolveObjectURL(capturedSrc), undefined, 'object URL is revoked')
  })

  it('returns false when capture times out', async () => {
    let capturedSrc = ''
    const ok = await captureAndUploadThumbnail(file, 'vid-1', {
      capture: async (src) => {
        capturedSrc = src
        throw new Error('Thumbnail capture timed out')
      },
      upload: async () => ({ success: true }),
    })
    assert.equal(ok, false)
    assert.equal(resolveObjectURL(capturedSrc), undefined)
  })

  it('returns false when upload throws, and still revokes the URL', async () => {
    let capturedSrc = ''
    const ok = await captureAndUploadThumbnail(file, 'vid-1', {
      capture: async (src) => {
        capturedSrc = src
        return frame
      },
      upload: async () => {
        throw new Error('Upload failed: 429')
      },
    })
    assert.equal(ok, false)
    assert.equal(resolveObjectURL(capturedSrc), undefined)
  })

  it('never throws, even when creating the object URL fails', async () => {
    const real = URL.createObjectURL
    URL.createObjectURL = () => {
      throw new Error('boom')
    }
    try {
      const ok = await captureAndUploadThumbnail(file, 'vid-1', {
        capture: async () => frame,
        upload: async () => ({ success: true }),
      })
      assert.equal(ok, false)
    } finally {
      URL.createObjectURL = real
    }
  })
})
