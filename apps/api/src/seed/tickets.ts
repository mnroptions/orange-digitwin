import type { Queryable } from '../db/client'
import type { GateDirection, GateResult, TicketStatus } from '@twin/shared'
import { getStations, journeysAt, startOfIndiaDay } from '@twin/shared'
import { mulberry32, pickWeighted, ticketCode, uuidFromRandom } from './prng'
import { insertRows } from './bulk'

const TICKET_COUNT = 20_000
const DAY_MS = 86_400_000
const MINUTE_MS = 60_000

/**
 * Seeds about 20,000 tickets of made-up passengers (user_id null, no names)
 * over the last 7 days, with their legs and gate events, following the same
 * daily pattern as the readings. Deterministic: the same seed always
 * produces the same data.
 */
export async function seedTickets(pool: Queryable, now: Date): Promise<number> {
  const rand = mulberry32(987654321)
  const nowMs = now.getTime()
  const stations = getStations().map((station) => station.id)

  // Half-hour slots of the service day, 06:00 to 21:30 IST.
  const slots: number[] = []
  for (let m = 360; m <= 1290; m += 30) slots.push(m)
  const cumulative: number[] = []
  let sum = 0
  for (const m of slots) {
    sum += slotWeight(m / 60)
    cumulative.push(sum)
  }

  const ticketRows: [string, null, string, string, number, TicketStatus, string, Date][] = []
  const legRows: [string, string, string, string, string, string, Date, Date, number][] = []
  const gateRows: [string, Date, string, null, string, GateDirection, GateResult, null][] = []
  let count = 0
  let attempts = 0

  while (count < TICKET_COUNT && attempts < TICKET_COUNT * 4) {
    attempts++
    const daysAgo = Math.floor(rand() * 7)
    const dayStartMs = startOfIndiaDay(new Date(nowMs - daysAgo * DAY_MS)).getTime()
    // Today's share is proportional to the hours already elapsed, so a fresh
    // seed never packs a whole day of purchases into the early morning.
    if (daysAgo === 0 && rand() > (nowMs - dayStartMs) / DAY_MS) continue
    const slotMin = slots[pickWeighted(cumulative, rand)]
    const plannedMs = dayStartMs + slotMin * MINUTE_MS

    const fromIdx = Math.floor(rand() * stations.length)
    let toIdx = Math.floor(rand() * stations.length)
    if (toIdx === fromIdx) toIdx = (toIdx + 1 + Math.floor(rand() * (stations.length - 1))) % stations.length
    const from = stations[fromIdx]
    const to = stations[toIdx]

    // Find a journey for the planned time; fall back to earlier slots of the day.
    let plan = journeysAt(from, to, new Date(plannedMs), 1)[0]
    for (let m = slotMin; m >= 360 && plan === undefined; m -= 30) {
      plan = journeysAt(from, to, new Date(dayStartMs + m * MINUTE_MS), 1)[0]
    }
    if (plan === undefined) continue

    const firstDepartsMs = Date.parse(plan.legs[0].departs)
    const lastArrivesMs = Date.parse(plan.legs[plan.legs.length - 1].arrives)

    // Status follows the state machine: past journeys are used, refunded or
    // occasionally unused; a journey in progress is "inside".
    let status: TicketStatus
    if (lastArrivesMs < nowMs) {
      const r = rand()
      status = r < 0.88 ? 'used' : r < 0.97 ? 'refunded' : 'valid'
    } else if (firstDepartsMs <= nowMs) {
      status = rand() < 0.7 ? 'inside' : 'valid'
    } else {
      status = 'valid'
    }

    const id = uuidFromRandom(rand)
    const code = ticketCode(count, rand)
    // Bought before the journey starts, and always in the past. Today's tickets are
    // spread over the elapsed part of the day instead of all at the seed moment,
    // so the hourly revenue charts keep their day shape.
    const boughtMs =
      daysAgo === 0
        ? dayStartMs + rand() * Math.max(MINUTE_MS, nowMs - dayStartMs - MINUTE_MS)
        : Math.min(plannedMs, firstDepartsMs - (5 + Math.floor(rand() * 85)) * MINUTE_MS, nowMs - MINUTE_MS)
    ticketRows.push([id, null, from, to, plan.amount, status, code, new Date(boughtMs)])
    for (const leg of plan.legs) {
      legRows.push([
        uuidFromRandom(rand),
        id,
        leg.line,
        leg.trainId,
        leg.from,
        leg.to,
        new Date(leg.departs),
        new Date(leg.arrives),
        leg.km,
      ])
    }
    if (status === 'used' || status === 'inside') {
      gateRows.push([uuidFromRandom(rand), new Date(plan.legs[0].departs), id, null, plan.legs[0].from, 'enter', 'entered', null])
      if (status === 'used') {
        gateRows.push([uuidFromRandom(rand), new Date(plan.legs[plan.legs.length - 1].arrives), id, null, plan.legs[plan.legs.length - 1].to, 'exit', 'exited', null])
      }
    }
    count++
  }

  await insertRows(pool, 'tickets', ['id', 'user_id', 'from_station', 'to_station', 'amount', 'status', 'code', 'bought_at'], ticketRows)
  await insertRows(pool, 'ticket_legs', ['id', 'ticket_id', 'line', 'train_id', 'from_station', 'to_station', 'departs', 'arrives', 'km'], legRows)
  await insertRows(pool, 'gate_events', ['id', 'time', 'ticket_id', 'user_id', 'station_id', 'direction', 'result', 'reason'], gateRows)
  return count
}

/** Weight of a slot hour for the daily pattern: peaks in the morning and evening. */
function slotWeight(hour: number): number {
  const morning = Math.exp(-((hour - 9) ** 2) / (2 * 1.7 ** 2))
  const evening = Math.exp(-((hour - 18.5) ** 2) / (2 * 2.1 ** 2))
  return 0.12 + 0.85 * morning + 0.9 * evening
}