import { useState } from 'react'
import { Link } from 'react-router'
import { Logo } from '../components/Logo'
import { SimBadge } from '../components/ui/Badge'

/** The logo picture; when the file cannot be loaded — the municipal emblem is not
 *  part of the free public copy — the organisation name shows as text instead of
 *  a broken image. */
function LogoImage({ src, name }: { src: string; name: string }) {
  const [failed, setFailed] = useState(false)
  if (failed) {
    return (
      <div className="flex h-20 w-20 items-center justify-center rounded-lg border border-dashed border-border-strong p-2 text-center text-xs font-semibold leading-tight text-ink">
        {name}
      </div>
    )
  }
  return (
    <img
      src={src}
      alt={`Logo of ${name}`}
      className="h-20 w-20 object-contain"
      onError={() => setFailed(true)}
    />
  )
}

/** Where each piece of the app comes from, from data/SOURCES.md. */
const SOURCES = [
  {
    what: 'City border, roads, lakes, rivers, sites, metro track and station positions',
    source: 'OpenStreetMap (relations 12969115, 9565725, 10659361), via the Overpass API',
    licence: 'ODbL 1.0, © OpenStreetMap contributors',
  },
  {
    what: 'Station names in English and Marathi, opening dates, layout',
    source: 'Wikipedia, "List of Nagpur Metro stations"',
    licence: 'CC BY-SA 4.0',
  },
  {
    what: 'Logos of the two real organisations',
    source: 'Wikimedia Commons / English Wikipedia, made smaller',
    licence: 'Nagpur Metro logo: public domain shapes, trademark of MMRL. Municipal logo: fair use, emblem of the Nagpur Municipal Corporation',
  },
]

const LOGOS = [
  {
    src: '/logos/nagpur-metro.png',
    name: 'Maha Metro Nagpur',
    note: 'Trademark of Maharashtra Metro Rail Corporation Limited. Shown only to name the real organisation this twin is about.',
  },
  {
    src: '/logos/nagpur-municipal-corporation.png',
    name: 'Nagpur Municipal Corporation',
    note: 'Emblem of the Nagpur Municipal Corporation, used here under fair use to name the real organisation.',
  },
]

/** Public page: what is simulated, where the data comes from and the two real logos. */
export function About() {
  return (
    <div className="flex min-h-screen flex-col bg-bg text-ink">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-4 py-3">
          <Link to="/" className="flex items-center gap-2 hover:opacity-80">
            <Logo size={28} />
            <span className="text-base font-semibold tracking-tight sm:text-lg">Orange DigiTwin</span>
          </Link>
          <div className="flex items-center gap-3">
            <Link to="/architecture" className="text-sm text-ink-soft underline decoration-border-strong hover:text-ink">
              Architecture
            </Link>
            <SimBadge />
            <Link
              to="/login"
              className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-on-accent transition-colors hover:bg-accent-strong"
            >
              Sign in
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1">
        <section className="mx-auto max-w-3xl px-4 pt-10 md:pt-14">
          <h1 className="text-2xl font-bold tracking-tight md:text-3xl">About this twin</h1>
          <p className="mt-3 text-base text-ink-soft">
            Orange DigiTwin is a digital twin of the Nagpur metro: real geography, simulated life.
            Trains run on the real track with simulated schedules, and every passenger, sensor reading
            and ticket is made up for the demo.
          </p>
        </section>

        <section className="mx-auto max-w-3xl px-4 pt-8">
          <h2 className="text-lg font-semibold">What is simulated</h2>
          <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-ink-soft">
            <li>Fares, passengers, tickets, wallets and gates — play money only, no real payment is ever taken.</li>
            <li>Train departures, occupancies and the live passenger flow between stations.</li>
            <li>Sensor readings: passenger counts, power, air quality and traffic levels.</li>
            <li>All accounts, including the demo ones, are part of the simulation.</li>
          </ul>
          <p className="mt-3 text-sm text-ink-soft">
            What is real: the city border, roads, water, metro alignment and station positions, taken from OpenStreetMap,
            and the station names and opening dates, from Wikipedia.
          </p>
        </section>

        <section className="mx-auto max-w-3xl px-4 pt-8">
          <h2 className="text-lg font-semibold">The two real organisations</h2>
          <p className="mt-2 text-sm text-ink-soft">
            This app is about the Nagpur metro and its city, so the two real organisations are named and their
            marks shown here — only here, and only to name them. They are never the brand of this app, and no
            connection with these organisations is claimed.
          </p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {LOGOS.map((logo) => (
              <div key={logo.src} className="flex flex-col items-center gap-3 rounded-xl border border-border bg-surface p-4 text-center">
                <LogoImage src={logo.src} name={logo.name} />
                <p className="text-sm font-semibold text-ink">{logo.name}</p>
                <p className="text-xs text-ink-soft">{logo.note}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mx-auto max-w-3xl px-4 py-8">
          <h2 className="text-lg font-semibold">Sources and licences</h2>
          <div role="region" aria-label="Sources and licences" tabIndex={0} className="mt-3 overflow-x-auto rounded-xl border border-border">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-surface-2 text-left text-ink-soft">
                  <th scope="col" className="px-3 py-2 font-medium">What</th>
                  <th scope="col" className="px-3 py-2 font-medium">Source</th>
                  <th scope="col" className="px-3 py-2 font-medium">Licence</th>
                </tr>
              </thead>
              <tbody>
                {SOURCES.map((row) => (
                  <tr key={row.what} className="border-b border-border last:border-b-0">
                    <td className="px-3 py-2 text-ink">{row.what}</td>
                    <td className="px-3 py-2 text-ink-soft">{row.source}</td>
                    <td className="px-3 py-2 text-ink-soft">{row.licence}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs text-ink-faint">
            <a
              href="https://www.openstreetmap.org/copyright"
              className="underline decoration-border-strong hover:text-ink"
            >
              © OpenStreetMap contributors
            </a>{' '}
            (ODbL) · station names and opening dates: Wikipedia (CC BY-SA 4.0) · checked 31 December 2026
          </p>
        </section>
      </main>

      <footer className="border-t border-border px-4 py-4 text-center text-sm text-ink-faint">
        Simulation. Not an official service of Maha Metro or the city.
      </footer>
    </div>
  )
}