import { useEffect, useRef } from 'react'
import { Link } from 'react-router'
import { getStation, type LineId } from '@twin/shared'
import { LineDot } from '../ui/LineBadge'
import { Button } from '../ui/Button'
import { formatIndiaTime } from '../../lib/time'
import { fmtNumber } from '../../lib/format'
import type { ApiJourney } from '../../lib/api'

function nameOf(id: string): string {
  return getStation(id)?.name ?? id
}

interface BuySheetProps {
  journey: ApiJourney
  /** Wallet balance before the purchase, undefined while the wallet query loads. */
  balance: number | undefined
  busy: boolean
  error: string | null
  onConfirm: () => void
  onClose: () => void
}

/**
 * Confirmation step before paying: the journey leg by leg, the fare, the wallet
 * balance before and after, and the seats left. Escape or a tap outside cancels,
 * so a mis-tap can never start a purchase - only "Confirm and pay" does.
 */
export function BuySheet({ journey, balance, busy, error, onConfirm, onClose }: BuySheetProps) {
  const panelRef = useRef<HTMLDivElement>(null)
  const openerRef = useRef<HTMLElement | null>(null)
  const enough = balance === undefined || balance >= journey.amount
  const after = balance !== undefined ? balance - journey.amount : undefined

  useEffect(() => {
    openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    panelRef.current?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) onClose()
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!busy && !panelRef.current?.contains(event.target as Node)) onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('pointerdown', onPointerDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('pointerdown', onPointerDown)
      openerRef.current?.focus()
    }
  }, [busy, onClose])

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-ink-deep/50 pb-[calc(3.25rem+env(safe-area-inset-bottom))] md:items-center md:pb-0">
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="buy-sheet-title"
        className="sheet-up max-h-[80vh] w-full overflow-y-auto rounded-t-2xl border border-border bg-surface p-4 focus:outline-none md:max-w-md md:rounded-2xl"
      >
        <h2 id="buy-sheet-title" className="text-sm font-semibold text-ink">
          Confirm purchase
        </h2>
        <ul className="mt-3 flex flex-col gap-2">
          {journey.legs.map((leg, i) => (
            <li key={leg.trainId} className="flex items-center gap-2 text-sm text-ink">
              <LineDot line={leg.line as LineId} />
              <span className="tnum">
                {formatIndiaTime(leg.departs)} – {formatIndiaTime(leg.arrives)}
              </span>
              <span className="min-w-0 flex-1 truncate text-ink-soft">
                {nameOf(leg.from)} → {nameOf(leg.to)}
              </span>
              {i < journey.legs.length - 1 && <span className="rounded bg-warning-soft px-1.5 py-0.5 text-[11px] font-medium">Change</span>}
            </li>
          ))}
        </ul>
        <dl className="mt-3 flex flex-col gap-1.5 border-t border-border pt-3 text-sm">
          <div className="flex items-center justify-between gap-2">
            <dt className="text-ink-soft">Fare</dt>
            <dd className="tnum font-semibold text-ink">₹{fmtNumber(journey.amount)}</dd>
          </div>
          {balance !== undefined && (
            <>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-ink-soft">Wallet now</dt>
                <dd className="tnum text-ink">₹{fmtNumber(balance)}</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-ink-soft">After this purchase</dt>
                <dd className="tnum text-ink">₹{fmtNumber(after ?? 0)}</dd>
              </div>
            </>
          )}
          <div className="flex items-center justify-between gap-2">
            <dt className="text-ink-soft">Seats left</dt>
            <dd className="tnum text-ink">{journey.left}</dd>
          </div>
        </dl>
        {!enough && (
          <p className="mt-3 rounded-lg bg-warning-soft p-2 text-sm text-ink">
            Not enough balance. Top up your wallet and try again: <Link to="/wallet" className="font-semibold text-accent underline">Wallet</Link>.
          </p>
        )}
        {error !== null && (
          <p role="alert" className="mt-3 rounded-lg bg-danger-soft p-2 text-sm text-ink">{error}</p>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button disabled={busy || !enough} onClick={onConfirm}>
            {busy ? 'Buying…' : 'Confirm and pay'}
          </Button>
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
        </div>
      </div>
    </div>
  )
}