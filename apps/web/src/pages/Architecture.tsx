import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Pause, Play } from 'lucide-react'
import { Logo } from '../components/Logo'
import { SimBadge } from '../components/ui/Badge'
import phase1 from '../../../../docs/diagrams/phase-1-today.svg?raw'
import phase2 from '../../../../docs/diagrams/phase-2-live-data.svg?raw'
import phase3 from '../../../../docs/diagrams/phase-3-scale.svg?raw'
import phase4 from '../../../../docs/diagrams/phase-4-city-platform.svg?raw'
import overall from '../../../../docs/diagrams/overall-future.svg?raw'

type Step = { n: number; title: string; text: string }
type Tab = { id: string; label: string; planned: boolean; svg: string; steps: Step[] }

/** The five diagrams, in tour order, with one step of text per numbered block. */
const TABS: Tab[] = [
  {
    id: 'phase-1',
    label: 'Phase 1 — today',
    planned: false,
    svg: phase1,
    steps: [
      { n: 1, title: 'Browser / PWA', text: 'Readers open the app in a browser and can install it to their home screen.' },
      { n: 2, title: 'HTTPS entry', text: 'Every request arrives at the app encrypted.' },
      { n: 3, title: 'App: API + web', text: 'One app serves the web interface and answers the API.' },
      { n: 4, title: 'Simulator', text: 'Made-up readings are produced every 10 seconds and sent on.' },
      { n: 5, title: 'Migrations', text: 'Database schema changes are versioned and applied on every deploy.' },
      { n: 6, title: 'PostgreSQL + TimescaleDB', text: 'Readings are stored as a time series and queried back.' },
      { n: 7, title: 'Backup', text: 'A dump of the database is kept for 14 days.' },
    ],
  },
  {
    id: 'phase-2',
    label: 'Phase 2 — live data',
    planned: true,
    svg: phase2,
    steps: [
      { n: 1, title: 'Train feed', text: 'An adapter reads train positions and occupancy from the real feed.' },
      { n: 2, title: 'Gate feed', text: 'An adapter reads entry and exit counts from the station gates.' },
      { n: 3, title: 'Sensor feed', text: 'An adapter reads passenger counts, power, air and traffic from sensors.' },
      { n: 4, title: 'Message queue', text: 'All three feeds buffer their events in one queue.' },
      { n: 5, title: 'Validation', text: 'Every event is checked and cleaned before it is stored.' },
      { n: 6, title: 'App: API + web', text: 'The app reads clean events and shows them live.' },
      { n: 7, title: 'PostgreSQL + TimescaleDB', text: 'Clean events are stored as a time series.' },
    ],
  },
  {
    id: 'phase-3',
    label: 'Phase 3 — scale',
    planned: true,
    svg: phase3,
    steps: [
      { n: 1, title: 'Readers', text: 'Readers ask for pages, both static and dynamic.' },
      { n: 2, title: 'CDN', text: 'Static content is served from the edge, close to the reader.' },
      { n: 3, title: 'Load balancer', text: 'Dynamic requests pass through the load balancer.' },
      { n: 4, title: 'App instances', text: 'Several app instances share the load.' },
      { n: 5, title: 'Cache', text: 'Hot reads are served from the cache.' },
      { n: 6, title: 'Read replica', text: 'A replica takes the misses and the long reads.' },
      { n: 7, title: 'Primary database', text: 'All writes land on the primary, which streams to the replica.' },
      { n: 8, title: 'Object storage', text: 'A nightly backup is stored in object storage.' },
    ],
  },
  {
    id: 'phase-4',
    label: 'Phase 4 — city platform',
    planned: true,
    svg: phase4,
    steps: [
      { n: 1, title: 'Feeds', text: 'Live feeds arrive from the city and the metro.' },
      { n: 2, title: 'Stream processing', text: 'Events are processed as a stream, not in batches.' },
      { n: 3, title: 'Forecasts', text: 'Forecasts are computed from the stream.' },
      { n: 4, title: 'Single sign-on', text: 'One sign-in opens every app and API.' },
      { n: 5, title: 'Open API', text: 'A public API lets developers build on the platform.' },
      { n: 6, title: 'Mobile app', text: 'A mobile app is built on the open API.' },
      { n: 7, title: 'Monitoring', text: 'Metrics and health are watched around the clock.' },
      { n: 8, title: 'Second site, recovery', text: 'A warm copy in a second site keeps the city running after a failure.' },
    ],
  },
  {
    id: 'overall',
    label: 'Overall',
    planned: true,
    svg: overall,
    steps: [
      { n: 1, title: 'Phase 1 — today', text: 'Browser, HTTPS entry, app, simulator, migrations, database and backup.' },
      { n: 2, title: 'Phase 2 — live data', text: 'Train, gate and sensor feeds through a queue and validation.' },
      { n: 3, title: 'Phase 3 — scale', text: 'CDN, load balancer, app instances, cache, replica and object storage.' },
      { n: 4, title: 'Phase 4 — city platform', text: 'Stream processing, forecasts, open API, mobile, sign-on, monitoring and a second site.' },
    ],
  },
]

/** How long each step of the tour stays in focus while playing. */
const STEP_MS = 4000

/** Public page: the five architecture diagrams with a step-by-step tour beside them. */
export function Architecture() {
  const [tabId, setTabId] = useState('phase-1')
  const [playing, setPlaying] = useState(true)
  const [focus, setFocus] = useState(1)
  const tab = TABS.find((t) => t.id === tabId) ?? TABS[0]

  // The tour advances while playing; re-arms on every focus change so a picked step
  // keeps its place before the tour moves on.
  useEffect(() => {
    if (!playing) return
    const id = window.setTimeout(() => setFocus((f) => (f % tab.steps.length) + 1), STEP_MS)
    return () => window.clearTimeout(id)
  }, [playing, focus, tabId, tab.steps.length])

  const pickTab = (id: string) => {
    setTabId(id)
    setFocus(1)
  }
  const pickStep = (n: number) => {
    setFocus(n)
    setPlaying(false)
  }

  return (
    <div className="flex min-h-screen flex-col bg-bg text-ink">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-4 py-3">
          <Link to="/" className="flex items-center gap-2 hover:opacity-80">
            <Logo size={28} />
            <span className="text-base font-semibold tracking-tight sm:text-lg">Orange DigiTwin</span>
          </Link>
          <div className="flex items-center gap-3">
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
        <section className="mx-auto max-w-7xl px-4 pt-10 md:pt-14">
          <h1 className="text-2xl font-bold tracking-tight md:text-3xl">Architecture</h1>
          <p className="mt-3 max-w-3xl text-base text-ink-soft">
            How the pieces fit together. Phase 1 is what the app runs today; phases 2 to 4 are planned, not built.
            Dots travel along the arrows in step order, and the list beside each diagram walks through the same
            steps and highlights the matching block.
          </p>
        </section>

        <section className="mx-auto max-w-7xl px-4 pb-12 pt-6">
          <div role="tablist" aria-label="Architecture phase" className="chip-scroll flex gap-2 overflow-x-auto pb-1">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={t.id === tabId}
                aria-controls={`panel-${t.id}`}
                onClick={() => pickTab(t.id)}
                className={`shrink-0 rounded-full border px-4 py-2 text-sm font-medium transition-colors ${
                  t.id === tabId
                    ? 'border-accent bg-accent text-on-accent'
                    : 'border-border bg-surface text-ink-soft hover:bg-surface-2'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
            <div
              id={`panel-${tabId}`}
              role="tabpanel"
              aria-label={tab.label}
              data-hi={focus}
              className={`arch-stage overflow-x-auto rounded-xl border border-border bg-surface p-3${playing ? '' : ' arch-paused'}`}
            >
              <div dangerouslySetInnerHTML={{ __html: tab.svg }} />
            </div>

            <div>
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-semibold">Step by step</h2>
                <button
                  type="button"
                  onClick={() => setPlaying((p) => !p)}
                  className="inline-flex items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-sm font-medium text-ink transition-colors hover:bg-surface-2"
                >
                  {playing ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
                  {playing ? 'Pause' : 'Play'}
                </button>
              </div>
              {tab.planned && (
                <span className="mt-2 inline-block rounded-full border border-accent px-3 py-1 text-xs font-semibold text-accent-text">
                  Planned, not built
                </span>
              )}
              <ol className="mt-3 space-y-2">
                {tab.steps.map((s) => (
                  <li key={s.n}>
                    <button
                      type="button"
                      onClick={() => pickStep(s.n)}
                      className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left transition-colors ${
                        s.n === focus ? 'border-accent bg-accent-soft' : 'border-border bg-surface hover:bg-surface-2'
                      }`}
                    >
                      <span
                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                          s.n === focus ? 'bg-accent text-on-accent' : 'bg-surface-2 text-ink-soft'
                        }`}
                      >
                        {s.n}
                      </span>
                      <span>
                        <span className="block text-sm font-semibold">{s.title}</span>
                        <span className="block text-sm text-ink-soft">{s.text}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-border px-4 py-4 text-center text-sm text-ink-faint">
        Simulation. Not an official service of Maha Metro or the city.
      </footer>
    </div>
  )
}