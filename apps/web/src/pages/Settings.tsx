import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiFetch, type ApiSettings, type ApiSite, type ApiStation } from '../lib/api'
import { Card, PageHeader } from '../components/ui/Card'
import { AsyncSection } from '../components/ui/AsyncSection'
import { Button } from '../components/ui/Button'
import { TextField } from '../components/ui/Field'
import { Monitor, Moon, Sun, type LucideIcon } from 'lucide-react'
import { useAuth } from '../auth'
import { systemPrefersDark, useColorMode, type ColorMode } from '../colormode'
import { Meter } from '../components/ui/Meter'
import { fmtNumber, overLimit, type LimitItem } from '../lib/format'

const MODE_LABELS: Record<ColorMode, string> = { light: 'Light', dark: 'Dark', system: 'System' }
const MODE_ICONS: Record<ColorMode, LucideIcon> = { light: Sun, dark: Moon, system: Monitor }

/** The reading with the highest value among the items, or null when there is none. */
function peakOf(items: LimitItem[]): { name: string; value: number } | null {
  let best: { name: string; value: number } | null = null
  for (const item of items) {
    if (item.value !== null && (best === null || item.value > best.value)) best = { name: item.name, value: item.value }
  }
  return best
}

/** Each saved threshold next to the city right now: the highest current reading, a
 *  gauge against the limit, and every source that sits over it. */
function ThresholdHeadroom({ settings, stations, sites }: { settings: ApiSettings; stations: ApiStation[]; sites: ApiSite[] }) {
  const rows: { label: string; unit: string; threshold: number; items: LimitItem[] }[] = [
    { label: 'Passengers high', unit: 'per station', threshold: settings.passengersHigh, items: stations.map((s) => ({ name: s.name, value: s.passengers })) },
    { label: 'Power high', unit: 'kW', threshold: settings.powerHigh, items: stations.map((s) => ({ name: s.name, value: s.power_kw })) },
    { label: 'PM2.5 high', unit: 'µg/m³', threshold: settings.pm25High, items: sites.map((s) => ({ name: s.name, value: s.pm25 })) },
    { label: 'Traffic high', unit: 'vehicles', threshold: settings.trafficHigh, items: sites.map((s) => ({ name: s.name, value: s.traffic })) },
  ]
  return (
    <ul className="mt-2 flex flex-col gap-3">
      {rows.map((row) => {
        const peak = peakOf(row.items)
        const over = overLimit(row.items, row.threshold)
        return (
          <li key={row.label} className="flex flex-col gap-1.5 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-x-2">
              <span className="font-medium text-ink">
                {row.label} · <span className="tnum">{fmtNumber(row.threshold)}</span>{' '}
                <span className="font-normal text-ink-soft">{row.unit}</span>
              </span>
              {peak !== null && (
                <span className="tnum text-ink-soft">
                  now {fmtNumber(peak.value)} at {peak.name}
                </span>
              )}
            </div>
            {peak !== null ? (
              <Meter value={peak.value} limit={row.threshold} />
            ) : (
              <p className="text-xs text-ink-soft">Waiting for the live readings…</p>
            )}
            {over.length > 0 && (
              <p className="text-xs text-danger">
                Over the limit:{' '}
                {over.slice(0, 3).map((i) => `${i.name} ${fmtNumber(i.value)}`).join(' · ')}
                {over.length > 3 ? ` · +${over.length - 3} more` : ''}
              </p>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/** Live draft preview: how the city right now would react to the limits typed into
 *  the form, next to the saved limits, so the operator sees the effect before saving. */
function DraftImpact({ draft, saved, stations, sites }: {
  draft: Record<string, string>
  saved: ApiSettings
  stations: ApiStation[]
  sites: ApiSite[]
}) {
  const rows: { label: string; unit: string; key: 'passengersHigh' | 'powerHigh' | 'pm25High' | 'trafficHigh'; items: LimitItem[] }[] = [
    { label: 'Passengers high', unit: 'per station', key: 'passengersHigh', items: stations.map((s) => ({ name: s.name, value: s.passengers })) },
    { label: 'Power high', unit: 'kW', key: 'powerHigh', items: stations.map((s) => ({ name: s.name, value: s.power_kw })) },
    { label: 'PM2.5 high', unit: 'µg/m³', key: 'pm25High', items: sites.map((s) => ({ name: s.name, value: s.pm25 })) },
    { label: 'Traffic high', unit: 'vehicles', key: 'trafficHigh', items: sites.map((s) => ({ name: s.name, value: s.traffic })) },
  ]
  return (
    <div className="mt-3 rounded-lg border border-border bg-surface-2 p-3">
      <p className="text-xs font-medium uppercase tracking-wide text-ink-faint">If you save these limits</p>
      <ul className="mt-1.5 flex flex-col gap-1.5 text-sm">
        {rows.map((row) => {
          const next = Number(draft[row.key])
          const valid = Number.isFinite(next) && next > 0
          const draftOver = overLimit(row.items, next).length
          const savedOver = overLimit(row.items, saved[row.key]).length
          return (
            <li key={row.key} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="font-medium text-ink">{row.label}</span>
              {valid ? (
                <span className="tnum text-ink-soft">
                  {fmtNumber(next)} {row.unit} · {draftOver} of {row.items.length} over now
                  {next === saved[row.key]
                    ? ' · same as the saved limit'
                    : ` · ${savedOver} at the saved ${fmtNumber(saved[row.key])}`}
                </span>
              ) : (
                <span className="text-danger">enter a positive number</span>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

export function Settings() {
  const settingsQ = useQuery({
    queryKey: ['settings'],
    queryFn: () => apiFetch<{ settings: ApiSettings }>('/api/settings'),
  })
  const stationsQ = useQuery({
    queryKey: ['stations'],
    queryFn: () => apiFetch<{ stations: ApiStation[] }>('/api/stations'),
    refetchInterval: 15_000,
  })
  const sitesQ = useQuery({
    queryKey: ['sites'],
    queryFn: () => apiFetch<{ sites: ApiSite[] }>('/api/sites'),
    refetchInterval: 15_000,
  })
  const { user } = useAuth()
  const canEdit = user !== null && (user.role === 'operator' || user.role === 'superadmin')
  const { mode, setMode } = useColorMode()
  // The colour-mode card reports what this device prefers, so the System choice
  // is not an abstraction: the page can say which theme it will follow.
  const [prefersDark, setPrefersDark] = useState(systemPrefersDark())
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (): void => setPrefersDark(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  const queryClient = useQueryClient()

  const [form, setForm] = useState<Record<string, string> | null>(null)
  const [saveState, setSaveState] = useState<'idle' | 'saved' | 'error'>('idle')
  const [saveError, setSaveError] = useState<string | null>(null)

  useEffect(() => {
    const data = settingsQ.data
    if (data !== undefined && form === null) {
      setForm({
        passengersHigh: String(data.settings.passengersHigh),
        powerHigh: String(data.settings.powerHigh),
        pm25High: String(data.settings.pm25High),
        trafficHigh: String(data.settings.trafficHigh),
        ticketsPerTrain: String(data.settings.ticketsPerTrain),
      })
    }
  }, [settingsQ.data, form])

  const saveMutation = useMutation({
    mutationFn: (values: ApiSettings) =>
      apiFetch<{ settings: ApiSettings }>('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      }),
    onSuccess: () => {
      setSaveState('saved')
      void queryClient.invalidateQueries({ queryKey: ['settings'] })
    },
    onError: (err: Error) => {
      setSaveState('error')
      setSaveError(err.message)
    },
  })

  const handleSave = () => {
    if (form === null) return
    const keys = ['passengersHigh', 'powerHigh', 'pm25High', 'trafficHigh', 'ticketsPerTrain'] as const
    for (const key of keys) {
      const num = Number(form[key] ?? '')
      if (!Number.isFinite(num) || num <= 0 || (key === 'ticketsPerTrain' && (!Number.isInteger(num) || num < 1 || num > 1000))) {
        setSaveState('error')
        setSaveError('Enter a positive number in every limit; tickets per train must be a whole number from 1 to 1000.')
        return
      }
    }
    const values: ApiSettings = {
      passengersHigh: Number(form.passengersHigh),
      powerHigh: Number(form.powerHigh),
      pm25High: Number(form.pm25High),
      trafficHigh: Number(form.trafficHigh),
      ticketsPerTrain: Number(form.ticketsPerTrain),
    }
    setSaveState('idle')
    setSaveError(null)
    saveMutation.mutate(values)
  }

  return (
    <div>
      <PageHeader title="Settings" subtitle="Alert thresholds and display preferences." />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Alert thresholds" className="lg:col-span-2">
          <AsyncSection query={settingsQ}>
            {(data) => (
              <>
                {canEdit ? (
                form !== null ? (
                  <div className="flex flex-col gap-3">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <TextField id="limit-passengers" type="number" min={0} step={1} label="Passengers high (per station)" value={form.passengersHigh ?? ''} onChange={(e) => setForm({ ...form, passengersHigh: e.target.value })} />
                      <TextField id="limit-power" type="number" min={0} step={1} label="Power high (kW)" value={form.powerHigh ?? ''} onChange={(e) => setForm({ ...form, powerHigh: e.target.value })} />
                      <TextField id="limit-pm25" type="number" min={0} step={1} label="PM2.5 high (µg/m³)" value={form.pm25High ?? ''} onChange={(e) => setForm({ ...form, pm25High: e.target.value })} />
                      <TextField id="limit-traffic" type="number" min={0} step={1} label="Traffic high (vehicles)" value={form.trafficHigh ?? ''} onChange={(e) => setForm({ ...form, trafficHigh: e.target.value })} />
                      <TextField id="limit-tickets" type="number" min={1} max={1000} step={1} label="Tickets per train" value={form.ticketsPerTrain ?? ''} onChange={(e) => setForm({ ...form, ticketsPerTrain: e.target.value })} />
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button onClick={handleSave} disabled={saveMutation.isPending}>
                        {saveMutation.isPending ? 'Saving…' : 'Save settings'}
                      </Button>
                      {saveState === 'saved' && <p role="status" className="text-sm text-success">Settings saved.</p>}
                    </div>
                    {saveState === 'error' && saveError !== null && (
                      <p role="alert" className="text-sm text-danger">
                        {saveError}
                      </p>
                    )}
                    {stationsQ.data !== undefined && sitesQ.data !== undefined && (
                      <DraftImpact draft={form} saved={data.settings} stations={stationsQ.data.stations} sites={sitesQ.data.sites} />
                    )}
                  </div>
                ) : null
              ) : (
                <div>
                  <dl className="flex flex-col gap-2 text-sm">
                    <div className="flex justify-between gap-2">
                      <dt className="text-ink-soft">Passengers high</dt>
                      <dd className="tnum font-medium text-ink">{fmtNumber(data.settings.passengersHigh)}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-ink-soft">Power high</dt>
                      <dd className="tnum font-medium text-ink">{fmtNumber(data.settings.powerHigh)} kW</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-ink-soft">PM2.5 high</dt>
                      <dd className="tnum font-medium text-ink">{fmtNumber(data.settings.pm25High)} µg/m³</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-ink-soft">Traffic high</dt>
                      <dd className="tnum font-medium text-ink">{fmtNumber(data.settings.trafficHigh)}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-ink-soft">Tickets per train</dt>
                      <dd className="tnum font-medium text-ink">{fmtNumber(data.settings.ticketsPerTrain)}</dd>
                    </div>
                  </dl>
                  <p className="mt-3 text-sm text-ink-soft">Only operators and super admins can change these thresholds.</p>
                </div>
                )}
                <div className="mt-4 border-t border-border pt-3">
                  <p className="text-xs font-medium uppercase tracking-wide text-ink-faint">Limits right now</p>
                  {stationsQ.data !== undefined && sitesQ.data !== undefined ? (
                    <ThresholdHeadroom settings={data.settings} stations={stationsQ.data.stations} sites={sitesQ.data.sites} />
                  ) : (
                    <p className="mt-2 text-sm text-ink-soft">Waiting for the live readings…</p>
                  )}
                </div>
              </>
            )}
          </AsyncSection>
        </Card>

        <div className="flex flex-col gap-4">
        <Card title="Colour mode">
          <div role="radiogroup" aria-label="Colour mode" className="flex flex-wrap gap-2">
            {(Object.keys(MODE_LABELS) as ColorMode[]).map((m) => {
              const Icon = MODE_ICONS[m]
              return (
                <label
                  key={m}
                  className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-full border border-border-strong bg-surface px-3 text-sm text-ink-soft transition-colors hover:text-ink has-[:checked]:border-accent has-[:checked]:bg-accent-soft has-[:checked]:text-accent-text"
                >
                  <input
                    type="radio"
                    name="colormode"
                    value={m}
                    checked={mode === m}
                    onChange={() => setMode(m)}
                    className="h-4 w-4 cursor-pointer accent-accent"
                  />
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  {MODE_LABELS[m]}
                </label>
              )
            })}
          </div>
          {/* A small live preview: the swatches read the theme tokens, so switching the
              mode above repaints them right here. */}
          <div className="mt-3 flex items-center gap-3 rounded-lg border border-border bg-bg p-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-accent text-sm font-semibold text-on-accent">A</div>
            <div className="text-sm text-ink">
              Preview <span className="text-ink-soft">· secondary · muted</span>
            </div>
          </div>
          <p className="mt-3 text-xs text-ink-soft">
            This device prefers a <span className="font-medium text-ink">{prefersDark ? 'dark' : 'light'}</span> theme;
            the System choice follows it and repaints the page as it changes.
          </p>
          <p className="mt-1 text-xs text-ink-soft">Applies to this device and is remembered for next time.</p>
        </Card>

        {/* The thresholds answer "what are the limits"; this card answers what the
            limits watch over, so the column reads as a finished panel. */}
        <Card title="Service and time">
          <dl className="flex flex-col gap-2 text-sm">
            <div className="flex justify-between gap-2">
              <dt className="text-ink-soft">Service hours</dt>
              <dd className="text-right font-medium text-ink">06:00 – 22:00, both lines</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-ink-soft">Times shown</dt>
              <dd className="text-right font-medium text-ink">India time (Asia/Kolkata)</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-ink-soft">Live values</dt>
              <dd className="text-right font-medium text-ink">
                {stationsQ.data !== undefined && sitesQ.data !== undefined
                  ? `${fmtNumber(stationsQ.data.stations.length)} stations · ${fmtNumber(sitesQ.data.sites.length)} sensor sites`
                  : 'counting…'}
              </dd>
            </div>
          </dl>
          <p className="mt-3 text-xs text-ink-soft">
            When a live reading goes over one of the limits above, an alert opens on
            the Alerts page; an operator acknowledges it with a note from a fixed list.
          </p>
        </Card>
        </div>
      </div>
    </div>
  )
}