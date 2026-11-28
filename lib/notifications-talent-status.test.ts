/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * S5-NOTIF-001: notifyTalentOfStatusChange, and the digest never re-sending status rows.
 * Run: RESEND_API_KEY=re_test pnpm exec tsx --test lib/notifications-talent-status.test.ts
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { sendEmail } from './email'

type EmailSender = typeof sendEmail

describe('batchAndSendNotifications skips status_changed rows', () => {
  it('only reads unsent new_comment rows, so instantly emailed status rows are never re-sent', async () => {
    const { batchAndSendNotifications } = await import('./notifications')
    const filters: Array<[string, string, unknown]> = []
    const chain: Record<string, unknown> = {}
    chain.select = () => chain
    chain.is = (c: string, v: unknown) => (filters.push(['is', c, v]), chain)
    chain.eq = (c: string, v: unknown) => (filters.push(['eq', c, v]), chain)
    chain.then = (f: (r: unknown) => void) => {
      const r = { data: [], error: null }
      f(r)
      return Promise.resolve(r)
    }
    const admin = { from: () => chain } as unknown as SupabaseClient
    let sends = 0
    const res = await batchAndSendNotifications({
      admin,
      emailSender: (async () => void sends++) as unknown as EmailSender,
    })
    assert.deepEqual(res, { sent: 0, errors: 0 })
    assert.equal(sends, 0)
    assert.ok(filters.some(([k, c, v]) => k === 'eq' && c === 'type' && v === 'new_comment'))
    assert.ok(filters.some(([k, c, v]) => k === 'is' && c === 'sent_at' && v === null))
  })
})

function makeStatusAdmin(opts: { emailEnabled?: boolean | null; insertError?: boolean } = {}) {
  const inserted: any[] = []
  const stamped: string[] = []
  const admin = {
    from(table: string) {
      const chain: Record<string, any> = {}
      chain.select = () => chain
      chain.eq = (_c: string, v: string) => {
        if (table === 'notifications') {
          stamped.push(v)
          return Promise.resolve({ error: null })
        }
        return chain
      }
      chain.insert = (row: any) => {
        inserted.push(row)
        return chain
      }
      chain.update = () => chain
      chain.single = () =>
        Promise.resolve(
          opts.insertError
            ? { data: null, error: { message: 'boom' } }
            : { data: { id: 'n1' }, error: null }
        )
      chain.maybeSingle = () => {
        if (table === 'notification_preferences')
          return Promise.resolve({
            data: opts.emailEnabled === null ? null : { email_enabled: opts.emailEnabled ?? true },
            error: null,
          })
        return Promise.resolve({ data: { email: 't@x.test', full_name: 'Tia' }, error: null })
      }
      return chain
    },
  }
  return { admin: admin as unknown as SupabaseClient, inserted, stamped }
}

describe('notifyTalentOfStatusChange', () => {
  const base = {
    agencyId: 'ag',
    videoId: 'v1',
    videoTitle: 'Reel',
    talentId: 'talent-1',
    actorId: 'agent-1',
    actorName: 'Alex',
  }

  it('approved: bell, email, then stamps sent_at', async () => {
    const { notifyTalentOfStatusChange } = await import('./notifications')
    const { admin, inserted, stamped } = makeStatusAdmin()
    const sent: any[] = []
    await notifyTalentOfStatusChange(
      { ...base, status: 'approved' },
      { admin, emailSender: (async (m: any) => void sent.push(m)) as unknown as EmailSender }
    )
    assert.equal(inserted[0].payload.message, 'Reel was approved')
    assert.equal(sent.length, 1)
    assert.deepEqual(stamped, ['n1'])
  })

  it('in_review: bell only', async () => {
    const { notifyTalentOfStatusChange } = await import('./notifications')
    const { admin, inserted } = makeStatusAdmin()
    let sends = 0
    await notifyTalentOfStatusChange(
      { ...base, status: 'in_review' },
      { admin, emailSender: (async () => void sends++) as unknown as EmailSender }
    )
    assert.equal(inserted.length, 1)
    assert.equal(inserted[0].payload.message, 'Your agent is reviewing Reel')
    assert.equal(sends, 0)
  })

  it('preference off: no email; a throwing sender does not throw or stamp', async () => {
    const { notifyTalentOfStatusChange } = await import('./notifications')
    let sends = 0
    const off = makeStatusAdmin({ emailEnabled: false })
    await notifyTalentOfStatusChange(
      { ...base, status: 'approved' },
      { admin: off.admin, emailSender: (async () => void sends++) as unknown as EmailSender }
    )
    assert.equal(sends, 0)
    const on = makeStatusAdmin()
    await assert.doesNotReject(
      notifyTalentOfStatusChange(
        { ...base, status: 'approved' },
        {
          admin: on.admin,
          emailSender: (async () => {
            throw new Error('resend down')
          }) as unknown as EmailSender,
        }
      )
    )
    assert.equal(on.stamped.length, 0)
  })

  it('actor is talent, or no talent: nothing', async () => {
    const { notifyTalentOfStatusChange } = await import('./notifications')
    const { admin, inserted } = makeStatusAdmin()
    await notifyTalentOfStatusChange(
      { ...base, talentId: 'agent-1', status: 'approved' },
      { admin }
    )
    await notifyTalentOfStatusChange({ ...base, talentId: null, status: 'approved' }, { admin })
    assert.equal(inserted.length, 0)
  })

  it('bell insert failure: no email, no throw', async () => {
    const { notifyTalentOfStatusChange } = await import('./notifications')
    const { admin } = makeStatusAdmin({ insertError: true })
    let sends = 0
    await notifyTalentOfStatusChange(
      { ...base, status: 'approved' },
      { admin, emailSender: (async () => void sends++) as unknown as EmailSender }
    )
    assert.equal(sends, 0)
  })
})
