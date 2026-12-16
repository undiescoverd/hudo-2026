import { createHash } from 'node:crypto'
import { renderExistingAccountEmail } from '@/lib/email-templates/existing-account'

/** At most one notice per address per window, whatever the number of attempts. */
export const EXISTING_ACCOUNT_NOTICE_LIMIT = 1
export const EXISTING_ACCOUNT_NOTICE_WINDOW = 3600 // 1 hour in seconds
/** Upper bound on how long the register response waits for the email provider. */
export const EXISTING_ACCOUNT_SEND_TIMEOUT_MS = 4000
/**
 * Minimum response time for the "address already has an account" outcome. A brand-new sign-up
 * pays for Supabase's confirmation email and the agency RPC; this path does not, so without a
 * floor the response time would reveal that the address is registered.
 */
export const NEUTRAL_RESPONSE_FLOOR_MS = 1500
/**
 * Random extra delay added on top of the floor so a probe the per-address cap short-circuits
 * (no send) is not a tight spike at exactly the floor. Timing stays a best-effort mitigation,
 * not a guarantee: a real sign-up's duration is variable and unbounded above.
 */
export const NEUTRAL_RESPONSE_JITTER_MS = 800

export interface ExistingAccountNoticeDeps {
  send: (params: { to: string; subject: string; html: string; text: string }) => Promise<unknown>
  /** Returns remaining quota (>= 0) or -1 when the limit is exceeded. */
  limit: (key: string, limit: number, window: number) => Promise<number>
  timeoutMs: number
}

async function defaultDeps(): Promise<ExistingAccountNoticeDeps> {
  // Dynamic imports keep Redis/Resend env checks out of module load (see lib/rate-limit.ts).
  const [{ rateLimit }, { sendEmail }] = await Promise.all([
    import('@/lib/redis'),
    import('@/lib/email'),
  ])
  return { send: sendEmail, limit: rateLimit, timeoutMs: EXISTING_ACCOUNT_SEND_TIMEOUT_MS }
}

/** Prefix of the per-address cap's Redis key. Exported so tests match it instead of a literal. */
export const NOTICE_LIMIT_KEY_PREFIX = 'auth:register:existing-notice:'

/** Redis key for the per-address cap. The address itself is hashed so it is never stored. */
export function noticeLimitKey(email: string): string {
  const digest = createHash('sha256').update(email.trim().toLowerCase()).digest('hex')
  return `${NOTICE_LIMIT_KEY_PREFIX}${digest}`
}

/**
 * Tells the owner of an already-registered address that someone tried to register with it.
 *
 * Never throws and never reports whether anything was sent: the caller answers exactly like a
 * fresh sign-up either way, so account existence is not leaked. The send is awaited (bounded by
 * `timeoutMs`) rather than fire-and-forget, because Vercel freezes the function once the
 * response is returned and an un-awaited send is dropped.
 */
export async function sendExistingAccountNotice(
  email: string,
  siteOrigin: string,
  deps?: ExistingAccountNoticeDeps
): Promise<void> {
  try {
    const { send, limit, timeoutMs } = deps ?? (await defaultDeps())

    const remaining = await limit(
      noticeLimitKey(email),
      EXISTING_ACCOUNT_NOTICE_LIMIT,
      EXISTING_ACCOUNT_NOTICE_WINDOW
    )
    if (remaining === -1) return

    const base = siteOrigin.replace(/\/+$/, '')
    const { subject, html, text } = renderExistingAccountEmail({
      signInUrl: `${base}/auth/signin`,
      resetUrl: `${base}/auth/forgot-password`,
    })

    let timer: ReturnType<typeof setTimeout> | undefined
    const timedOut = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('send timed out')), timeoutMs)
    })
    try {
      await Promise.race([send({ to: email.trim(), subject, html, text }), timedOut])
    } finally {
      clearTimeout(timer)
    }
  } catch (err) {
    // Deliberately no address in the log line.
    console.error(
      '[register] existing-account notice not sent:',
      err instanceof Error ? err.message : 'unknown error'
    )
  }
}

/**
 * Waits until at least `floorMs` (plus up to NEUTRAL_RESPONSE_JITTER_MS of jitter) have passed
 * since `startedAt`. `now`, `sleep` and `random` are injectable for tests.
 */
export async function padToFloor(
  startedAt: number,
  floorMs: number = NEUTRAL_RESPONSE_FLOOR_MS,
  now: () => number = Date.now,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  random: () => number = Math.random
): Promise<void> {
  const target = startedAt + floorMs + Math.floor(random() * NEUTRAL_RESPONSE_JITTER_MS)
  const remaining = target - now()
  if (remaining > 0) await sleep(remaining)
}
