type Props = {
  mode: 'signed-in' | 'mismatch'
  signedInEmail: string
  inviteEmail: string
  onSignOut?: () => void
  signingOut?: boolean
}

/** Tells a signed-in visitor which account an invite link will (or won't) go into. */
export function InviteSessionNotice({
  mode,
  signedInEmail,
  inviteEmail,
  onSignOut,
  signingOut,
}: Props) {
  if (mode === 'signed-in') {
    return (
      <p className="rounded-md bg-muted px-3 py-2 text-sm">
        You&apos;re signed in as <strong>{signedInEmail}</strong>. Accept to add this agency to your
        account.
      </p>
    )
  }
  return (
    <div role="alert" className="space-y-3 rounded-md border border-destructive/40 px-3 py-3">
      <p className="text-sm">
        You&apos;re signed in as <strong>{signedInEmail}</strong>, but this invitation is for{' '}
        <strong>{inviteEmail}</strong>. Sign out, then open the link again.
      </p>
      <button
        type="button"
        onClick={onSignOut}
        disabled={signingOut}
        className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
      >
        {signingOut ? 'Signing out...' : 'Sign out'}
      </button>
    </div>
  )
}
