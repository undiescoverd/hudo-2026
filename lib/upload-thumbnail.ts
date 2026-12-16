import { captureVideoThumbnail, uploadThumbnail } from '@/lib/thumbnail'

export interface ThumbnailDeps {
  capture?: typeof captureVideoThumbnail
  upload?: typeof uploadThumbnail
}

/**
 * Best-effort thumbnail for a just-uploaded file: grab a frame from the local file (a same-origin
 * blob: URL, so the canvas is never tainted) and POST it to the thumbnail route.
 *
 * Never throws and returns false on any failure, including the capture timeout and codecs the
 * browser can't decode (for example HEVC .mov in Chrome). Those videos keep the placeholder.
 * The object URL is always revoked.
 */
export async function captureAndUploadThumbnail(
  file: File,
  videoId: string,
  deps: ThumbnailDeps = {}
): Promise<boolean> {
  const capture = deps.capture ?? captureVideoThumbnail
  const upload = deps.upload ?? uploadThumbnail
  let url: string | null = null
  try {
    url = URL.createObjectURL(file)
    const blob = await capture(url)
    await upload(videoId, blob)
    return true
  } catch {
    return false
  } finally {
    if (url) URL.revokeObjectURL(url)
  }
}
