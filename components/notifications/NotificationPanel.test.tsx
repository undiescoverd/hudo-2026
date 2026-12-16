/**
 * S5-NOTIF-001: the bell shows the three talent status messages and opens the video.
 * Run: pnpm exec tsx --test components/notifications/NotificationPanel.test.tsx
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { notificationTitle } from './NotificationPanel'
import { notificationHref } from '../../hooks/useNotifications'
import { talentStatusMessage } from '../../lib/notifications'

describe('NotificationPanel — talent status alerts', () => {
  const cases = [
    ['changes_requested', 'Changes requested on Reel'],
    ['approved', 'Reel was approved'],
    ['in_review', 'Your agent is reviewing Reel'],
  ] as const

  for (const [status, text] of cases) {
    it(`renders "${text}" and opens the video`, () => {
      const n = {
        type: 'status_changed' as const,
        payload: { message: talentStatusMessage(status, 'Reel'), new_status: status },
        video_id: 'vid-1',
      }
      assert.equal(notificationTitle(n), text)
      assert.equal(notificationHref(n), '/videos/vid-1')
    })
  }

  it('an agent upload notice (no payload) keeps the generic label', () => {
    assert.equal(notificationTitle({ type: 'status_changed', payload: null }), 'Status changed')
  })
})

describe('NotificationPanel — long titles', () => {
  it('clamps a 200-character unbroken title to two lines and breaks it', async () => {
    const React = await import('react')
    // tsx compiles the panel's JSX with the classic runtime, which needs a global React.
    ;(globalThis as { React?: unknown }).React = React
    const { renderToStaticMarkup } = await import('react-dom/server')
    const { AppRouterContext } =
      await import('next/dist/shared/lib/app-router-context.shared-runtime')
    const { NotificationPanel } = await import('./NotificationPanel')
    const long = 'x'.repeat(200)
    const html = renderToStaticMarkup(
      React.createElement(
        AppRouterContext.Provider,
        { value: {} as never },
        React.createElement(NotificationPanel, {
          notifications: [
            {
              id: 'n1',
              type: 'status_changed',
              video_id: 'vid-1',
              payload: { message: long },
              read_at: null,
              created_at: new Date().toISOString(),
            },
          ] as never,
          unreadCount: 1,
          isLoading: false,
          onMarkRead: async () => {},
          onMarkAllRead: async () => {},
          onClose: () => {},
        })
      )
    )
    const title = html.match(/<p class="([^"]*)">x{200}<\/p>/)
    assert.ok(title, 'title paragraph rendered')
    assert.match(title[1], /\bbreak-words\b/)
    assert.match(title[1], /\bline-clamp-2\b/)
  })
})
