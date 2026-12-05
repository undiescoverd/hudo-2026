'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { grantConsent, denyConsent } from '@/lib/posthog'

export function CookieConsentBanner() {
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const consent = localStorage.getItem('hudo_cookie_consent')
    if (!consent) {
      setVisible(true)
    }
  }, [])

  if (!visible) return null

  function handleAccept() {
    grantConsent()
    setVisible(false)
  }

  function handleDecline() {
    denyConsent()
    setVisible(false)
  }

  return <CookieConsentBar onAccept={handleAccept} onDecline={handleDecline} />
}

/**
 * The bar itself. It is a top bar in normal document flow (first thing in <body>), not
 * fixed or stacked, so it pushes the page down and can never cover a control. It goes
 * away once answered and the page returns to normal.
 */
export function CookieConsentBar({
  onAccept,
  onDecline,
}: {
  onAccept: () => void
  onDecline: () => void
}) {
  return (
    <div role="region" aria-label="Cookie consent" className="border-b bg-background p-4">
      <div className="mx-auto flex max-w-screen-xl items-center justify-between gap-4">
        <p className="text-sm text-muted-foreground">
          We use cookies to improve your experience. By accepting, you allow us to collect anonymous
          usage data. See our{' '}
          <Link href="/privacy" className="underline underline-offset-4 hover:text-foreground">
            Privacy Policy
          </Link>
          .
        </p>
        <div className="flex shrink-0 gap-2">
          <button
            onClick={onDecline}
            className="rounded-md border px-4 py-2 text-sm hover:bg-muted"
          >
            Decline
          </button>
          <button
            onClick={onAccept}
            className="rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground hover:bg-primary/90"
          >
            Accept
          </button>
        </div>
      </div>
    </div>
  )
}
