import { useId } from 'react'

interface SparklineProps {
  values: number[]
  color?: string
  className?: string
}

/**
 * A tiny trend line for stat tiles: normalized to a 100×24 viewBox, drawn
 * with a non-scaling stroke so it stays one pixel wide at any size. Returns
 * null until there are at least two points to draw a line through.
 * The area under the line fades to nothing towards the bottom, so a near-flat
 * series still reads as a trend instead of a solid block.
 */
export function Sparkline({ values, color = 'var(--c-accent-text)', className }: SparklineProps) {
  // useId contains colons, which are unsafe inside url(#…); strip them.
  const gradientId = useId().replace(/:/g, '')
  if (values.length < 2) return null
  const max = Math.max(...values)
  const min = Math.min(...values)
  const span = max - min || 1
  const step = 100 / (values.length - 1)
  const line = values
    .map((v, i) => `${i === 0 ? 'M' : 'L'}${(i * step).toFixed(2)},${(21 - ((v - min) / span) * 18).toFixed(2)}`)
    .join(' ')
  return (
    <svg viewBox="0 0 100 24" preserveAspectRatio="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity={0.24} />
          <stop offset="100%" stopColor={color} stopOpacity={0} />
        </linearGradient>
      </defs>
      <path d={`${line} L100,24 L0,24 Z`} fill={`url(#${gradientId})`} stroke="none" />
      <path
        d={line}
        fill="none"
        stroke={color}
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}