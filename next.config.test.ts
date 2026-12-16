/**
 * Regression guard for the Content-Security-Policy directives in next.config.js.
 *
 * Why this exists: playback was dead on staging because `media-src` omitted the
 * Cloudflare R2 host while `connect-src` allowed it — so upload PUTs worked but
 * the <video> loading a signed R2 URL was blocked. The fully-mocked unit suite
 * never asserts CSP contents, so the regression was invisible. These assertions
 * fail loudly if a future edit drops the R2 host from either directive.
 *
 * Run: npx tsx --test next.config.test.ts
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { CSP_DIRECTIVES } = require('./next.config.js') as {
  CSP_DIRECTIVES: string[]
}

const R2_HOST = 'https://*.r2.cloudflarestorage.com'

function directive(name: string): string {
  const found = CSP_DIRECTIVES.find((d) => d.startsWith(`${name} `))
  assert.ok(found, `CSP is missing a "${name}" directive entirely`)
  return found
}

describe('next.config.js CSP directives', () => {
  it('exposes CSP_DIRECTIVES as a non-empty array', () => {
    assert.ok(Array.isArray(CSP_DIRECTIVES) && CSP_DIRECTIVES.length > 0)
  })

  it('allowlists the R2 host in media-src (signed-URL playback)', () => {
    assert.ok(
      directive('media-src').includes(R2_HOST),
      `media-src must include ${R2_HOST} or signed R2 <video> playback is CSP-blocked`
    )
  })

  it('allowlists the R2 host in connect-src (paired invariant for upload PUTs)', () => {
    assert.ok(
      directive('connect-src').includes(R2_HOST),
      `connect-src must include ${R2_HOST} or R2 upload PUTs are CSP-blocked`
    )
  })

  it('allowlists the R2 host in img-src (thumbnail redirect lands on a signed R2 URL)', () => {
    const imgSrc = directive('img-src')
    assert.ok(
      imgSrc.includes(R2_HOST),
      `img-src must include ${R2_HOST} or the thumbnail <img> is CSP-blocked after the 302`
    )
    assert.ok(imgSrc.includes("'self'") && imgSrc.includes('data:') && imgSrc.includes('blob:'))
  })

  it("allows the same-origin service worker via worker-src 'self' only", () => {
    assert.equal(directive('worker-src'), "worker-src 'self'")
  })

  it("keeps 'self' and blob: in media-src", () => {
    const mediaSrc = directive('media-src')
    assert.ok(mediaSrc.includes("'self'"))
    assert.ok(mediaSrc.includes('blob:'))
  })
})

describe('next.config.js distDir', () => {
  const CONFIG_PATH = require.resolve('./next.config.js')

  function loadDistDir(envValue: string | undefined): string | undefined {
    const previous = process.env.NEXT_DIST_DIR
    if (envValue === undefined) delete process.env.NEXT_DIST_DIR
    else process.env.NEXT_DIST_DIR = envValue
    delete require.cache[CONFIG_PATH]
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      return (require('./next.config.js') as { distDir?: string }).distDir
    } finally {
      if (previous === undefined) delete process.env.NEXT_DIST_DIR
      else process.env.NEXT_DIST_DIR = previous
      delete require.cache[CONFIG_PATH]
    }
  }

  it('defaults to .next when NEXT_DIST_DIR is unset (Vercel and dev rely on it)', () => {
    assert.equal(loadDistDir(undefined), '.next')
  })

  it('uses NEXT_DIST_DIR when set, so the pre-push build never touches the dev .next', () => {
    assert.equal(loadDistDir('.next-prepush'), '.next-prepush')
  })

  it('treats an empty NEXT_DIST_DIR as unset', () => {
    assert.equal(loadDistDir(''), '.next')
  })
})
