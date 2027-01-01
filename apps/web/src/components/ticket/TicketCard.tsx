import type { ReactNode } from 'react'
import { clsx } from 'clsx'
import { getLine, getStation, type LineId } from '@twin/shared'
import { Badge } from '../ui/Badge'
import { LineDot } from '../ui/LineBadge'
import { TicketQr } from './TicketQr'
import { formatIndiaDateTime, formatIndiaTime } from '../../lib/time'
import { fmtNumber } from '../../lib/format'
import { STATUS_LABELS } from '../../lib/api'
import type { ApiTicket, ApiTicketStatus } from '../../lib/api'

const STATUS_TONE: Record<ApiTicketStatus, 'success' | 'accent' | 'neutral' | 'warning' | 'danger'> = {
  valid: 'success',
  inside: 'accent',
  offered: 'warning',
  refunded: 'neutral',
  used: 'neutral',
}

function stationName(id: string): string {
  return getStation(id)?.name ?? id
}

function lineName(line: LineId): string {
  return line === 'orange' ? 'Orange Line' : 'Aqua Line'
}

interface TicketCardProps {
  ticket: ApiTicket
  /** Freshly bought: the card rises in with a short spring animation. */
  fresh?: boolean
  /** Row of action buttons under the journey, e.g. Refund and Offer. */
  actions?: ReactNode
  /** An inline error message for this ticket's last action. */
  error?: string | null
}

/**
 * One metro ticket, designed like the real thing: the line colour on the left
 * edge, the journey leg by leg, and the code as a QR pattern on the tear-off
 * stub with its action buttons handed in by the page.
 */
export function TicketCard({ ticket, fresh = false, actions, error }: TicketCardProps) {
  const firstLeg = ticket.legs[0]
  const line = firstLeg !== undefined ? firstLeg.line : null
  const lineColor = line !== null ? getLine(line)?.color : undefined

  return (
    <article
      className={clsx(
        'relative overflow-hidden rounded-xl border border-border bg-surface',
        fresh && 'ticket-in',
      )}
      style={lineColor !== undefined ? { borderLeftColor: lineColor, borderLeftWidth: 5 } : undefined}
    >
      <div className="flex items-stretch">
        <div className="min-w-0 flex-1 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-ink-faint">
              {line !== null && (
                <>
                  <LineDot line={line} />
                  {lineName(line)}
                </>
              )}
            </span>
            <Badge tone={STATUS_TONE[ticket.status]}>{STATUS_LABELS[ticket.status]}</Badge>
          </div>

          <p className="mt-2 flex flex-wrap items-center gap-2 text-lg font-semibold text-ink">
            <span>{stationName(ticket.from)}</span>
            <span aria-hidden="true" className="text-ink-faint">→</span>
            <span>{stationName(ticket.to)}</span>
          </p>

          <ul className="mt-1.5 flex flex-col gap-1">
            {ticket.legs.map((leg, i) => (
              <li key={`${leg.trainId}-${i}`} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
                <LineDot line={leg.line} />
                <span className="tnum font-medium text-ink">
                  {formatIndiaTime(leg.departs)} – {formatIndiaTime(leg.arrives)}
                </span>
                {ticket.legs.length > 1 && (
                  <span className="text-ink-soft">
                    {stationName(leg.from)} → {stationName(leg.to)}
                  </span>
                )}
                {i === 0 && ticket.legs.length === 2 && (
                  <span className="text-xs text-ink-faint">change at {stationName(leg.to)}</span>
                )}
              </li>
            ))}
          </ul>

          <p className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
            <span className="tnum font-semibold text-ink">₹{fmtNumber(ticket.amount)}</span>
            <span className="text-ink-soft">Bought {formatIndiaDateTime(ticket.boughtAt)}</span>
          </p>

          {error !== undefined && error !== null && (
            <p role="alert" className="mt-2 text-sm text-danger">
              {error}
            </p>
          )}

          {actions !== undefined && actions !== null && (
            <div className="mt-3 flex flex-wrap gap-2">{actions}</div>
          )}
        </div>

        {/* The tear-off edge: a dashed line with notches at the card edges. */}
        <div className="relative w-px border-l border-dashed border-border-strong" aria-hidden="true">
          <span className="absolute -top-1.5 left-1/2 h-3 w-3 -translate-x-1/2 rounded-full bg-bg" />
          <span className="absolute -bottom-1.5 left-1/2 h-3 w-3 -translate-x-1/2 rounded-full bg-bg" />
        </div>

        <div className="flex w-28 shrink-0 flex-col items-center justify-center gap-1 p-3">
          <TicketQr code={ticket.code} size={100} />
          <span className="text-[10px] uppercase tracking-wider text-ink-faint">Simulation</span>
          <span className="tnum text-xs font-medium text-ink-soft">{ticket.code}</span>
        </div>
      </div>
    </article>
  )
}