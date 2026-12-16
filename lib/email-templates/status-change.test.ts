import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { renderStatusChangeEmail } from './status-change'

const base = {
  recipientName: 'Tia',
  videoTitle: 'Reel',
  agentName: 'Alex',
  videoUrl: 'https://app.test/videos/abc',
}

describe('renderStatusChangeEmail', () => {
  it('approved copy and link', () => {
    const r = renderStatusChangeEmail({ ...base, status: 'approved' })
    assert.equal(r.subject, 'Reel was approved')
    assert.match(r.html, /href="https:\/\/app\.test\/videos\/abc"/)
  })
  it('changes requested copy says comments, never notes', () => {
    const r = renderStatusChangeEmail({ ...base, status: 'changes_requested' })
    assert.equal(r.subject, 'Changes requested on Reel')
    assert.match(r.html, /comments/)
    assert.doesNotMatch(r.html, /notes/i)
  })
  it('escapes title, agent and recipient names', () => {
    const r = renderStatusChangeEmail({
      ...base,
      recipientName: '<b>T</b>',
      videoTitle: '<script>x</script>',
      agentName: '"><img src=x>',
      status: 'changes_requested',
    })
    assert.doesNotMatch(r.html, /<script>|<img|<b>T/)
    assert.match(r.html, /&lt;script&gt;/)
  })
})
