import { clsx } from 'clsx'
import type { ReactNode } from 'react'
import { Sparkline } from './Sparkline'

interface StatProps {
  label: string
  value: ReactNode
  unit?: string
  note?: string
  icon?: ReactNode
  /** Hourly values for the little trend line under the footnote, if any. */
  spark?: number[]
  className?: string
}

/** One key figure: label, big tabular number, optional unit, icon, footnote and sparkline. */
export function Stat({ label, value, unit, note, icon, spark, className }: StatProps) {
  return (
    <div className={clsx('flex h-full flex-col rounded-xl border border-border bg-surface p-4', className)}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium uppercase tracking-wide text-ink-faint">{label}</p>
        {icon !== undefined && <span className="shrink-0 text-accent-text" aria-hidden="true">{icon}</span>}
      </div>
      <p className="mt-1 flex items-baseline gap-1.5">
        <span className="tnum text-2xl font-semibold text-ink md:text-3xl">{value}</span>
        {unit !== undefined && <span className="text-sm text-ink-soft">{unit}</span>}
      </p>
      {note !== undefined && <p className="mt-1 text-xs text-ink-soft">{note}</p>}
      {/* Pinned to the tile bottom so the trend line of every tile sits on one
          baseline even when a label or footnote wraps to two lines. */}
      {spark !== undefined && (
        <div className="mt-auto pt-2">
          <Sparkline values={spark} className="h-6 w-full" />
        </div>
      )}
    </div>
  )
}