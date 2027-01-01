import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { Zap } from 'lucide-react'
import { getLine, type LineId } from '@twin/shared'
import { apiFetch, type ApiStation } from '../lib/api'
import { PageHeader } from '../components/ui/Card'
import { LineDot } from '../components/ui/LineBadge'
import { AsyncSection } from '../components/ui/AsyncSection'
import { EmptyState } from '../components/ui/States'
import { Button } from '../components/ui/Button'
import { TextField } from '../components/ui/Field'
import { fmtNumber } from '../lib/format'

type LineFilter = 'all' | LineId

export type StationSort = 'busiest' | 'quietest' | 'name'

/** Orders a station list by the chosen key; busiest and quietest rank by live passenger counts. */
export function sortStations(stations: ApiStation[], sort: StationSort): ApiStation[] {
  const list = [...stations]
  switch (sort) {
    case 'busiest':
      return list.sort((a, b) => (b.passengers ?? 0) - (a.passengers ?? 0))
    case 'quietest':
      return list.sort((a, b) => (a.passengers ?? 0) - (b.passengers ?? 0))
    case 'name':
      return list.sort((a, b) => a.name.localeCompare(b.name))
  }
}

/** One row of the station list: name, line dots and a passenger bar sized to the busiest station. */
function StationRow({ station, max }: { station: ApiStation; max: number }) {
  const passengers = station.passengers ?? 0
  const line = station.lines[0]
  const color = getLine(line)?.color ?? 'currentColor'
  return (
    <Link
      to={`/stations/${station.id}`}
      className="flex items-center gap-3 rounded-xl border border-border bg-surface p-3 transition-colors hover:border-accent"
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          {/* flex-1 keeps the passenger count on the same line; the name side wraps
              at word boundaries instead of truncating mid-word on phones. */}
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
            {/* Interchange stations show a dot per line they serve. */}
            <span className="flex shrink-0 items-center gap-1">
              {station.lines.map((l) => (
                <LineDot key={l} line={l} />
              ))}
            </span>
            <p className="min-w-0 break-words font-medium text-ink">{station.name}</p>
            <p className="min-w-0 break-words text-sm text-ink-soft" lang="mr">{station.nameMr}</p>
            {station.interchange && (
              <span className="shrink-0 rounded-full border border-border-strong px-1.5 text-[10px] font-medium text-ink-faint">
                interchange
              </span>
            )}
          </div>
          <span className="tnum shrink-0 text-sm text-ink-soft">
            <span className="font-medium text-ink">{fmtNumber(passengers)}</span> passengers
          </span>
        </div>
        <div className="mt-2 flex items-center gap-3">
          <div className="h-1 flex-1 overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
            <div
              className="h-full rounded-full"
              style={{ width: `${Math.max(4, (passengers / max) * 100)}%`, backgroundColor: color }}
            />
          </div>
          {/* Bolt icon: the bar above is passengers, this figure is power. */}
          <span className="flex shrink-0 items-center gap-1 text-xs text-ink-faint">
            <Zap size={11} aria-hidden="true" />
            <span className="tnum">{fmtNumber(station.power_kw ?? 0)} kW</span>
          </span>
        </div>
      </div>
    </Link>
  )
}

export function Stations() {
  const [search, setSearch] = useState('')
  const [lineFilter, setLineFilter] = useState<LineFilter>('all')
  const [sort, setSort] = useState<StationSort>('busiest')
  const stationsQ = useQuery({
    queryKey: ['stations'],
    queryFn: () => apiFetch<{ stations: ApiStation[] }>('/api/stations'),
    refetchInterval: 15_000,
  })

  const query = search.trim().toLowerCase()
  const all = stationsQ.data?.stations ?? []
  const filtered = sortStations(
    all.filter((s) => {
      if (lineFilter !== 'all' && !s.lines.includes(lineFilter)) return false
      if (query.length === 0) return true
      return s.name.toLowerCase().includes(query) || s.nameMr.includes(search.trim()) || s.id.includes(query)
    }),
    sort,
  )
  const maxPassengers = Math.max(1, ...filtered.map((s) => s.passengers ?? 0))

  const filters: { value: LineFilter; label: string }[] = [
    { value: 'all', label: 'All lines' },
    { value: 'orange', label: 'Orange Line' },
    { value: 'aqua', label: 'Aqua Line' },
  ]

  return (
    <div>
      <PageHeader title="Stations" subtitle="Every station on the Orange and Aqua lines." />
      <div className="flex flex-wrap items-end gap-3">
        <TextField
          id="station-search"
          label="Search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Name, मराठी or id"
          className="min-w-56 flex-1"
        />
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Line filter">
          {filters.map((f) => {
            const active = lineFilter === f.value
            return (
              <button
                key={f.value}
                type="button"
                aria-pressed={active}
                onClick={() => setLineFilter(f.value)}
                className={
                  'flex h-9 items-center gap-2 rounded-full border px-3 text-sm font-medium transition-colors ' +
                  (active
                    ? 'border-accent bg-accent-soft text-accent-text'
                    : 'border-border-strong bg-surface text-ink-soft hover:bg-surface-2 hover:text-ink')
                }
              >
                {f.value !== 'all' && <LineDot line={f.value} />}
                {f.label}
              </button>
            )
          })}
        </div>
        <label className="flex items-center gap-2 text-sm font-medium text-ink">
          Sort
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as StationSort)}
            className="h-9 cursor-pointer rounded-lg border border-border-strong bg-surface px-2 text-sm text-ink"
          >
            <option value="busiest">Busiest first</option>
            <option value="quietest">Quietest first</option>
            <option value="name">Name A–Z</option>
          </select>
        </label>
      </div>
      {stationsQ.data !== undefined && (
        <p className="mt-3 text-xs text-ink-faint">
          {filtered.length} of {all.length} stations
        </p>
      )}
      <div className="mt-4">
        <AsyncSection query={stationsQ}>
          {() => {
            if (filtered.length === 0) {
              return (
                <EmptyState
                  title="No stations match"
                  text="Try a different search or line filter."
                  action={
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setSearch('')
                        setLineFilter('all')
                      }}
                    >
                      Clear filters
                    </Button>
                  }
                />
              )
            }
            return (
              <ul className="grid gap-2 md:grid-cols-2">
                {filtered.map((s) => (
                  <li key={s.id}>
                    <StationRow station={s} max={maxPassengers} />
                  </li>
                ))}
              </ul>
            )
          }}
        </AsyncSection>
      </div>
    </div>
  )
}