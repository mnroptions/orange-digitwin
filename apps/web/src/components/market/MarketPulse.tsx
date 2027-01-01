import { useQuery } from '@tanstack/react-query'
import { getStation } from '@twin/shared'
import { apiFetch, type ApiMarket, type ApiMarketHour, type ApiReadingPoint } from '../../lib/api'
import { TrendChart } from '../ui/TrendChart'
import { formatIndiaRelative, indiaMinuteOfDay, instantAtIndiaMinute } from '../../lib/time'
import { fmtNumber } from '../../lib/format'

function nameOf(id: string): string {
  return getStation(id)?.name ?? id
}

/**
 * Fills the hours with no trades by carrying the previous average forward, so the
 * chart shows one unbroken line of the day's average fare.
 */
function historyPoints(history: ApiMarketHour[]): ApiReadingPoint[] {
  if (history.length === 0) return []
  const byHour = new Map(history.map((h) => [h.hour, h]))
  const now = new Date()
  const first = history[0].hour
  const last = Math.max(Math.floor(indiaMinuteOfDay(now) / 60), history[history.length - 1].hour)
  const points: ApiReadingPoint[] = []
  let carry: number | null = null
  for (let h = first; h <= last; h++) {
    const row = byHour.get(h)
    if (row !== undefined) carry = row.avg
    if (carry !== null) points.push({ t: instantAtIndiaMinute(now, h * 60).toISOString(), v: carry })
  }
  return points
}

/**
 * The pulse of the city market: a live ticker of the latest ticket trades and the
 * average fare of the day so far.
 */
export function MarketPulse() {
  const q = useQuery({
    queryKey: ['market'],
    queryFn: () => apiFetch<ApiMarket>('/api/market'),
    refetchInterval: 15_000,
  })

  const data = q.data
  const trades = data?.trades ?? []
  const history = data?.history ?? []

  if (q.isPending) {
    return <p className="text-xs text-ink-faint">Watching the market…</p>
  }
  if (q.isError || trades.length === 0) {
    return null
  }

  const points = historyPoints(history)
  const tradeCount = history.reduce((sum, h) => sum + h.trades, 0)

  return (
    <div className="flex flex-col gap-3">
      <div
        className="ticker-wrap overflow-hidden rounded-lg border border-border bg-surface-2 py-2"
        aria-label="Latest trades in the city"
      >
        <div className="ticker-track flex w-max items-center gap-6">
          {/* The list is drawn twice so the loop never shows an empty seam. */}
          {[...trades, ...trades].map((trade, i) => (
            <span key={`${trade.at}-${i}`} className="flex items-center gap-1.5 whitespace-nowrap text-xs" aria-hidden={i >= trades.length}>
              <span className="font-medium text-ink">
                {nameOf(trade.from)} → {nameOf(trade.to)}
              </span>
              <span className="tnum font-semibold text-accent-text">₹{fmtNumber(trade.amount)}</span>
              <span className="text-ink-faint">{formatIndiaRelative(trade.at)}</span>
              <span aria-hidden="true" className="text-border-strong">•</span>
            </span>
          ))}
        </div>
      </div>

      {points.length > 1 && (
        <div>
          <p className="mb-1 text-xs text-ink-faint">
            Average fare today · {fmtNumber(tradeCount)} trades so far
          </p>
          <TrendChart points={points} color="var(--c-accent)" unit="₹" label="Average fare" rangeLabel="today" />
        </div>
      )}
    </div>
  )
}