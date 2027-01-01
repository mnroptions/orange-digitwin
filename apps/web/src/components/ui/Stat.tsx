import { clsx } from 'clsx'
import type { ReactNode } from 'react'

interface StatProps {
  label: string
  value: ReactNode
  unit?: string
  note?: string
  icon?: ReactNode
  className?: string
}

/** One key figure: label, big tabular number, optional unit, icon and footnote. */
export function Stat({ label, value, unit, note, icon, className }: StatProps) {
  return (
    <div className={clsx('rounded-xl border border-border bg-surface p-4', className)}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium uppercase tracking-wide text-ink-faint">{label}</p>
        {icon !== undefined && <span className="shrink-0 text-accent-text" aria-hidden="true">{icon}</span>}
      </div>
      <p className="mt-1 flex items-baseline gap-1.5">
        <span className="tnum text-2xl font-semibold text-ink">{value}</span>
        {unit !== undefined && <span className="text-sm text-ink-soft">{unit}</span>}
      </p>
      {note !== undefined && <p className="mt-1 text-xs text-ink-soft">{note}</p>}
    </div>
  )
}