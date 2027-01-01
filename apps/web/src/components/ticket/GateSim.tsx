import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { clsx } from 'clsx'
import { LogIn, LogOut } from 'lucide-react'
import { getStation } from '@twin/shared'
import { apiFetch, describeError, type ApiTicket } from '../../lib/api'
import { AsyncSection } from '../ui/AsyncSection'
import { Button } from '../ui/Button'
import { SelectField } from '../ui/Field'
import { EmptyState } from '../ui/States'

type Phase = 'idle' | 'tap' | 'open' | 'refused'

function nameOf(id: string): string {
  return getStation(id)?.name ?? id
}

/**
 * The gate, tried out: pick one of your tickets, hold it to the reader and the
 * doors open or stay closed with the reason from the API. Every passage, allowed
 * or refused, is recorded by the backend.
 */
export function GateSim() {
  const queryClient = useQueryClient()
  const [selectedId, setSelectedId] = useState('')
  const [phase, setPhase] = useState<Phase>('idle')
  const [direction, setDirection] = useState<'enter' | 'exit'>('enter')
  const [reason, setReason] = useState<string | null>(null)

  const ticketsQ = useQuery({
    queryKey: ['tickets'],
    queryFn: () => apiFetch<{ tickets: ApiTicket[] }>('/api/tickets'),
    refetchInterval: 30_000,
  })

  const gateMutation = useMutation({
    mutationFn: (args: { code: string; stationId: string; direction: 'enter' | 'exit' }) =>
      apiFetch<{ ticket: ApiTicket }>('/api/gates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(args),
      }),
    onSuccess: () => {
      setReason(null)
      setPhase('open')
      void queryClient.invalidateQueries({ queryKey: ['tickets'] })
    },
    onError: (error) => {
      setReason(describeError(error))
      setPhase('refused')
    },
  })

  const tickets = ticketsQ.data?.tickets ?? []
  const selected = tickets.find((t) => t.id === selectedId) ?? null

  const tap = (dir: 'enter' | 'exit') => {
    if (selected === null || phase === 'tap' || gateMutation.isPending) return
    const stationId = dir === 'enter'
      ? selected.legs[0]?.from ?? ''
      : selected.legs[selected.legs.length - 1]?.to ?? ''
    setDirection(dir)
    setReason(null)
    setPhase('tap')
    // The ticket flies to the reader first, then the gate answers.
    window.setTimeout(() => {
      gateMutation.mutate({ code: selected.code, stationId, direction: dir })
    }, 550)
  }

  return (
    <AsyncSection query={ticketsQ}>
      {(data) => {
        if (data.tickets.length === 0) {
          return <EmptyState title="No tickets to test the gate with" text="Buy a ticket first; then you can try entering and exiting here." />
        }
        const enterStation = selected !== null && selected.legs.length > 0 ? nameOf(selected.legs[0].from) : '…'
        const exitStation = selected !== null && selected.legs.length > 0 ? nameOf(selected.legs[selected.legs.length - 1].to) : '…'
        return (
          <div className="flex flex-col gap-4">
            <SelectField
              label="Ticket"
              id="gate-ticket"
              value={selectedId}
              onChange={(e) => {
                setSelectedId(e.target.value)
                setPhase('idle')
                setReason(null)
              }}
            >
              <option value="">Choose a ticket</option>
              {data.tickets.map((t) => (
                <option key={t.id} value={t.id}>
                  {nameOf(t.from)} → {nameOf(t.to)} · {t.code} · {t.status}
                </option>
              ))}
            </SelectField>

            <div className="relative h-56 overflow-hidden rounded-xl border border-border bg-bg">
              <div aria-hidden="true" className="absolute inset-x-6 bottom-12 border-b border-dashed border-border" />
              {/* The two door panels */}
              <div
                aria-hidden="true"
                className={clsx(
                  'absolute left-[6%] top-[18%] h-32 w-[36%] rounded-md border-2 bg-surface-2 transition-all duration-700 ease-in-out',
                  phase === 'open' ? '-translate-x-[85%] border-success' : 'border-border-strong',
                  phase === 'refused' && 'refuse-shake border-danger',
                )}
              />
              <div
                aria-hidden="true"
                className={clsx(
                  'absolute right-[6%] top-[18%] h-32 w-[36%] rounded-md border-2 bg-surface-2 transition-all duration-700 ease-in-out',
                  phase === 'open' ? 'translate-x-[85%] border-success' : 'border-border-strong',
                  phase === 'refused' && 'refuse-shake border-danger',
                )}
              />
              {/* The reader between the doors */}
              <div className="absolute left-1/2 top-[16%] flex -translate-x-1/2 flex-col items-center gap-1">
                <div className="flex h-16 w-11 items-center justify-center rounded-md border-2 border-border-strong bg-surface p-1">
                  <div
                    className={clsx(
                      'h-9 w-6 rounded-sm transition-colors duration-300',
                      phase === 'open' ? 'bg-success' : phase === 'refused' ? 'bg-danger' : 'bg-surface-2',
                    )}
                  />
                </div>
                <span className="text-[10px] uppercase tracking-wide text-ink-faint">Reader</span>
              </div>
              {/* The ticket flying to the reader */}
              {phase === 'tap' && (
                <div
                  aria-hidden="true"
                  className="ticket-tap absolute bottom-16 left-[16%] rounded-md border border-border-strong bg-surface px-2 py-1 text-[10px] font-medium text-ink shadow-sm"
                >
                  {selected?.code ?? ''}
                </div>
              )}
              <p
                role="status"
                className={clsx(
                  'absolute inset-x-3 bottom-2 text-center text-sm font-medium',
                  phase === 'open' ? 'text-success' : phase === 'refused' ? 'text-danger' : 'text-ink-soft',
                )}
              >
                {phase === 'idle' && 'Choose a ticket and tap Enter or Exit.'}
                {phase === 'tap' && 'Holding the ticket to the reader…'}
                {phase === 'open' && (direction === 'enter' ? 'Door open — welcome aboard.' : 'Door open — thanks for riding.')}
                {phase === 'refused' && (reason ?? 'Refused.')}
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button disabled={selected === null || gateMutation.isPending || phase === 'tap'} onClick={() => tap('enter')}>
                <LogIn size={16} aria-hidden="true" />
                Enter at {enterStation}
              </Button>
              <Button disabled={selected === null || gateMutation.isPending || phase === 'tap'} onClick={() => tap('exit')}>
                <LogOut size={16} aria-hidden="true" />
                Exit at {exitStation}
              </Button>
            </div>
          </div>
        )
      }}
    </AsyncSection>
  )
}