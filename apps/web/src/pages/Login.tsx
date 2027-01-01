import { useState, type FormEvent } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router'
import { getSites, getStations } from '@twin/shared'
import { useAuth } from '../auth'
import { Logo } from '../components/Logo'
import { CityScene } from '../components/CityScene'
import { SimBadge } from '../components/ui/Badge'
import { SkipLink } from '../components/layout/SkipLink'
import { Button } from '../components/ui/Button'
import { TextField } from '../components/ui/Field'

const demoAccounts = [
  { label: 'Passenger', username: 'demouser', password: 'demouser', hint: 'trains, tickets, wallet' },
  { label: 'Operator', username: 'demoadmin', password: 'demoadmin', hint: 'alerts, gates, revenue' },
  { label: 'Super admin', username: 'superadmin', password: 'superadmin', hint: 'everything, including accounts' },
]

/** The sign-in page: brand panel, labelled fields, three demo accounts and clear errors. */
export function Login() {
  const { user, login } = useAuth()
  const navigate = useNavigate()
  // Demo account cards on the landing page link here with ?user=<name> pre-filled.
  const [searchParams] = useSearchParams()
  const [username, setUsername] = useState(() => searchParams.get('user') ?? '')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  if (user !== null) return <Navigate to="/dashboard" replace />

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await login(username, password)
      navigate('/dashboard', { replace: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed. Try again.')
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-bg text-ink">
      <SkipLink />
      <div className="flex flex-1 flex-col lg:flex-row">
      {/* Brand panel on large screens: the city at night behind the wordmark. */}
      <aside className="relative isolate hidden overflow-hidden bg-ink lg:flex lg:w-2/5 lg:flex-col lg:justify-end">
        <CityScene phase="night" />
        {/* Strong enough at heading height that white text never sits on the light train. */}
        <div className="absolute inset-0 bg-gradient-to-t from-[#0d1424]/95 via-[#0d1424]/60 to-transparent" aria-hidden="true" />
        <div className="relative px-10 pb-12">
          <div className="flex items-center gap-3">
            <Logo size={30} />
            <span className="text-sm font-semibold tracking-tight text-white/90">Orange DigiTwin</span>
          </div>
          <h2 className="display mt-6 text-3xl text-white xl:text-4xl">Nagpur, the orange city — at a glance.</h2>
          <p className="mt-3 max-w-md text-sm leading-relaxed text-white/70">
            Trains on both lines, passenger counts, air quality and alerts, all in one live view of the metro.
          </p>
          <div className="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-sm text-white/70">
            <span>
              <span className="tnum font-semibold text-white">{getStations().length}</span> stations
            </span>
            <span>
              <span className="tnum font-semibold text-white">2</span> lines
            </span>
            <span>
              <span className="tnum font-semibold text-white">{getSites().length}</span> sensor sites
            </span>
          </div>
        </div>
      </aside>

      <main id="main" tabIndex={-1} className="flex flex-1 items-center justify-center bg-gradient-to-b from-accent-soft/60 via-bg to-bg px-4 py-10">
        <div className="w-full max-w-md">
          {/* Compact brand row on small screens. */}
          <div className="mb-6 flex items-center gap-2 lg:hidden">
            <Logo size={26} />
            <span className="text-sm font-semibold tracking-tight">Orange DigiTwin</span>
          </div>

          <div className="rounded-xl border border-border bg-surface p-6 sm:p-8">
            <div className="flex items-center justify-between gap-2">
              <p className="kicker">Sign in</p>
              <SimBadge />
            </div>
            <h1 className="display mt-2 text-2xl">Enter the control room</h1>
            <p className="mt-2 text-sm text-ink-soft">
              Use one of the demo accounts below, or your own credentials.
            </p>
            <form onSubmit={handleSubmit} className="mt-6 flex flex-col gap-4">
              <TextField
                label="Username"
                id="username"
                name="username"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
              />
              <TextField
                label="Password"
                id="password"
                name="password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              {error !== null && (
                <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
                  {error}
                </p>
              )}
              <Button type="submit" disabled={busy || username === '' || password === ''}>
                {busy ? 'Signing in…' : 'Sign in'}
              </Button>
            </form>
          </div>

          <div className="mt-6 rounded-xl border border-border bg-surface-2/50 p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-ink-faint">Demo accounts</p>
            <ul className="mt-3 flex flex-col gap-2">
              {demoAccounts.map((account) => (
                <li key={account.label} className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-ink">{account.username}</p>
                    <p className="text-xs text-ink-faint">{account.hint}</p>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={busy}
                    onClick={() => {
                      setUsername(account.username)
                      setPassword(account.password)
                      setError(null)
                    }}
                  >
                    {account.label}
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </main>
      </div>

      <footer className="border-t border-border px-4 py-4 text-center text-sm text-ink-faint">
        Simulation. Not an official service of Maha Metro or the city.
      </footer>
    </div>
  )
}