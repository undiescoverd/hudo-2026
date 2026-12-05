import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'

// A shell script, so a plain read is the only practical test. The hook's build must go to
// .next-prepush: a plain `pnpm build` overwrites a running dev server's .next (every
// /_next/static/* then 404s and the page never hydrates).
const hook = readFileSync(join(__dirname, '..', '.husky', 'pre-push'), 'utf8')
const buildLines = hook
  .split('\n')
  .filter((l) => /\bpnpm build\b/.test(l) && !/^\s*(#|echo)/.test(l))

describe('.husky/pre-push build', () => {
  it('runs exactly one pnpm build', () => {
    assert.equal(buildLines.length, 1)
  })

  it('builds into .next-prepush via NEXT_DIST_DIR', () => {
    assert.match(buildLines[0], /^NEXT_DIST_DIR=\.next-prepush pnpm build\s*$/)
  })
})
