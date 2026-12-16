import type { RenderedEmail } from './erasure-confirmation'

export interface ExistingAccountEmailData {
  /** Absolute sign-in URL on the trusted site origin. */
  signInUrl: string
  /** Absolute forgot-password URL on the trusted site origin. */
  resetUrl: string
}

/**
 * Sent to the owner of an address that someone tried to register again.
 *
 * Takes only trusted URLs. It must never take the registrant's name, agency name or any other
 * request field: those come from whoever submitted the form, who may not own this address.
 */
export function renderExistingAccountEmail({
  signInUrl,
  resetUrl,
}: ExistingAccountEmailData): RenderedEmail {
  const subject = 'Someone tried to create a Hudo account with your email'
  const intro =
    'Someone tried to create a Hudo account using this email address, but you already have one.'

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="font-family:sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#111827">
  <h2 style="margin:0 0 12px;font-size:20px">${subject}</h2>
  <p style="margin:0 0 16px;color:#374151">${intro}</p>
  <p style="margin:0 0 16px;color:#374151">If that was you, <a href="${signInUrl}">sign in</a> instead, or <a href="${resetUrl}">reset your password</a> if you have forgotten it.</p>
  <p style="margin:0;color:#6b7280;font-size:14px">If it wasn't you, you can ignore this email. Your account has not been changed.</p>
</body>
</html>`

  const text = `${intro}

If that was you, sign in instead: ${signInUrl}
Forgotten your password? Reset it: ${resetUrl}

If it wasn't you, you can ignore this email. Your account has not been changed.
`

  return { subject, html, text }
}
