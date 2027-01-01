/**
 * Overlay panels for the 3D city: station details and train details.
 */
import { Link } from 'react-router'
import { ArrowRight, X } from 'lucide-react'
import { getLine, trainLoadFraction, type LineId, type Train } from '@twin/shared'
import { formatIndiaTime } from '../../lib/time'
import { fmtNumber } from '../../lib/format'
import { LineBadges } from '../ui/LineBadge'

export interface StationPanelData {
  id: string
  name: string
  nameMr: string
  lines: LineId[]
  interchange: boolean
  passengers: number | null
  powerKw: number | null
}

interface StationPanelProps {
  station: StationPanelData
  onClose: () => void
}

export function StationPanel({ station, onClose }: StationPanelProps) {
  return (
    <div data-testid="city-station-panel" className="absolute right-3 top-14 z-20 w-64 max-w-[calc(100%-24px)] rounded-xl border border-border bg-surface p-3 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-semibold text-ink">{station.name}</p>
          <p className="truncate text-sm text-ink-soft" lang="mr">{station.nameMr}</p>
        </div>
        <button
          type="button"
          aria-label="Close station details"
          onClick={onClose}
          className="cursor-pointer rounded p-1 text-ink-soft hover:text-ink"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <div className="mt-2">
        <LineBadges lines={station.lines} />
      </div>
      <dl className="mt-2 flex flex-col gap-1 text-sm">
        <div className="flex justify-between gap-2">
          <dt className="text-ink-soft">Passengers</dt>
          <dd className="tnum text-ink">{station.passengers === null ? '—' : fmtNumber(station.passengers)}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-ink-soft">Power</dt>
          <dd className="tnum text-ink">{station.powerKw === null ? '—' : `${fmtNumber(station.powerKw)} kW`}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-ink-soft">Interchange</dt>
          <dd className="text-ink">{station.interchange ? 'Yes' : 'No'}</dd>
        </div>
      </dl>
      <Link to={`/stations/${station.id}`} className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-accent-text hover:underline">
        Open station <ArrowRight size={14} aria-hidden="true" />
      </Link>
    </div>
  )
}

/** "up (towards Lakhadi)" — the raw direction plus the terminus it heads to. */
function directionLabel(train: Train): string {
  const line = getLine(train.line)
  if (line === undefined || line.stations.length === 0) return train.direction
  const terminus = train.direction === 'up' ? line.stations[line.stations.length - 1] : line.stations[0]
  return `${train.direction} (towards ${terminus.name})`
}

interface TrainPanelProps {
  train: Train
  /** Display name for a station id, or the id itself when unknown. */
  stationName: (id: string) => string
  /** The simulated moment the panel was opened at — the load estimate uses it. */
  at: Date
  /** Passengers per train from the settings API; falls back to 150 when absent. */
  ticketsPerTrain: number | null
  onClose: () => void
}

export function TrainPanel({ train, stationName, at, ticketsPerTrain, onClose }: TrainPanelProps) {
  const capacity = ticketsPerTrain ?? 150
  const load = Math.round(trainLoadFraction(train.id, at) * capacity)
  return (
    <div data-testid="city-train-panel" className="absolute right-3 top-14 z-20 w-64 max-w-[calc(100%-24px)] rounded-xl border border-border bg-surface p-3 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-semibold text-ink">{train.id}</p>
          <p className="truncate text-sm text-ink-soft">
            {train.status === 'stopped' ? 'At a station' : 'Moving'}
          </p>
        </div>
        <button
          type="button"
          aria-label="Close train details"
          onClick={onClose}
          className="cursor-pointer rounded p-1 text-ink-soft hover:text-ink"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <dl className="mt-2 flex flex-col gap-1 text-sm">
        <div className="flex justify-between gap-2">
          <dt className="text-ink-soft">Line</dt>
          <dd className="text-ink">{getLine(train.line)?.name ?? train.line}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-ink-soft">Direction</dt>
          <dd className="text-ink">{directionLabel(train)}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-ink-soft">Next station</dt>
          <dd className="text-ink">{train.nextStationId === null ? '—' : stationName(train.nextStationId)}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-ink-soft">Load</dt>
          <dd className="tnum text-ink">{`${fmtNumber(load)} / ${fmtNumber(capacity)}`}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-ink-soft">Arrival</dt>
          <dd className="tnum text-ink">{train.nextArrival === null ? '—' : formatIndiaTime(train.nextArrival)}</dd>
        </div>
      </dl>
      {train.nextStationId !== null && (
        <Link to={`/stations/${train.nextStationId}`} className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-accent-text hover:underline">
          Open station <ArrowRight size={14} aria-hidden="true" />
        </Link>
      )}
    </div>
  )
}