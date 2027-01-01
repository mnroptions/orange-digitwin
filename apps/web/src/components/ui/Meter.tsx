import { clsx } from 'clsx'

interface MeterProps {
  value: number
  limit: number
  className?: string
}

/**
 * A gauge for one value against its limit. The fill is scaled so the limit tick
 * stays visible when the value runs past it, and the fill eases to its new
 * width when a reading changes. The fill turns from brand color to danger
 * exactly at the limit, so a gauge inside its limit never reads as an error.
 */
export function Meter({ value, limit, className }: MeterProps) {
  const scale = Math.max(value, limit, 1)
  const fill = Math.max(2, Math.min(100, (value / scale) * 100))
  const tick = (limit / scale) * 100
  const over = value > limit
  return (
    <div className={clsx('relative h-1.5 overflow-hidden rounded-full bg-surface-2', className)} aria-hidden="true">
      <div
        className={clsx('h-full rounded-full transition-[width] duration-500 ease-out', over ? 'bg-danger' : 'bg-accent')}
        style={{ width: `${fill}%` }}
      />
      {over && <div className="absolute inset-y-0 w-0.5 bg-bg" style={{ left: `calc(${tick}% - 1px)` }} />}
    </div>
  )
}