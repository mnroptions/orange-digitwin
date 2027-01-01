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

/** The station name in Marathi, under the English one. */
function stationNameMr(id: string): string | null {
  const mr = getStation(id)?.nameMr
  return mr !== undefined && mr !== '' ? mr : null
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
 * One metro ticket, made like the real thing to keep: a band in the line colour,
 * the journey leg by leg with both names of every station, a perforated tear-off
 * edge, and the code as a QR pattern on the stub.
 */
export function TicketCard({ ticket, fresh = false, actions, error }: TicketCardProps) {
  const firstLeg = ticket.legs[0]
  const line = firstLeg !== undefined ? firstLeg.line : null
  const lineColor = line !== null ? getLine(line)?.color : undefined

  return (
    <article
      className={clsx(
        'relative overflow-hidden rounded-xl border border-border bg-surface',
        fresh && 'ticket-in ticket-shine',
      )}
    >
      {/* The band in the colour of the line the journey rides. */}
      {line !== null && lineColor !== undefined && (
        <div
          className="flex items-center justify-between gap-2 px-4 py-2"
          style={{ background: `linear-gradient(120deg, ${lineColor} 0%, ${lineColor}cc 55%, ${lineColor} 100%)` }}
        >
          <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-white">
            <span aria-hidden="true" className="inline-block h-2.5 w-2.5 rounded-full bg-white/90" />
            {lineName(line)}
          </span>
          <span className="rounded-full bg-white/25 px-2.5 py-0.5 text-xs font-medium text-white">
            {STATUS_LABELS[ticket.status]}
          </span>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-stretch">
        <div className="min-w-0 flex-1 p-4">
          {/* From and to, in English and Marathi, stacked like on a real ticket. */}
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-lg font-semibold text-ink">
            <span className="flex flex-col">
              <span>{stationName(ticket.from)}</span>
              {stationNameMr(ticket.from) !== null && (
                <span className="text-xs font-normal text-ink-faint">{stationNameMr(ticket.from)}</span>
              )}
            </span>
            <span aria-hidden="true" className="text-ink-faint">→</span>
            <span className="flex flex-col">
              <span>{stationName(ticket.to)}</span>
              {stationNameMr(ticket.to) !== null && (
                <span className="text-xs font-normal text-ink-faint">{stationNameMr(ticket.to)}</span>
              )}
            </span>
          </p>

          <ul className="mt-2 flex flex-col gap-1">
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
            {line === null && <Badge tone={STATUS_TONE[ticket.status]}>{STATUS_LABELS[ticket.status]}</Badge>}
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

        {/* The tear-off edge: dashed on phones across the card, vertical on wider screens. */}
        <div className="relative h-px shrink-0 border-t border-dashed border-border-strong sm:h-auto sm:w-px sm:border-t-0 sm:border-l" aria-hidden="true">
          <span className="absolute -left-1.5 -top-1.5 h-3 w-3 rounded-full bg-bg sm:hidden" />
          <span className="absolute -bottom-1.5 -right-1.5 h-3 w-3 rounded-full bg-bg sm:hidden" />
          <span className="absolute -top-1.5 left-1/2 hidden h-3 w-3 -translate-x-1/2 rounded-full bg-bg sm:block" />
          <span className="absolute -bottom-1.5 left-1/2 hidden h-3 w-3 -translate-x-1/2 rounded-full bg-bg sm:block" />
        </div>

        <div className="flex w-full shrink-0 items-center justify-center gap-3 p-3 sm:w-28 sm:flex-col sm:justify-center">
          <TicketQr code={ticket.code} size={84} />
          <span className="flex flex-col items-center gap-0.5">
            <span className="text-[10px] uppercase tracking-wider text-ink-faint">Simulation</span>
            <span className="tnum text-xs font-medium text-ink-soft">{ticket.code}</span>
          </span>
        </div>
      </div>
    </article>
  )
}