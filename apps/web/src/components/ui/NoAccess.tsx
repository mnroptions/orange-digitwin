import { Link } from 'react-router'
import { ShieldAlert } from 'lucide-react'

/** Shown on a page whose role the signed-in user does not have. */
export function NoAccess() {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-border bg-surface px-6 py-14 text-center">
      <ShieldAlert size={36} className="text-ink-faint" aria-hidden="true" />
      <h1 className="text-xl font-semibold text-ink">No access</h1>
      <p className="max-w-sm text-sm text-ink-soft">
        Your role cannot open this page. Ask an operator or a super admin if you believe you should have access.
      </p>
      <Link to="/dashboard" className="text-sm font-medium text-accent-text hover:underline">
        Back to the dashboard
      </Link>
    </div>
  )
}