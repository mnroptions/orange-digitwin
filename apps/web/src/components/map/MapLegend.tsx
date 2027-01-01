import { useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { getLines } from '@twin/shared'

/**
 * The key of the map symbols. Collapsed by default on small screens so it never
 * covers the map on a phone; opened with the Legend button. The default position
 * hides it on phones, where the bottom row carries a compact instance instead.
 */
export function MapLegend({ className = 'absolute bottom-2 right-2 z-10 max-w-[calc(100%-16px)]' }: { className?: string }) {
  const [open, setOpen] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true
    return window.matchMedia('(min-width: 768px)').matches
  })
  const lines = getLines()
  return (
    <div className={`rounded-lg border border-border bg-surface/95 p-2 text-xs shadow-sm ${className}`}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-10 w-full cursor-pointer items-center justify-between gap-3 font-semibold text-ink-soft hover:text-ink"
      >
        Legend
        {open ? <ChevronDown size={13} aria-hidden="true" /> : <ChevronUp size={13} aria-hidden="true" />}
      </button>
      {open && (
        <ul className="mt-1.5 grid grid-cols-2 gap-x-4 gap-y-1.5 text-ink-soft">
          {lines.map((line) => (
            <li key={line.id} className="flex items-center gap-1.5">
              <svg width="18" height="8" aria-hidden="true" className="shrink-0">
                <line x1="1" y1="4" x2="17" y2="4" stroke={line.color} strokeWidth="4" strokeLinecap="round" />
              </svg>
              {line.name}
            </li>
          ))}
          <li className="flex items-center gap-1.5">
            <svg width="18" height="12" aria-hidden="true" className="shrink-0">
              <circle cx="9" cy="6" r="4" fill="var(--c-accent)" fillOpacity="0.7" stroke="var(--c-ink-faint)" strokeWidth="1.2" />
            </svg>
            Station
          </li>
          <li className="flex items-center gap-1.5">
            <svg width="18" height="12" aria-hidden="true" className="shrink-0">
              <circle cx="9" cy="6" r="4" fill="var(--c-accent)" fillOpacity="0.7" stroke="var(--c-ink-faint)" strokeWidth="1.2" />
              <circle cx="9" cy="6" r="6" fill="none" stroke="var(--c-ink-soft)" strokeWidth="1" />
            </svg>
            Interchange
          </li>
          <li className="flex items-center gap-1.5">
            <svg width="18" height="12" aria-hidden="true" className="shrink-0">
              <rect x="6" y="3" width="6" height="6" fill="var(--c-warning)" transform="rotate(45 9 6)" />
            </svg>
            Sensor site
          </li>
          <li className="flex items-center gap-1.5">
            <svg width="18" height="12" aria-hidden="true" className="shrink-0">
              <rect x="2" y="3" width="14" height="6" rx="2" fill="var(--c-ink-soft)" />
              <rect x="9.5" y="4" width="3" height="4" rx="1" fill="var(--c-surface)" opacity="0.9" />
              <circle cx="14.4" cy="6" r="1" fill="var(--c-warning)" />
            </svg>
            Train
          </li>
        </ul>
      )}
    </div>
  )
}