import type { LineId, Role } from '@twin/shared'

/** An API failure with the JSON `error` message and the HTTP status. */
export class ApiError extends Error {
  readonly status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

/** Fetch a JSON endpoint with the session cookie; throws ApiError on failure. */
export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { credentials: 'same-origin', ...init })
  if (!res.ok) {
    let message = `Request failed (${res.status})`
    try {
      const body: unknown = await res.json()
      if (typeof body === 'object' && body !== null && 'error' in body) {
        const err = (body as { error: unknown }).error
        if (typeof err === 'string' && err.length > 0) message = err
      }
    } catch {
      // Not JSON (or no body): keep the default message.
    }
    throw new ApiError(message, res.status)
  }
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

/** Human-readable message for any thrown error, for error states. */
export function describeError(err: unknown): string {
  if (err instanceof ApiError) return err.message
  if (err instanceof Error) return err.message
  return 'Something went wrong.'
}

export interface ApiUser {
  username: string
  role: Role
}

export interface ApiStation {
  id: string
  name: string
  nameMr: string
  lines: LineId[]
  x: number
  y: number
  interchange: boolean
  passengers: number | null
  power_kw: number | null
}

export interface ApiSite {
  id: string
  name: string
  x: number
  y: number
  pm25: number | null
  traffic: number | null
}

export interface ApiDeparture {
  line: LineId
  towards: string
  time: string
}

export interface ApiAlert {
  id: string
  sourceId: string
  sourceName: string
  metric: string
  value: number
  limit: number
  createdAt: string
  acknowledgedAt: string | null
  acknowledgedBy: string | null
  note: string | null
}

export interface ApiSettings {
  passengersHigh: number
  powerHigh: number
  pm25High: number
  trafficHigh: number
  ticketsPerTrain: number
}

export interface ApiReadingPoint {
  t: string
  v: number
}

/** One leg of a journey or ticket, as the planning and ticket routes return it. */
export interface ApiJourneyLeg {
  trainId: string
  line: LineId
  from: string
  to: string
  departs: string
  arrives: string
}

export interface ApiJourney {
  legs: ApiJourneyLeg[]
  amount: number
  /** Free places on the fullest train of this journey. */
  left: number
}

export type ApiTicketStatus = 'valid' | 'inside' | 'used' | 'offered' | 'refunded'

export interface ApiTicket {
  id: string
  from: string
  to: string
  legs: ApiJourneyLeg[]
  amount: number
  status: ApiTicketStatus
  code: string
  boughtAt: string
}

export interface ApiOffer {
  id: string
  from: string
  to: string
  legs: ApiJourneyLeg[]
  amount: number
  mine: boolean
  /** True for anonymous offers of the simulated passengers: visible, not buyable. */
  anonymous: boolean
}

/** One recent ticket sale, shown as a live trade on the market ticker. */
export interface ApiMarketTrade {
  from: string
  to: string
  amount: number
  at: string
}

/** One hour of the day so far: how many tickets sold and at what average price. */
export interface ApiMarketHour {
  hour: number
  trades: number
  avg: number
}

/** The live market: recent trades and today's price history. */
export interface ApiMarket {
  trades: ApiMarketTrade[]
  history: ApiMarketHour[]
}

export interface ApiWalletEntry {
  time: string
  amount: number
  kind: string
  ticketId: string | null
}

export interface ApiWallet {
  balance: number
  entries: ApiWalletEntry[]
}

export interface ApiFlowStation {
  id: string
  entries: number
  exits: number
}

export interface ApiFlowPair {
  from: string
  to: string
  count: number
}

export interface ApiFlowTrain {
  trainId: string
  line: LineId
  departs: string
  sold: number
  places: number
}

export interface ApiFlow {
  stations: ApiFlowStation[]
  pairs: ApiFlowPair[]
  trains: ApiFlowTrain[]
  /** Gate events per hour of the India day across the whole window. */
  byHour: Array<{ hour: number; count: number }>
}

export interface ApiRevenue {
  total: number
  sold: number
  refunded: number
  byStation: Array<{ id: string; amount: number; sold: number }>
  byTrain: Array<{ trainId: string; line: LineId; departs: string; sold: number; places: number }>
  byHour: Array<{ t: string; amount: number }>
}

export interface ApiAdminUser {
  id: string
  username: string
  role: Role
  demo: boolean
}

export interface ApiAuditEntry {
  time: string
  username: string
  action: string
  target: string | null
}
/** Human labels for the ticket status. */
export const STATUS_LABELS: Record<ApiTicketStatus, string> = {
  valid: 'Valid',
  inside: 'Inside the station',
  used: 'Used',
  offered: 'Offered for resale',
  refunded: 'Refunded',
}

/** Human labels for the wallet entry kinds. */
export const ENTRY_KIND_LABELS: Record<string, string> = {
  seed: 'Starting balance',
  topup: 'Top up',
  ticket: 'Ticket purchase',
  refund: 'Refund',
  offer_sale: 'Offer sale',
  offer_buy: 'Offer purchase',
}

/** A fresh UUID for a purchase request; a retry reuses the same id, so it never pays twice. */
export function newRequestId(): string {
  const cryptoObj = globalThis.crypto
  if (cryptoObj !== undefined && typeof cryptoObj.randomUUID === 'function') return cryptoObj.randomUUID()
  // Fallback for environments without randomUUID (very old browsers): a random v4-shaped string.
  const bytes = new Uint8Array(16)
  cryptoObj.getRandomValues(bytes)
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0'))
  return `${hex.slice(0, 4).join('')}-${hex.slice(4, 6).join('')}-${hex.slice(6, 8).join('')}-${hex.slice(8, 10).join('')}-${hex.slice(10, 16).join('')}`
}
