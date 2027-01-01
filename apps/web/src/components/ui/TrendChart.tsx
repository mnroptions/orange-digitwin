import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { ApiReadingPoint } from '../../lib/api'
import { chartSummaryText } from '../../lib/chart'
import { formatDateTimeLabel } from '../../lib/time'
import { fmtNumber } from '../../lib/format'

interface TrendChartProps {
  points: ApiReadingPoint[]
  /** Any CSS color: a token like `var(--c-accent)` or a literal hex. */
  color: string
  /** Unit shown on the vertical axis and after every value, e.g. "passengers". */
  unit?: string
  /** Series name for the screen-reader summary, e.g. "Passengers at Sitabuldi". */
  label?: string
  /** Window description for the summary, e.g. "last 24 hours". */
  rangeLabel?: string
  /** 'time' (default) labels points by time of day, 'date' by day, 'datetime' by day and time. */
  timeFormat?: 'time' | 'date' | 'datetime'
}

/**
 * A 24-hour / 7-day area chart of one metric, themed by tokens. The vertical axis
 * carries the unit, the horizontal axis the time of day or day, and the whole chart
 * gets a text summary for screen readers.
 */
export function TrendChart({ points, color, unit, label = 'Readings', rangeLabel = 'the selected range', timeFormat = 'time' }: TrendChartProps) {
  const at = formatDateTimeLabel(timeFormat)
  const data = points.map((p) => ({ label: at(p.t), value: Math.round(p.v * 10) / 10 }))
  const summary = chartSummaryText(points, { label, rangeLabel, unit, timeFormat })
  return (
    <div>
      <div role="img" aria-label={summary} className="h-44 w-full" style={{ color }}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 4, left: 0 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--c-border)" />
            <XAxis
              dataKey="label"
              tick={{ fill: 'var(--c-ink-faint)' }}
              tickLine={false}
              axisLine={{ stroke: 'var(--c-border)' }}
              minTickGap={28}
            />
            {/* The unit is a caption under the chart, not a rotated axis label:
                a rotated label clipped against the tick column read as a stray
                sliver next to the numbers. */}
            <YAxis tick={{ fill: 'var(--c-ink-faint)' }} tickLine={false} axisLine={false} width={52} domain={['auto', 'auto']} />
            <Tooltip
              formatter={(value) => {
                const n = typeof value === 'number' ? value : Number(value)
                return `${fmtNumber(n)}${unit !== undefined ? ` ${unit}` : ''}`
              }}
              labelFormatter={(label) => `${String(label)} IST`}
            />
            <Area type="monotone" dataKey="value" stroke="currentColor" strokeWidth={2} fill="currentColor" fillOpacity={0.12} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-1 text-center text-[11px] text-ink-faint">
        {unit !== undefined && <>{unit} · </>}
        {timeFormat === 'date' ? 'Day (IST)' : timeFormat === 'datetime' ? 'Day and time (IST)' : 'Time of day (IST)'}
      </p>
    </div>
  )
}