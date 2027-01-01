import { Link } from 'react-router'
import { SimBadge } from '../components/ui/Badge'
import { SkipLink } from '../components/layout/SkipLink'

export function NotFound() {
  return (
    <>
      <SkipLink />
      <main id="main" tabIndex={-1} className="flex flex-col items-center gap-4 px-4 py-20 text-center">
        <h1 className="text-2xl font-semibold text-ink">Page not found</h1>
        <p className="text-sm text-ink-soft">The page you are looking for does not exist in the twin.</p>
        <SimBadge />
        <p className="text-sm text-ink-soft">
          <Link to="/dashboard" className="inline-flex min-h-10 items-center font-medium text-accent-text hover:underline">
            Go to the dashboard
          </Link>{' '}
          or{' '}
          <Link to="/" className="inline-flex min-h-10 items-center font-medium text-accent-text hover:underline">
            the landing page
          </Link>
          .
        </p>
      </main>
    </>
  )
}