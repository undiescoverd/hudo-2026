const { withSentryConfig } = require('@sentry/nextjs')

const isDev = process.env.NODE_ENV === 'development'

// Content-Security-Policy directives. Exported so a regression test can assert
// invariants (e.g. R2 host present in both connect-src and media-src) without
// duplicating the string. R2 signed-URL playback requires the R2 host in
// media-src exactly as it does in connect-src for upload PUTs.
const CSP_DIRECTIVES = [
  "default-src 'self'",
  // TODO: Replace 'unsafe-inline' with nonce-based CSP in S1
  // 'unsafe-eval' required in dev for Next.js React Fast Refresh (HMR)
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval' https://eu-assets.i.posthog.com" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  // Service worker (/sw.js). Without this it falls back to script-src; explicit
  // so a future tightening of script-src can't silently kill the PWA.
  "worker-src 'self'",
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://*.sentry.io https://*.i.posthog.com https://*.posthog.com https://*.r2.cloudflarestorage.com",
  // R2: /api/videos/:id/thumbnail 302-redirects to a signed R2 URL.
  "img-src 'self' data: blob: https://*.r2.cloudflarestorage.com",
  "media-src 'self' blob: https://*.r2.cloudflarestorage.com",
  "frame-src 'self'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
]

/** @type {import('next').NextConfig} */
const nextConfig = {
  // The pre-push hook builds into .next-prepush (NEXT_DIST_DIR) so it can never overwrite the
  // .next of a running dev server (that made every /_next/static/* 404 and nothing hydrated).
  // Unset (dev, Vercel, CI) stays .next.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          {
            key: 'Content-Security-Policy',
            value: CSP_DIRECTIVES.join('; '),
          },
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=63072000; includeSubDomains; preload',
          },
          {
            key: 'X-Frame-Options',
            value: 'DENY',
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=()',
          },
        ],
      },
    ]
  },
}

module.exports = withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  silent: !process.env.CI,
  widenClientFileUpload: true,
  hideSourceMaps: true,
  authToken: process.env.SENTRY_AUTH_TOKEN,
})

// Exported for the CSP regression test (next.config.test.ts). Non-enumerable so
// Next's config validator (which iterates own enumerable keys) doesn't flag it
// as an unrecognized config option; direct property access still works.
Object.defineProperty(module.exports, 'CSP_DIRECTIVES', {
  value: CSP_DIRECTIVES,
  enumerable: false,
})
