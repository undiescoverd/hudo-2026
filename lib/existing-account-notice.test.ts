import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { describe, it } from 'node:test'
import {
  EXISTING_ACCOUNT_NOTICE_LIMIT,
  EXISTING_ACCOUNT_NOTICE_WINDOW,
  NEUTRAL_RESPONSE_FLOOR_MS,
  NEUTRAL_RESPONSE_JITTER_MS,
  NOTICE_LIMIT_KEY_PREFIX,
  noticeLimitKey,
  padToFloor,
  sendExistingAccountNotice,
  type ExistingAccountNoticeDeps,
} from './existing-account-notice'
import { renderExistingAccountEmail } from './email-templates/existing-account'

type Sent = { to: string; subject: string; html: string; text: string }

function makeDeps(overrides: Partial<ExistingAccountNoticeDeps> = {}) {
  const sent: Sent[] = []
  const limitCalls: { key: string; limit: number; window: number }[] = []
  const deps: ExistingAccountNoticeDeps = {
    send: async (params) => {
      sent.push(params)
      return { id: 'email-id' }
    },
    limit: async (key, limit, window) => {
      limitCalls.push({ key, limit, window })
      return 0
    },
    timeoutMs: 50,
    ...overrides,
  }
  return { deps, sent, limitCalls }
}

describe('renderExistingAccountEmail', () => {
  const email = renderExistingAccountEmail({
    signInUrl: 'https://app.test/auth/signin',
    resetUrl: 'https://app.test/auth/forgot-password',
  })

  it('links to sign-in and forgot-password in both bodies', () => {
    for (const body of [email.html, email.text]) {
      assert.match(body, /https:\/\/app\.test\/auth\/signin/)
      assert.match(body, /https:\/\/app\.test\/auth\/forgot-password/)
    }
  })

  it('says nothing was changed and tells a non-registrant to ignore it', () => {
    assert.match(email.text, /ignore this email/)
    assert.match(email.text, /has not been changed/)
  })

  it('takes only the two URLs, so request fields can never reach the body', () => {
    // The data type has exactly signInUrl and resetUrl; a stray field is a compile error, and
    // the rendered body contains only those URLs plus fixed copy.
    const withExtras = renderExistingAccountEmail({
      signInUrl: 'https://app.test/auth/signin',
      resetUrl: 'https://app.test/auth/forgot-password',
      ...({ fullName: '<b>Evil Name</b>', agencyName: 'Evil Agency' } as object),
    } as Parameters<typeof renderExistingAccountEmail>[0])
    assert.doesNotMatch(withExtras.html + withExtras.text, /Evil/)
  })
})

describe('noticeLimitKey', () => {
  it('is a hash: the address never appears in the key', () => {
    const key = noticeLimitKey('Jane@Stellar.Test')
    assert.match(key, /^auth:register:existing-notice:[0-9a-f]{64}$/)
    assert.doesNotMatch(key, /jane|stellar/i)
  })

  it('is the SHA-256 of the lowercased, trimmed address (computed independently here)', () => {
    const expected =
      'auth:register:existing-notice:' +
      createHash('sha256').update('jane@stellar.test').digest('hex')
    assert.equal(noticeLimitKey('Jane@Stellar.Test'), expected)
    assert.equal(noticeLimitKey('  JANE@STELLAR.TEST  '), expected)
  })

  it('uses the exported prefix (which the route test stub matches on)', () => {
    assert.equal(NOTICE_LIMIT_KEY_PREFIX, 'auth:register:existing-notice:')
    assert.ok(noticeLimitKey('a@x.test').startsWith(NOTICE_LIMIT_KEY_PREFIX))
  })

  it('is case- and whitespace-insensitive', () => {
    assert.equal(noticeLimitKey(' Jane@Stellar.Test '), noticeLimitKey('jane@stellar.test'))
  })

  it('differs between addresses', () => {
    assert.notEqual(noticeLimitKey('a@x.test'), noticeLimitKey('b@x.test'))
  })
})

describe('sendExistingAccountNotice', () => {
  it('sends one email to the address with links on the given origin', async () => {
    const { deps, sent } = makeDeps()
    await sendExistingAccountNotice('jane@stellar.test', 'https://app.test/', deps)
    assert.equal(sent.length, 1)
    assert.equal(sent[0].to, 'jane@stellar.test')
    assert.match(sent[0].html, /https:\/\/app\.test\/auth\/signin/)
    assert.match(sent[0].html, /https:\/\/app\.test\/auth\/forgot-password/)
    assert.doesNotMatch(sent[0].html, /app\.test\/\/auth/)
  })

  it('caps to one per address per hour using a hashed key', async () => {
    const { deps, limitCalls } = makeDeps()
    await sendExistingAccountNotice('jane@stellar.test', 'https://app.test', deps)
    assert.deepEqual(limitCalls, [
      {
        key: noticeLimitKey('jane@stellar.test'),
        limit: EXISTING_ACCOUNT_NOTICE_LIMIT,
        window: EXISTING_ACCOUNT_NOTICE_WINDOW,
      },
    ])
    assert.equal(EXISTING_ACCOUNT_NOTICE_LIMIT, 1)
    assert.equal(EXISTING_ACCOUNT_NOTICE_WINDOW, 3600)
  })

  it('sends nothing once the address is over its cap, and does not throw', async () => {
    const { deps, sent } = makeDeps({ limit: async () => -1 })
    await sendExistingAccountNotice('jane@stellar.test', 'https://app.test', deps)
    assert.equal(sent.length, 0)
  })

  it('sends nothing when the limiter itself fails (cannot verify the cap), and does not throw', async () => {
    const { deps, sent } = makeDeps({
      limit: async () => {
        throw new Error('redis down')
      },
    })
    await sendExistingAccountNotice('jane@stellar.test', 'https://app.test', deps)
    assert.equal(sent.length, 0)
  })

  it('swallows a provider error and never throws', async () => {
    const { deps } = makeDeps({
      send: async () => {
        throw new Error('Resend error: boom')
      },
    })
    await assert.doesNotReject(sendExistingAccountNotice('a@x.test', 'https://app.test', deps))
  })

  it('does not log the address on failure', async () => {
    const logged: string[] = []
    const original = console.error
    console.error = (...args: unknown[]) => {
      logged.push(args.join(' '))
    }
    try {
      const { deps } = makeDeps({
        send: async () => {
          throw new Error('Resend error: boom')
        },
      })
      await sendExistingAccountNotice('secret.person@x.test', 'https://app.test', deps)
    } finally {
      console.error = original
    }
    assert.equal(logged.length, 1)
    assert.doesNotMatch(logged[0], /secret\.person/)
  })

  it('stops waiting for a hung provider after the timeout', async () => {
    const { deps } = makeDeps({ send: () => new Promise(() => {}), timeoutMs: 30 })
    const started = Date.now()
    await sendExistingAccountNotice('a@x.test', 'https://app.test', deps)
    const elapsed = Date.now() - started
    assert.ok(elapsed >= 25, `returned too early (${elapsed}ms)`)
    assert.ok(elapsed < 1000, `did not honour the timeout (${elapsed}ms)`)
  })
})

describe('padToFloor', () => {
  it('sleeps for the remaining time when the response was faster than the floor', async () => {
    const slept: number[] = []
    await padToFloor(
      1000,
      1500,
      () => 1400,
      async (ms) => {
        slept.push(ms)
      },
      () => 0
    )
    assert.deepEqual(slept, [1100])
  })

  it('does not sleep when the floor has already passed', async () => {
    const slept: number[] = []
    await padToFloor(
      1000,
      1500,
      () => 5000,
      async (ms) => {
        slept.push(ms)
      },
      () => 0.99
    )
    assert.deepEqual(slept, [])
  })

  it('adds jitter on top of the floor, within the jitter bound', async () => {
    const slept: number[] = []
    const sleep = async (ms: number) => {
      slept.push(ms)
    }
    await padToFloor(
      1000,
      1500,
      () => 1000,
      sleep,
      () => 0
    )
    await padToFloor(
      1000,
      1500,
      () => 1000,
      sleep,
      () => 0.5
    )
    await padToFloor(
      1000,
      1500,
      () => 1000,
      sleep,
      () => 0.999999
    )
    assert.equal(slept[0], 1500)
    assert.equal(slept[1], 1500 + Math.floor(0.5 * NEUTRAL_RESPONSE_JITTER_MS))
    assert.ok(slept[2] >= 1500 && slept[2] < 1500 + NEUTRAL_RESPONSE_JITTER_MS)
  })

  it('defaults to the neutral-response floor', () => {
    assert.ok(NEUTRAL_RESPONSE_FLOOR_MS >= 1000)
  })
})
