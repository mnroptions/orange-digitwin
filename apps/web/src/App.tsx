import { lazy, Suspense } from 'react'
import { Route, Routes } from 'react-router'
import { UpdateNotice } from './components/layout/UpdateNotice'
import { Landing } from './pages/Landing'
import { Login } from './pages/Login'
import { NotFound } from './pages/NotFound'

// The app frame (sidebar, bottom nav, live feed) only loads for signed-in routes.
const AppShell = lazy(() => import('./components/layout/AppShell').then((m) => ({ default: m.AppShell })))

// Route-level chunks: the heavy pages (charts, map) load only when their route is
// visited, keeping the initial bundle small for the public landing and login pages.
const Dashboard = lazy(() => import('./pages/Dashboard').then((m) => ({ default: m.Dashboard })))
const MapPage = lazy(() => import('./pages/MapPage').then((m) => ({ default: m.MapPage })))
const CityPage = lazy(() => import('./pages/CityPage').then((m) => ({ default: m.CityPage })))
const Stations = lazy(() => import('./pages/Stations').then((m) => ({ default: m.Stations })))
const StationDetail = lazy(() => import('./pages/StationDetail').then((m) => ({ default: m.StationDetail })))
const Alerts = lazy(() => import('./pages/Alerts').then((m) => ({ default: m.Alerts })))
const Settings = lazy(() => import('./pages/Settings').then((m) => ({ default: m.Settings })))
const Tickets = lazy(() => import('./pages/Tickets').then((m) => ({ default: m.Tickets })))
const Wallet = lazy(() => import('./pages/Wallet').then((m) => ({ default: m.Wallet })))
const Flow = lazy(() => import('./pages/Flow').then((m) => ({ default: m.Flow })))
const Revenue = lazy(() => import('./pages/Revenue').then((m) => ({ default: m.Revenue })))
const Admin = lazy(() => import('./pages/Admin').then((m) => ({ default: m.Admin })))
const About = lazy(() => import('./pages/About').then((m) => ({ default: m.About })))
const ArchitecturePage = lazy(() => import('./pages/Architecture').then((m) => ({ default: m.Architecture })))

export default function App() {
  return (
    <>
      <Suspense fallback={<p className="p-4 text-sm text-ink-soft">Loading…</p>}>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/login" element={<Login />} />
          <Route path="/about" element={<About />} />
          <Route path="/architecture" element={<ArchitecturePage />} />
          <Route element={<AppShell />}>
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/map" element={<MapPage />} />
            <Route path="/city" element={<CityPage />} />
            <Route path="/stations" element={<Stations />} />
            <Route path="/stations/:id" element={<StationDetail />} />
            <Route path="/tickets" element={<Tickets />} />
            <Route path="/wallet" element={<Wallet />} />
            <Route path="/flow" element={<Flow />} />
            <Route path="/alerts" element={<Alerts />} />
            <Route path="/revenue" element={<Revenue />} />
            <Route path="/admin" element={<Admin />} />
            <Route path="/settings" element={<Settings />} />
          </Route>
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
      <UpdateNotice />
    </>
  )
}