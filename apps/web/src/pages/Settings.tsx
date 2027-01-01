import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiFetch, type ApiSettings, type ApiSite, type ApiStation } from '../lib/api'
import { Card, PageHeader } from '../components/ui/Card'
import { SimBadge } from '../components/ui/Badge'
import { AsyncSection } from '../components/ui/AsyncSection'
import { Button } from '../components/ui/Button'
import { TextField } from '../components/ui/Field'
import { useAuth } from '../auth'
import { useColorMode, type ColorMode } from '../colormode'
import { fmtNumber, overLimit } from '../lib/format'

const MODE_LABELS: Record<ColorMode, string> = { light: 'Light', dark: 'Dark', system: 'System' }

/** Which stations and sites currently sit above each saved threshold. */
function BreachList({ settings, stations, sites }: { settings: ApiSettings; stations: ApiStation[]; sites: ApiSite[] }) {
  const rows = [
    { label: 'Passengers high', threshold: settings.passengersHigh, items: overLimit(stations.map((s) => ({ name: s.name, value: s.passengers })), settings.passengersHigh) },
    { label: 'Power high', threshold: settings.powerHigh, items: overLimit(stations.map((s) => ({ name: s.name, value: s.power_kw })), settings.powerHigh) },
    { label: 'PM2.5 high', threshold: settings.pm25High, items: overLimit(sites.map((s) => ({ name: s.name, value: s.pm25 })), settings.pm25High) },
    { label: 'Traffic high', threshold: settings.trafficHigh, items: overLimit(sites.map((s) => ({ name: s.name, value: s.traffic })), settings.trafficHigh) },
  ].filter((row) => row.items.length > 0)
  if (rows.length === 0) {
    return <p className="mt-2 text-sm text-ink-soft">Nothing is over its limit right now.</p>
  }
  return (
    <ul className="mt-2 flex flex-col gap-1.5 text-sm">
      {rows.map((row) => (
        <li key={row.label} className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-medium text-ink">
            {row.label} {fmtNumber(row.threshold)}
          </span>
          <span className="text-ink-soft">
            {row.items.slice(0, 3).map((i) => `${i.name} ${fmtNumber(i.value)}`).join(' · ')}
            {row.items.length > 3 ? ` · +${row.items.length - 3} more` : ''}
          </span>
        </li>
      ))}
    </ul>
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
      <PageHeader title="Settings" subtitle="Alert thresholds and display preferences." actions={<SimBadge />} />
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
                  <p className="text-xs font-medium uppercase tracking-wide text-ink-faint">Currently over the limit</p>
                  {stationsQ.data !== undefined && sitesQ.data !== undefined ? (
                    <BreachList settings={data.settings} stations={stationsQ.data.stations} sites={sitesQ.data.sites} />
                  ) : (
                    <p className="mt-2 text-sm text-ink-soft">Waiting for the live readings…</p>
                  )}
                </div>
              </>
            )}
          </AsyncSection>
        </Card>

        <Card title="Colour mode">
          <div role="radiogroup" aria-label="Colour mode" className="flex flex-wrap gap-2">
            {(Object.keys(MODE_LABELS) as ColorMode[]).map((m) => (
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
                {MODE_LABELS[m]}
              </label>
            ))}
          </div>
          <p className="mt-2 text-xs text-ink-soft">Applies to this device and is remembered for next time.</p>
        </Card>
      </div>
    </div>
  )
}