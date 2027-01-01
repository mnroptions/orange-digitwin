import { useEffect } from 'react'
import {
  Bell,
  Box,
  Coins,
  LayoutDashboard,
  LogOut,
  Map as MapIcon,
  Settings as SettingsIcon,
  ShieldCheck,
  Tickets,
  TrainFront,
  Wallet as WalletIcon,
  Waves,
} from 'lucide-react'
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { clsx } from 'clsx'
import type { Role } from '@twin/shared'
import { useAuth } from '../../auth'
import { apiFetch } from '../../lib/api'
import type { ApiWallet } from '../../lib/api'
import { fmtNumber } from '../../lib/format'
import { connectLiveFeed, applyLiveReadings } from '../../lib/live'
import { Logo } from '../Logo'
import { LoadingState } from '../ui/States'
import { Button } from '../ui/Button'
import { SimBadge } from '../ui/Badge'
import { ColorModeButtons } from './ColorModeButtons'
import { SkipLink } from './SkipLink'
import { MoreMenu } from './MoreMenu'

interface NavItem {
  to: string
  label: string
  Icon: typeof LayoutDashboard
}

/** Navigation items; the role-gated pages only appear for the roles that may use them. */
function navItems(role: Role): NavItem[] {
  const items: NavItem[] = [
    { to: '/dashboard', label: 'Dashboard', Icon: LayoutDashboard },
    { to: '/map', label: 'Map', Icon: MapIcon },
    { to: '/city', label: '3D city', Icon: Box },
    { to: '/stations', label: 'Stations', Icon: TrainFront },
    { to: '/tickets', label: 'Tickets', Icon: Tickets },
    { to: '/flow', label: 'Flow', Icon: Waves },
    { to: '/alerts', label: 'Alerts', Icon: Bell },
    { to: '/settings', label: 'Settings', Icon: SettingsIcon },
  ]
  if (role === 'operator' || role === 'superadmin') items.push({ to: '/revenue', label: 'Revenue', Icon: Coins })
  if (role === 'superadmin') items.push({ to: '/admin', label: 'Admin', Icon: ShieldCheck })
  return items
}

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  clsx(
    'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
    isActive ? 'bg-accent-soft text-accent-text' : 'text-ink-soft hover:bg-surface-2 hover:text-ink',
  )

const bottomNavClass = ({ isActive }: { isActive: boolean }) =>
  clsx(
    'flex min-w-0 flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-medium',
    isActive ? 'text-accent-text' : 'text-ink-soft',
  )

/**
 * The authenticated app frame: sidebar on desktop, top bar + bottom nav on
 * phones. Redirects to /login when signed out.
 */
export function AppShell() {
  const { user, status, logout } = useAuth()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { pathname } = useLocation()
  const authed = status === 'authed' && user !== null
  // The map and the 3D city fill the whole content area edge to edge; every
  // other page keeps the centered, padded column.
  const fullBleed = pathname === '/map' || pathname === '/city'

  const walletQuery = useQuery({
    queryKey: ['wallet'],
    queryFn: () => apiFetch<ApiWallet>('/api/wallet'),
    enabled: authed,
    staleTime: 30_000,
  })
  const walletBalance = walletQuery.data?.balance
  const walletLabel = walletBalance === undefined ? '—' : `₹${fmtNumber(walletBalance)}`

  useEffect(() => {
    if (!authed) return
    return connectLiveFeed({
      onReadings: (readings) => applyLiveReadings(queryClient, readings),
      onAlert: () => {
        void queryClient.invalidateQueries({ queryKey: ['alerts'] })
      },
    })
  }, [authed, queryClient])

  if (status === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg p-8">
        <div className="w-64">
          <LoadingState rows={3} label="Checking your session" />
        </div>
      </div>
    )
  }
  if (status === 'anon' || user === null) return <Navigate to="/login" replace />

  const handleSignOut = () => {
    void logout().then(() => navigate('/login', { replace: true }))
  }

  const items = navItems(user.role)
  // Phones: the four busiest destinations stay one tap away in the bottom
  // bar; everything else lives behind the "More menu" button. The list is by
  // label, not position, so nav order changes cannot shuffle the bar.
  const barLabels = ['Dashboard', 'Map', 'Stations', 'Tickets']
  const barItems = items.filter(({ label }) => barLabels.includes(label))
  const menuItems = items.filter(({ label }) => !barLabels.includes(label))

  return (
    <div className="flex min-h-screen bg-bg">
      <SkipLink />
      <aside className="hidden w-60 shrink-0 flex-col border-r border-border bg-surface md:flex">
        <div className="flex items-center gap-2 border-b border-border px-4 py-4">
          <Logo size={28} />
          <span className="text-sm font-semibold tracking-tight text-ink">Orange DigiTwin</span>
        </div>
        {/* The data-source badge lives once, in the shell — on every page. */}
        <div className="border-b border-border px-4 py-2">
          <SimBadge />
        </div>
        <nav aria-label="Main" className="flex flex-1 flex-col gap-1 p-3">
          {items.map(({ to, label, Icon }) => (
            <NavLink key={to} to={to} className={navLinkClass}>
              <Icon size={18} aria-hidden="true" />
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="flex flex-col gap-3 border-t border-border p-3">
          <Link
            to="/wallet"
            className="flex items-center gap-2 rounded-lg bg-surface-2 px-3 py-2 text-sm font-semibold text-ink transition-colors hover:bg-accent-soft hover:text-accent-text"
          >
            <WalletIcon size={16} aria-hidden="true" />
            <span className="tnum">{walletLabel}</span>
          </Link>
          <ColorModeButtons compact />
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-sm text-ink-soft" title={user.username}>
              {user.username}
            </span>
            <Button variant="ghost" size="sm" onClick={handleSignOut}>
              <LogOut size={16} aria-hidden="true" />
              Sign out
            </Button>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Phone bar: the short mark alone — the wordmark would wrap at 375px.
            Colour mode lives in Settings on phones. */}
        <header className="flex items-center justify-between gap-2 border-b border-border bg-surface px-4 py-2 md:hidden">
          <div className="flex min-w-0 items-center gap-2">
            <Logo size={24} />
            <span className="sr-only">Orange DigiTwin</span>
            {/* Phones carry the badge in the top bar (no sidebar here). */}
            <SimBadge />
          </div>
          <div className="flex items-center gap-1">
            <Link
              to="/wallet"
              aria-label={`Wallet balance ${walletLabel}`}
              className="flex items-center gap-1 rounded-full bg-surface-2 px-3 py-2 text-xs font-semibold text-ink"
            >
              <WalletIcon size={14} aria-hidden="true" />
              <span className="tnum">{walletLabel}</span>
            </Link>
            <Button variant="ghost" size="sm" onClick={handleSignOut} aria-label="Sign out">
              <LogOut size={16} aria-hidden="true" />
            </Button>
          </div>
        </header>

        <main
          id="main"
          tabIndex={-1}
          className={fullBleed
            ? 'flex min-h-0 w-full flex-1 flex-col pb-16 md:pb-0'
            : 'mx-auto w-full max-w-6xl flex-1 px-4 pb-24 pt-4 md:px-6 md:pb-6 md:pt-6'}
        >
          <Outlet />
          {/* On the full-bleed map and city pages the content reaches the footer:
              no gap, so the picture runs edge to edge. */}
          <footer className={fullBleed ? 'border-t border-border pt-3 text-center text-sm text-ink-faint' : 'mt-10 border-t border-border pt-4 text-center text-sm text-ink-faint'}>
            Simulation. Not an official service of Maha Metro or the city.
          </footer>
        </main>

        <nav
          aria-label="Main"
          className="fixed inset-x-0 bottom-0 z-20 flex border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
        >
          {barItems.map(({ to, label, Icon }) => (
            <NavLink key={to} to={to} className={bottomNavClass}>
              <Icon size={20} aria-hidden="true" />
              {label}
            </NavLink>
          ))}
          <MoreMenu items={menuItems} />
        </nav>
      </div>
    </div>
  )
}