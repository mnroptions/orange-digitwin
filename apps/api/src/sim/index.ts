import { pathToFileURL } from 'node:url'
import type { Settings } from '@twin/shared'
import { DEFAULT_SETTINGS } from '@twin/shared'
import { config } from '../config'
import type { Queryable } from '../db/client'
import { closePool, getPool } from '../db/client'
import { loadLastResetDay, runSeed } from '../seed'
import { mulberry32 } from '../seed/prng'
import { alertKey, createAlert, loadOpenAlertKeys, loadSettings, planAlerts } from './alerts'
import { insertReadings, readingTimesFor, readingsFor, updateLatestReadings } from './readings'
import {
  applyTicketAction,
  buySimOffer,
  buySimTicket,
  buyUserOffer,
  canRefund,
  keepMarketAlive,
  offerSimTicket,
  shouldBuyOffer,
  shouldBuyTicket,
  shouldBuyUserOffer,
  shouldOfferTicket,
  ticketAction,
  type SimTicket,
} from './ticketing'
import { indiaDayKey, shouldRunNightlyReset } from './nightly'

/** How long the simulator waits between attempts when the database is away. */
const RETRY_MS = 5_000
/** At most this many missed intervals are filled back after a reconnect. */
const MAX_BACKFILL_INTERVALS = 360
/** Safety net: if a stop request is not honored within this long, exit anyway. */
const FORCE_EXIT_MS = 10_000

export interface SimState {
  settings: Settings
  openAlertKeys: Set<string>
  activeTickets: SimTicket[]
  lastResetDay: string | null
  lastReadingMs: number
  rand: () => number
}

function log(message: string): void {
  console.log(`Simulator: ${message}`)
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * One simulation pass: reset check, readings, alerts, tickets and gates. Exported for
 * tests, which pass a fixed `now` to replay a moment of the day.
 */
export async function simulateTick(pool: Queryable, state: SimState, windowMinutes: number, now: Date = new Date()): Promise<void> {
  const nowMs = now.getTime()

  // 1. Reset the demo data every night at 03:00 India time.
  if (shouldRunNightlyReset(now, state.lastResetDay, windowMinutes)) {
    log('nightly reset: restoring the demo data')
    await runSeed(pool, { resetDay: indiaDayKey(now) })
    state.lastResetDay = indiaDayKey(now)
    state.activeTickets = []
    state.settings = await loadSettings(pool)
    state.openAlertKeys = await loadOpenAlertKeys(pool)
    state.lastReadingMs = Math.floor(nowMs / config.simIntervalMs) * config.simIntervalMs
  }

  // 2. Readings: one per source and metric per interval, on the interval grid. Each tick
  //    writes the grid points it covers, so gaps after a failed tick or a long
  //    reconnect are backfilled, and no interval is ever written twice.
  for (const ms of readingTimesFor(state.lastReadingMs, nowMs, config.simIntervalMs, MAX_BACKFILL_INTERVALS)) {
    const at = new Date(ms)
    await insertReadings(pool, at)
    await updateLatestReadings(pool, at)
    state.lastReadingMs = ms
  }

  // 3. Settings and open alert keys, refreshed from the database on every tick so a
  //    lowered limit or an acknowledged alert takes effect within one interval.
  state.settings = await loadSettings(pool)
  state.openAlertKeys = await loadOpenAlertKeys(pool)

  // 4. Alerts for the readings just written above the limits, with a notification for the server.
  for (const candidate of planAlerts(readingsFor(new Date(state.lastReadingMs)), state.settings, state.openAlertKeys)) {
    const id = await createAlert(pool, candidate)
    if (id) {
      state.openAlertKeys.add(alertKey(candidate.sourceId, candidate.metric))
      log(`alert: ${candidate.sourceId} ${candidate.metric} ${candidate.value.toFixed(1)} above ${candidate.threshold}`)
    }
  }

  // 5. Tickets and gate passages of the made-up passengers.
  const stillActive: SimTicket[] = []
  for (const ticket of state.activeTickets) {
    const action = ticketAction(ticket, nowMs)
    if (action !== 'none') {
      const applied = await applyTicketAction(pool, ticket, action)
      if (!applied) continue // the row is gone (e.g. a manual reset): forget the ticket
      if (action === 'enter') log(`gate: ticket ${ticket.code} entered at ${ticket.legs[0].from}`)
      if (action === 'exit') log(`gate: ticket ${ticket.code} exited at ${ticket.legs[ticket.legs.length - 1].to}`)
    }
    // Some passengers change their mind before the train leaves.
    if (canRefund(ticket, nowMs) && state.rand() < 0.001) {
      const refunded = await applyTicketAction(pool, ticket, 'refund')
      if (!refunded) continue // the row is gone: forget the ticket
      log(`refund: ticket ${ticket.code} ${ticket.from} -> ${ticket.to}`)
    }
    if (!ticket.refunded && !ticket.exited) stillActive.push(ticket)
  }
  if (shouldBuyTicket(state.rand, now)) {
    const ticket = await buySimTicket(pool, state.rand, now, state.settings.ticketsPerTrain)
    if (ticket) {
      stillActive.push(ticket)
      log(`ticket: ${ticket.code} ${ticket.from} -> ${ticket.to} on ${ticket.legs[0].trainId}`)
    }
  }

  // 6. The market: passengers offer unused tickets for resale, other passengers
  //    buy the anonymous offers, now and then somebody buys an offer of a real
  //    user, and fresh offers replace the ones whose train has left, so the
  //    market always holds open offers of others during the day. An offered
  //    ticket leaves the tracking list; its buyer takes over.
  const kept: SimTicket[] = []
  for (const ticket of stillActive) {
    const offerable = !ticket.entered && !ticket.exited && !ticket.refunded && nowMs < ticket.legs[0].departsMs
    if (offerable && shouldOfferTicket(state.rand, now)) {
      const offered = await offerSimTicket(pool, ticket)
      if (!offered) continue // the row is gone (e.g. a manual reset): forget the ticket
      log(`market: ticket ${ticket.code} ${ticket.from} -> ${ticket.to} offered for resale`)
      continue
    }
    kept.push(ticket)
  }
  if (shouldBuyOffer(state.rand, now)) {
    const bought = await buySimOffer(pool, state.rand)
    if (bought !== null) {
      kept.push(bought)
      log(`market: ticket ${bought.code} ${bought.from} -> ${bought.to} bought by a simulated passenger`)
    }
  }
  if (shouldBuyUserOffer(state.rand, now)) {
    const bought = await buyUserOffer(pool, state.rand)
    if (bought !== null) {
      kept.push(bought)
      log(`market: ticket ${bought.code} ${bought.from} -> ${bought.to} bought from a user, the seller was paid`)
    }
  }
  for (const offer of await keepMarketAlive(pool, state.rand, now, state.settings.ticketsPerTrain)) {
    log(`market: ticket ${offer.code} ${offer.from} -> ${offer.to} offered for ${offer.amount}`)
  }
  state.activeTickets = kept
}

export async function main(): Promise<void> {
  let stopping = false
  let ticking = false
  let timer: ReturnType<typeof setTimeout> | null = null
  let forceExit: ReturnType<typeof setTimeout> | null = null

  const pool = getPool()

  const shutdown = async (): Promise<void> => {
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
    if (forceExit) {
      clearTimeout(forceExit)
      forceExit = null
    }
    await closePool()
    log('stopped')
    process.exit(0)
  }

  const requestStop = (): void => {
    if (stopping) return
    stopping = true
    log('stop requested, finishing the current tick')
    forceExit = setTimeout(() => {
      console.error('Simulator: forcing exit')
      process.exit(1)
    }, FORCE_EXIT_MS)
    if (!ticking) void shutdown()
  }
  process.on('SIGTERM', requestStop)
  process.on('SIGINT', requestStop)

  // Wait for the database: the simulator may start before it is up.
  let connected = false
  while (!connected) {
    if (stopping) {
      await shutdown()
      return
    }
    try {
      await pool.query('SELECT 1')
      connected = true
      log(`connected, interval ${config.simIntervalMs} ms`)
    } catch (error) {
      log(`waiting for the database: ${errorMessage(error)}`)
      await sleep(RETRY_MS)
    }
  }

  const state: SimState = {
    settings: DEFAULT_SETTINGS,
    openAlertKeys: new Set(),
    activeTickets: [],
    // The reset day lives in the database, so a restart inside the nightly window
    // does not reset the demo data a second time.
    lastResetDay: await loadLastResetDay(pool),
    // Start one grid point before the current one, so the first tick writes the
    // current interval right away.
    lastReadingMs: Math.floor(Date.now() / config.simIntervalMs) * config.simIntervalMs - config.simIntervalMs,
    rand: mulberry32(20260101),
  }
  const windowMinutes = Math.max(10, Math.ceil(config.simIntervalMs / 60_000) + 5)

  const tick = async (): Promise<void> => {
    if (stopping) {
      await shutdown()
      return
    }
    ticking = true
    try {
      await simulateTick(pool, state, windowMinutes)
    } catch (error) {
      // The database may be away: log it and try again on the next tick,
      // filling the missed intervals once it answers again.
      log(`tick failed (${errorMessage(error)}); retrying`)
    } finally {
      ticking = false
    }
    if (stopping) {
      await shutdown()
      return
    }
    timer = setTimeout(() => {
      void tick()
    }, config.simIntervalMs)
  }

  await tick()
}

// Runs the simulator directly when this module is the entry point of the process,
// so tests can import simulateTick without starting the loop.
const entry = process.argv[1]
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  main().catch((error: unknown) => {
    console.error(`Simulator failed: ${errorMessage(error)}`)
    process.exit(1)
  })
}