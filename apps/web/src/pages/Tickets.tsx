import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router'
import { clsx } from 'clsx'
import { getLineStations, getStation, routeLegs } from '@twin/shared'
import { apiFetch, describeError, newRequestId, type ApiJourney, type ApiOffer, type ApiTicket, type ApiWallet } from '../lib/api'
import { Card, PageHeader } from '../components/ui/Card'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { AsyncSection } from '../components/ui/AsyncSection'
import { EmptyState } from '../components/ui/States'
import { LineDot } from '../components/ui/LineBadge'
import { TicketCard } from '../components/ticket/TicketCard'
import { StationPicker } from '../components/ticket/StationPicker'
import { GateSim } from '../components/ticket/GateSim'
import { BuySheet } from '../components/ticket/BuySheet'
import { MarketPulse } from '../components/market/MarketPulse'
import { formatIndiaTime } from '../lib/time'
import { fmtNumber } from '../lib/format'

function nameOf(id: string): string {
  return getStation(id)?.name ?? id
}

/** How long until a departure: "in 1h 20m", "departing soon" or "departed". */
function timeLeft(departs: string): string {
  const ms = Date.parse(departs) - Date.now()
  if (Number.isNaN(ms) || ms <= 0) return 'departed'
  const minutes = Math.ceil(ms / 60_000)
  if (minutes < 10) return 'departing soon'
  if (minutes < 60) return `in ${minutes} min`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m === 0 ? `in ${h}h` : `in ${h}h ${m}m`
}

/** The journey length in minutes, from the first departure to the last arrival. */
function journeyMinutes(journey: ApiJourney): number {
  const first = journey.legs[0]
  const last = journey.legs[journey.legs.length - 1]
  if (first === undefined || last === undefined) return 0
  const ms = Date.parse(last.arrives) - Date.parse(first.departs)
  return Number.isNaN(ms) || ms <= 0 ? 0 : Math.round(ms / 60_000)
}

/** The stations passed between From and To; the interchange counts once. */
function stopCount(fromId: string, toId: string): number | null {
  const legs = routeLegs(fromId, toId)
  if (legs === null) return null
  let count = 0
  for (const leg of legs) {
    const stations = getLineStations(leg.line)
    const lo = Math.min(leg.fromIndex, leg.toIndex)
    const hi = Math.max(leg.fromIndex, leg.toIndex)
    count += hi - lo - 1
  }
  return count
}

export function Tickets() {
  const queryClient = useQueryClient()
  const [from, setFrom] = useState('khapri')
  const [to, setTo] = useState('sitabuldi')
  const [buyOk, setBuyOk] = useState<string | null>(null)
  const [buyError, setBuyError] = useState<string | null>(null)
  const [ticketErrors, setTicketErrors] = useState<Record<string, string>>({})
  const [pendingKey, setPendingKey] = useState<string | null>(null)
  // The journey waiting for confirmation in the buy sheet, and the ticket just bought.
  const [confirmJourney, setConfirmJourney] = useState<ApiJourney | null>(null)
  const [newTicketId, setNewTicketId] = useState<string | null>(null)
  // A synchronous lock so two clicks in the same instant can never start two requests.
  const lockRef = useRef(false)
  const scrolledTicketRef = useRef<string | null>(null)
  // The requestId of the last buy attempt: a retry of the same purchase reuses it,
  // so a re-sent request returns the already-created ticket instead of paying twice.
  const lastBuyRef = useRef<{ key: string; id: string } | null>(null)

  const ticketsQ = useQuery({
    queryKey: ['tickets'],
    queryFn: () => apiFetch<{ tickets: ApiTicket[] }>('/api/tickets'),
    refetchInterval: 30_000,
  })
  const journeysQ = useQuery({
    queryKey: ['journeys', from, to],
    enabled: from !== '' && to !== '' && from !== to,
    queryFn: () => apiFetch<{ journeys: ApiJourney[] }>(`/api/journeys?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
    staleTime: 30_000,
  })
  const offersQ = useQuery({
    queryKey: ['offers'],
    queryFn: () => apiFetch<{ offers: ApiOffer[] }>('/api/offers'),
    refetchInterval: 15_000,
  })
  const walletQ = useQuery({
    queryKey: ['wallet'],
    queryFn: () => apiFetch<ApiWallet>('/api/wallet'),
  })

  // Bring the freshly bought ticket into view once the refetched list contains it.
  useEffect(() => {
    if (newTicketId === null || scrolledTicketRef.current === newTicketId) return
    const el = document.querySelector<HTMLElement>(`[data-ticket-id="${newTicketId}"]`)
    // scrollIntoView and matchMedia are absent in jsdom: guard so tests do not throw.
    if (el === null || typeof el.scrollIntoView !== 'function') return
    scrolledTicketRef.current = newTicketId
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' })
  }, [newTicketId, ticketsQ.data])

  const run = async (key: string, fn: () => Promise<void>): Promise<void> => {
    if (lockRef.current) return
    lockRef.current = true
    setPendingKey(key)
    try {
      await fn()
    } finally {
      lockRef.current = false
      setPendingKey(null)
    }
  }

  const setTicketError = (id: string, message: string | null): void => {
    setTicketErrors((prev) => {
      const next = { ...prev }
      if (message === null) delete next[id]
      else next[id] = message
      return next
    })
  }

  const buy = (journey: ApiJourney): void => {
    const key = journey.legs.map((leg) => leg.trainId).join(',')
    if (lastBuyRef.current === null || lastBuyRef.current.key !== key) {
      lastBuyRef.current = { key, id: newRequestId() }
    }
    const requestId = lastBuyRef.current.id
    void run(`buy:${key}`, async () => {
      setBuyError(null)
      try {
        const res = await apiFetch<{ ticket: ApiTicket; balance: number }>('/api/tickets', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ from, to, trainIds: journey.legs.map((leg) => leg.trainId), requestId }),
        })
        // The purchase succeeded: the next one needs a fresh requestId.
        lastBuyRef.current = null
        setConfirmJourney(null)
        setNewTicketId(res.ticket.id)
        setBuyOk('Ticket bought. It is in your tickets below.')
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['tickets'] }),
          queryClient.invalidateQueries({ queryKey: ['wallet'] }),
          queryClient.invalidateQueries({ queryKey: ['offers'] }),
        ])
      } catch (err) {
        // Keep the requestId so a retry of this exact purchase cannot pay twice.
        setBuyOk(null)
        setBuyError(describeError(err))
      }
    })
  }

  const refund = (ticket: ApiTicket): void =>
    void run(`refund:${ticket.id}`, async () => {
      setTicketError(ticket.id, null)
      try {
        await apiFetch(`/api/tickets/${ticket.id}/refund`, { method: 'POST' })
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['tickets'] }),
          queryClient.invalidateQueries({ queryKey: ['wallet'] }),
          queryClient.invalidateQueries({ queryKey: ['offers'] }),
        ])
      } catch (err) {
        setTicketError(ticket.id, describeError(err))
      }
    })

  const offer = (ticket: { id: string }): void =>
    void run(`offer:${ticket.id}`, async () => {
      setTicketError(ticket.id, null)
      try {
        await apiFetch(`/api/tickets/${ticket.id}/offer`, { method: 'POST' })
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['tickets'] }),
          queryClient.invalidateQueries({ queryKey: ['offers'] }),
        ])
      } catch (err) {
        setTicketError(ticket.id, describeError(err))
      }
    })

  const takeBack = (ticket: { id: string }): void =>
    void run(`take:${ticket.id}`, async () => {
      setTicketError(ticket.id, null)
      try {
        await apiFetch(`/api/tickets/${ticket.id}/offer`, { method: 'DELETE' })
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['tickets'] }),
          queryClient.invalidateQueries({ queryKey: ['offers'] }),
        ])
      } catch (err) {
        setTicketError(ticket.id, describeError(err))
      }
    })

  const buyOffer = (offerItem: ApiOffer): void =>
    void run(`market:${offerItem.id}`, async () => {
      setTicketError(`offer-${offerItem.id}`, null)
      try {
        await apiFetch(`/api/offers/${offerItem.id}/buy`, { method: 'POST' })
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['tickets'] }),
          queryClient.invalidateQueries({ queryKey: ['wallet'] }),
          queryClient.invalidateQueries({ queryKey: ['offers'] }),
        ])
      } catch (err) {
        setTicketError(`offer-${offerItem.id}`, describeError(err))
      }
    })

  const gate = (ticket: ApiTicket, direction: 'enter' | 'exit'): void =>
    void run(`gate:${ticket.id}:${direction}`, async () => {
      setTicketError(ticket.id, null)
      try {
        await apiFetch('/api/gates', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code: ticket.code,
            stationId: direction === 'enter' ? ticket.from : ticket.to,
            direction,
          }),
        })
        await queryClient.invalidateQueries({ queryKey: ['tickets'] })
      } catch (err) {
        // A refused passage answers with its reason — show it on the ticket.
        setTicketError(ticket.id, describeError(err))
      }
    })

  const tickets = ticketsQ.data?.tickets ?? []
  const sellable = tickets.filter((t) => t.status === 'valid')

  // The next buyable journey, summarised in one bar: fare, travel time and stops.
  const journeys = journeysQ.data?.journeys ?? []
  const summaryJourney = journeys.find((j) => j.left > 0) ?? journeys[0]

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Tickets"
        subtitle="Buy a journey, keep your tickets, trade in the market and try the gate. Play money only."
        actions={
          <>
            <Badge tone="sim" className="uppercase tracking-wide">
              Simulated tickets, no real money
            </Badge>
            <Link to="/wallet" className="text-sm font-medium text-accent-text hover:underline">
              Wallet{walletQ.data !== undefined ? ` ₹${fmtNumber(walletQ.data.balance)}` : ''}
            </Link>
          </>
        }
      />

      <Card title="Buy a ticket">
        <div className="flex flex-col gap-3">
          <StationPicker
            from={from}
            to={to}
            onChange={(f, t) => {
              setFrom(f)
              setTo(t)
              setBuyOk(null)
              setBuyError(null)
            }}
          />

          {from !== '' && to !== '' && from === to && (
            <p role="alert" className="text-sm text-danger">
              Choose two different stations.
            </p>
          )}

          {buyOk !== null && (
            <p role="status" className="text-sm font-medium text-success">
              {buyOk}
            </p>
          )}

          {buyError !== null && (
            <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
              {buyError}
              {buyError === 'Not enough money' && (
                <>
                  {' '}— <Link to="/wallet" className="underline">top up your wallet</Link>
                </>
              )}
            </p>
          )}

          {/* Fare, travel time and stops appear as soon as both stations are chosen.
              On a phone the bar sticks above the bottom nav, so the big Buy button
              is visible without scrolling. */}
          {from !== '' && to !== '' && from !== to && summaryJourney !== undefined && (
            <div className="sticky bottom-[calc(3.25rem+env(safe-area-inset-bottom))] z-10 -mx-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-border bg-surface px-4 py-2.5 md:static md:mx-0 md:border-t-0 md:bg-transparent md:px-0 md:py-1">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="tnum text-lg font-semibold text-ink">₹{fmtNumber(summaryJourney.amount)}</span>
                <span className="text-sm text-ink-soft">{journeyMinutes(summaryJourney)} min</span>
                {stopCount(from, to) !== null && (
                  <span className="text-sm text-ink-soft">
                    {stopCount(from, to) === 1 ? '1 stop' : `${stopCount(from, to)} stops`}
                  </span>
                )}
                <span className="text-xs text-ink-faint">
                  next departure {formatIndiaTime(summaryJourney.legs[0]?.departs ?? '')}
                  {summaryJourney.left > 0 ? ` · ${summaryJourney.left} places left` : ' · sold out'}
                </span>
              </div>
              <Button
                style={{ height: 48, paddingLeft: 24, paddingRight: 24, fontSize: 16 }}
                disabled={pendingKey !== null || summaryJourney.left === 0}
                onClick={() => {
                  setBuyOk(null)
                  setBuyError(null)
                  setConfirmJourney(summaryJourney)
                }}
              >
                Buy now
              </Button>
            </div>
          )}

          {from === '' || to === '' || from === to ? (
            <EmptyState
              title="Choose a journey"
              text="Pick From and To above — by select, by search or on the line map — and the next journeys appear here."
            />
          ) : (
            <AsyncSection query={journeysQ}>
              {(data) =>
                data.journeys.length === 0 ? (
                  <EmptyState title="No journeys found" text="No train can take this journey right now. Try another pair of stations." />
                ) : (
                  <div className="flex flex-col gap-2">
                    <h2 className="text-sm font-semibold text-ink">
                      Next journeys <span className="tnum font-normal text-ink-soft">({data.journeys.length})</span>
                    </h2>
                    {data.journeys.map((journey, i) => (
                      <div
                        key={`${journey.legs[0]?.trainId ?? 'j'}-${i}`}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface p-4"
                      >
                        <div className="flex min-w-0 flex-col gap-1">
                          {journey.legs.map((leg, li) => (
                            <div key={leg.trainId} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
                              <LineDot line={leg.line} />
                              <span className="tnum font-medium text-ink">
                                {formatIndiaTime(leg.departs)} – {formatIndiaTime(leg.arrives)}
                              </span>
                              <span className="text-ink-soft">
                                {nameOf(leg.from)} → {nameOf(leg.to)}
                              </span>
                              {li < journey.legs.length - 1 && <Badge tone="neutral">Change at {nameOf(leg.to)}</Badge>}
                            </div>
                          ))}
                        </div>
                        <div className="flex items-center gap-3">
                          <div className="flex flex-col items-end text-sm">
                            <span className="tnum font-semibold text-ink">₹{fmtNumber(journey.amount)}</span>
                            <span className={clsx('text-xs', journey.left === 0 ? 'text-danger' : 'text-ink-faint')}>
                              {journey.left === 0 ? 'Sold out' : `${journey.left} places left`}
                            </span>
                          </div>
                          <Button
                            size="sm"
                            disabled={pendingKey !== null || journey.left === 0}
                            onClick={() => {
                              setBuyOk(null)
                              setBuyError(null)
                              setConfirmJourney(journey)
                            }}
                          >
                            Buy
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )
              }
            </AsyncSection>
          )}
        </div>
      </Card>

      <Card title={`Your tickets (${tickets.length})`}>
        <AsyncSection query={ticketsQ}>
          {(data) =>
            data.tickets.length === 0 ? (
              <EmptyState title="No tickets yet" text="Buy a journey above and your ticket appears here with its QR pattern." />
            ) : (
              <div className="flex flex-col gap-3">
                {data.tickets.map((ticket) => (
                  <div key={ticket.id} data-ticket-id={ticket.id}>
                  <TicketCard
                    ticket={ticket}
                    fresh={ticket.id === newTicketId}
                    error={ticketErrors[ticket.id] ?? null}
                    actions={
                      <>
                        {ticket.status === 'valid' && (
                          <>
                            <Button size="sm" variant="secondary" disabled={pendingKey !== null} onClick={() => refund(ticket)}>
                              Refund
                            </Button>
                            <Button size="sm" variant="secondary" disabled={pendingKey !== null} onClick={() => offer(ticket)}>
                              Offer for resale
                            </Button>
                            <Button size="sm" variant="secondary" disabled={pendingKey !== null} onClick={() => gate(ticket, 'enter')}>
                              Enter
                            </Button>
                          </>
                        )}
                        {ticket.status === 'inside' && (
                          <Button size="sm" variant="secondary" disabled={pendingKey !== null} onClick={() => gate(ticket, 'exit')}>
                            Exit
                          </Button>
                        )}
                        {ticket.status === 'offered' && (
                          <Button size="sm" variant="secondary" disabled={pendingKey !== null} onClick={() => takeBack(ticket)}>
                            Take back
                          </Button>
                        )}
                      </>
                    }
                  />
                  </div>
                ))}
              </div>
            )
          }
        </AsyncSection>
      </Card>

      <Card title="Resale market">
        <div className="flex flex-col gap-4">
          <MarketPulse />
          <AsyncSection query={offersQ}>
          {(data) => (
            <div className="flex flex-col gap-4">
              {data.offers.length === 0 ? (
                <div className="flex flex-col gap-4">
                  <EmptyState title="No offers right now" text="When someone offers a ticket for resale, it appears here." />
                  <div className="rounded-xl border border-border bg-surface p-4">
                    <p className="text-xs font-semibold text-ink">How the market works</p>
                    <ol className="mt-2 flex flex-col gap-2 text-sm text-ink-soft">
                      <li className="flex gap-2">
                        <span className="tnum font-medium text-ink-faint">1</span>
                        Refund is not the only way back: sell a ticket you will not use.
                      </li>
                      <li className="flex gap-2">
                        <span className="tnum font-medium text-ink-faint">2</span>
                        It appears here at the price you paid; other passengers buy it anonymously.
                      </li>
                      <li className="flex gap-2">
                        <span className="tnum font-medium text-ink-faint">3</span>
                        The money lands in your wallet the moment it sells.
                      </li>
                    </ol>
                    <p className="mt-3 border-t border-border pt-2 text-xs text-ink-faint">
                      The market follows the city: offers appear while trains run and the floor clears at night.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {data.offers.map((offerItem) => (
                    <div
                      key={offerItem.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface p-4"
                    >
                      <div className="flex min-w-0 flex-col gap-1">
                        <p className="font-medium text-ink">
                          {nameOf(offerItem.from)} → {nameOf(offerItem.to)}
                        </p>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-soft">
                          {offerItem.legs.map((leg) => (
                            <span key={leg.trainId} className="flex items-center gap-1.5">
                              <LineDot line={leg.line} />
                              <span className="tnum">{formatIndiaTime(leg.departs)}</span>
                            </span>
                          ))}
                          <span className="tnum font-semibold text-ink">₹{fmtNumber(offerItem.amount)}</span>
                          <span>{timeLeft(offerItem.legs[0]?.departs ?? '')}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {offerItem.anonymous && (
                          <span title="Simulated passengers offer anonymously; their tickets cannot be bought">
                            <Badge tone="warning">Simulated passenger</Badge>
                          </span>
                        )}
                        {offerItem.mine ? (
                          <Button size="sm" variant="secondary" disabled={pendingKey !== null} onClick={() => takeBack(offerItem)}>
                            Take back
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            disabled={offerItem.anonymous || pendingKey !== null}
                            title={offerItem.anonymous ? 'Simulated passengers cannot sell for real money' : undefined}
                            onClick={() => buyOffer(offerItem)}
                          >
                            Buy
                          </Button>
                        )}
                      </div>
                      {ticketErrors[`offer-${offerItem.id}`] !== undefined && (
                        <p role="alert" className="text-sm text-danger">
                          {ticketErrors[`offer-${offerItem.id}`]}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
              {sellable.length > 0 && (
                <div className="border-t border-border pt-3">
                  <p className="mb-2 text-xs font-semibold text-ink">Sell a ticket</p>
                  <div className="flex flex-col gap-2">
                    {sellable.map((ticket) => (
                      <div key={ticket.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                        <span className="text-ink">
                          {nameOf(ticket.from)} → {nameOf(ticket.to)} · <span className="tnum">₹{fmtNumber(ticket.amount)}</span>
                        </span>
                        <Button size="sm" variant="secondary" disabled={pendingKey !== null} onClick={() => offer(ticket)}>
                          Offer for resale
                        </Button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
          </AsyncSection>
        </div>
      </Card>

      <Card title="Try the gate">
        <p className="mb-3 text-sm text-ink-soft">
          Pick one of your tickets and hold it to the reader: the door opens, or it stays shut with the reason.
        </p>
        <GateSim />
      </Card>

      {confirmJourney !== null && (
        <BuySheet
          journey={confirmJourney}
          balance={walletQ.data?.balance}
          busy={pendingKey !== null && pendingKey.startsWith('buy:')}
          error={buyError}
          onConfirm={() => buy(confirmJourney)}
          onClose={() => setConfirmJourney(null)}
        />
      )}
    </div>
  )
}