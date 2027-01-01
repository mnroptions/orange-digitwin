import { useMemo, useState } from 'react'
import { clsx } from 'clsx'
import { getLines, getStation, getStations } from '@twin/shared'
import { LineDot } from '../ui/LineBadge'
import { Button } from '../ui/Button'
import { SelectField, TextField } from '../ui/Field'
import { metroViewBox } from '../../lib/metro-map'

/** Common journeys, offered as one tap each. */
const QUICK_JOURNEYS: Array<{ from: string; to: string }> = [
  { from: 'khapri', to: 'sitabuldi' },
  { from: 'sitabuldi', to: 'automotive-square' },
  { from: 'khapri', to: 'automotive-square' },
]

const SORTED_STATIONS = getStations()
  .filter((s) => s.lines.length > 0)
  .sort((a, b) => a.name.localeCompare(b.name))
const LINES = getLines()

function nameOf(id: string): string {
  return getStation(id)?.name ?? id
}

interface StationPickerProps {
  from: string
  to: string
  onChange: (from: string, to: string) => void
}

/**
 * Choosing a journey: From and To selects, a search box, a small tappable line
 * map and quick journey chips. Tapping a station fills the armed target and
 * then arms the other one.
 */
export function StationPicker({ from, to, onChange }: StationPickerProps) {
  const [armed, setArmed] = useState<'from' | 'to' | null>('from')
  const [search, setSearch] = useState('')

  const matches = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (q === '') return []
    return SORTED_STATIONS.filter(
      (s) => s.name.toLowerCase().includes(q) || s.nameMr.includes(search.trim()) || s.id.includes(q),
    ).slice(0, 8)
  }, [search])

  const pick = (id: string) => {
    // After both stations are chosen (armed === null) a tap starts a new
    // selection from From.
    if (armed === 'from' || armed === null) {
      onChange(id, to === id ? '' : to)
      setArmed('to')
    } else {
      onChange(from === id ? '' : from, id)
      setArmed(null)
    }
    setSearch('')
  }

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div className="flex flex-col gap-3">
        <div className="flex items-end gap-2">
          <SelectField
            label="From"
            id="pick-from"
            className="flex-1"
            value={from}
            onChange={(e) => {
              const value = e.target.value
              onChange(value, to === value ? '' : to)
              setArmed('to')
            }}
          >
            <option value="">Choose a station</option>
            {SORTED_STATIONS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </SelectField>
          <Button
            variant="secondary"
            className="mb-0 h-11 w-11 shrink-0 px-0"
            aria-label="Swap stations"
            title="Swap From and To"
            disabled={from === '' && to === ''}
            onClick={() => {
              onChange(to, from)
              setArmed('from')
            }}
          >
            ⇅
          </Button>
          <SelectField
            label="To"
            id="pick-to"
            className="flex-1"
            value={to}
            onChange={(e) => {
              const value = e.target.value
              onChange(from === value ? '' : from, value)
              setArmed(null)
            }}
          >
            <option value="">Choose a station</option>
            {SORTED_STATIONS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </SelectField>
        </div>

        <TextField
          id="pick-search"
          label="Search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Name, मराठी or id"
        />
        {search.trim() !== '' && (
          <div className="flex flex-col gap-1">
            {matches.length === 0 ? (
              <p className="text-sm text-ink-soft">No station matches “{search.trim()}”.</p>
            ) : (
              matches.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => pick(s.id)}
                  className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-left text-sm transition-colors hover:border-accent"
                >
                  <span>
                    <span className="font-medium text-ink">{s.name}</span>
                    <span className="ml-2 text-ink-soft" lang="mr">{s.nameMr}</span>
                  </span>
                  <span className="flex items-center gap-1">
                    {s.lines.map((line) => (
                      <LineDot key={line} line={line} />
                    ))}
                  </span>
                </button>
              ))
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-ink-soft">Quick journeys:</span>
          {QUICK_JOURNEYS.map(({ from: qf, to: qt }) => (
            <Button
              key={`${qf}-${qt}`}
              variant="secondary"
              size="sm"
              onClick={() => {
                onChange(qf, qt)
                setArmed(null)
                setSearch('')
              }}
            >
              {nameOf(qf)} → {nameOf(qt)}
            </Button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <p className="text-sm text-ink-soft">
          {armed === 'to' ? 'Tap a station on the map to set To.' : 'Tap a station on the map to set From.'}
        </p>
        <svg
          viewBox={metroViewBox(50)}
          preserveAspectRatio="xMidYMid meet"
          role="group"
          aria-label="Line map: tap a station to choose it"
          className={clsx('mx-auto block h-64 w-full max-w-full rounded-lg border border-border bg-bg p-2 md:h-72')}
        >
          {LINES.map((line) => (
            <polyline
              key={line.id}
              points={line.points.map(([px, py]) => `${px},${py}`).join(' ')}
              fill="none"
              stroke={line.color}
              strokeWidth={10}
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={0.85}
            />
          ))}
          {SORTED_STATIONS.map((s) => {
            const selected = s.id === from || s.id === to
            return (
              <g
                key={s.id}
                className="cursor-pointer"
                onClick={() => pick(s.id)}
                role="button"
                aria-label={`Choose ${s.name}`}
              >
                <title>{s.name}</title>
                <circle cx={s.x} cy={s.y} r={24} fill="transparent" />
                <circle
                  cx={s.x}
                  cy={s.y}
                  r={s.interchange ? 11 : 8}
                  fill={selected ? 'var(--c-accent)' : 'var(--c-surface)'}
                  stroke={selected ? 'var(--c-accent)' : 'var(--c-ink-faint)'}
                  strokeWidth={3}
                />
              </g>
            )
          })}
        </svg>
      </div>
    </div>
  )
}