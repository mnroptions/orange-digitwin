import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { getLine, getStation } from '@twin/shared'
import { apiFetch, type ApiRevenue } from '../lib/api'
import { useAuth } from '../auth'
import { NoAccess } from '../components/ui/NoAccess'
import { Card, PageHeader } from '../components/ui/Card'
import { SimBadge } from '../components/ui/Badge'
import { SelectField } from '../components/ui/Field'
import { AsyncSection } from '../components/ui/AsyncSection'
import { Button } from '../components/ui/Button'
import { EmptyState } from '../components/ui/States'
import { TrendChart } from '../components/ui/TrendChart'
import { LineDot } from '../components/ui/LineBadge'
import { Stat } from '../components/ui/Stat'
import { formatIndiaTime } from '../lib/time'
import { fmtNumber, formatTrainLabel } from '../lib/format'

const HOURS_OPTIONS = [
  { value: '24', label: 'Last 24 hours' },
  { value: '48', label: 'Last 48 hours' },
  { value: '168', label: 'Last 7 days' },
]

function stationName(id: string): string {
  return getStation(id)?.name ?? id
}

/** The fraction of a train's places that is sold, 0 to 1. */
function fillFraction(sold: number, places: number): number {
  return sold / Math.max(1, places)
}

/** How many trains the load list shows before the operator asks for everything. */
const TRAIN_LIMIT = 12

export function Revenue() {
  const { user, status } = useAuth()
  const [hours, setHours] = useState('24')
  const [showAllTrains, setShowAllTrains] = useState(false)

  const canSee = user !== null && (user.role === 'operator' || user.role === 'superadmin')

  const revenueQ = useQuery({
    queryKey: ['revenue', hours],
    queryFn: () => apiFetch<ApiRevenue>(`/api/revenue?hours=${hours}`),
    enabled: canSee,
    refetchInterval: 30_000,
  })

  if (status === 'loading') return null
  if (!canSee) return <NoAccess />

  const windowLabel = hours === '168' ? 'the last 7 days' : `the last ${hours} hours`

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Revenue"
        subtitle="What the simulated tickets earned, per hour, station and train."
        actions={
          <>
            <SelectField id="revenue-hours" label="Time window" className="w-40" value={hours} onChange={(e) => setHours(e.target.value)}>
              {HOURS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </SelectField>
            <SimBadge />
          </>
        }
      />

      <AsyncSection query={revenueQ}>
        {(data) => (
          <div className="flex flex-col gap-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Total revenue" value={`₹${fmtNumber(data.total)}`} note={`Net of refunds · ${windowLabel}`} />
              <Stat label="Tickets sold" value={fmtNumber(data.sold)} note="Number of tickets, not rupees" />
              <Stat label="Refunded" value={`₹${fmtNumber(data.refunded)}`} note={`Paid back to wallets · ${windowLabel}`} />
              <Stat
                label="Average fare"
                value={data.sold > 0 ? `₹${fmtNumber(Math.round(data.total / data.sold))}` : '—'}
                note="Net of refunds, per ticket"
              />
            </div>

            <Card title={`Revenue per hour — ${windowLabel}`}>
              {data.byHour.length === 0 ? (
                <EmptyState title="No revenue yet" text="Buy a ticket and the first hour appears here." />
              ) : (
                <TrendChart
                  points={data.byHour.map((p) => ({ t: p.t, v: p.amount }))}
                  color="var(--c-accent)"
                  unit="₹"
                  label="Revenue"
                  rangeLabel={windowLabel}
                  timeFormat={hours === '168' ? 'date' : 'time'}
                />
              )}
            </Card>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <Card title="Revenue per station">
                {data.byStation.length === 0 ? (
                  <EmptyState title="No sales yet" text="Stations appear here once tickets are sold." />
                ) : (
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-ink-faint">
                        <th scope="col" className="py-1.5 pr-4 font-medium">Station</th>
                        <th scope="col" className="py-1.5 pr-4 text-right font-medium">Revenue</th>
                        <th scope="col" className="py-1.5 text-right font-medium">Tickets</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...data.byStation]
                        .sort((a, b) => b.amount - a.amount)
                        .map((station) => (
                          <tr key={station.id} className="border-b border-border last:border-b-0">
                            <td className="py-1.5 pr-4 font-medium text-ink">{stationName(station.id)}</td>
                            <td className="tnum py-1.5 pr-4 text-right text-ink">₹{fmtNumber(station.amount)}</td>
                            <td className="tnum py-1.5 text-right text-ink-soft">{fmtNumber(station.sold)}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                )}
              </Card>

              <Card title="Load per train">
                {data.byTrain.length === 0 ? (
                  <EmptyState title="No trains yet" text="Train load appears once tickets are sold." />
                ) : (
                  <div>
                    {/* The fullest trains come first — that is the question the list answers. */}
                    <ul className="flex flex-col gap-3">
                      {[...data.byTrain]
                        .sort((a, b) => fillFraction(b.sold, b.places) - fillFraction(a.sold, a.places))
                        .slice(0, showAllTrains ? data.byTrain.length : TRAIN_LIMIT)
                        .map((train) => (
                          <li key={`${train.trainId}-${train.departs}`} className="flex items-center gap-3">
                            <LineDot line={train.line} />
                            <div className="min-w-0 flex-1">
                              <p className="tnum truncate text-sm font-medium text-ink">
                                <span>{train.trainId}</span>
                                <span className="font-normal text-ink-soft"> · {formatTrainLabel(train.line, train.trainId, train.departs)}</span>
                              </p>
                              <div className="mt-1 h-1.5 w-full rounded-full bg-surface-2">
                                <div
                                  className="h-1.5 rounded-full transition-all"
                                  style={{
                                    width: `${Math.min(100, fillFraction(train.sold, train.places) * 100)}%`,
                                    backgroundColor: getLine(train.line)?.color,
                                  }}
                                />
                              </div>
                            </div>
                            <span className="tnum flex shrink-0 items-center gap-2 text-xs text-ink-soft">
                              <span>{fmtNumber(train.sold)} / {fmtNumber(train.places)}</span>
                              <span className="font-medium text-ink">
                                {Math.round(fillFraction(train.sold, train.places) * 100)}%
                              </span>
                            </span>
                          </li>
                        ))}
                    </ul>
                    {data.byTrain.length > TRAIN_LIMIT && (
                      <Button size="sm" variant="secondary" className="mt-3" onClick={() => setShowAllTrains((v) => !v)}>
                        {showAllTrains
                          ? `Show the ${TRAIN_LIMIT} fullest`
                          : `Show all ${fmtNumber(data.byTrain.length)} trains`}
                      </Button>
                    )}
                  </div>
                )}
              </Card>
            </div>
          </div>
        )}
      </AsyncSection>
    </div>
  )
}