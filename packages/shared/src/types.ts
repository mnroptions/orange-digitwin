/** Core domain types shared by the API and the web app. */

export type LineId = 'orange' | 'aqua'
export type Direction = 'up' | 'down'
export type Role = 'passenger' | 'operator' | 'superadmin'
export type TicketStatus = 'valid' | 'inside' | 'used' | 'offered' | 'refunded'
export type GateDirection = 'enter' | 'exit'
export type GateResult = 'entered' | 'exited' | 'refused'
export type AlertStatus = 'open' | 'acknowledged'
export type Metric = 'passengers' | 'power_kw' | 'pm25' | 'traffic'
export type ReadingBucket = 'raw' | 'hour' | 'day'
export type WalletEntryKind = 'seed' | 'topup' | 'ticket' | 'refund' | 'offer_sale' | 'offer_buy'

export interface Train {
  id: string
  line: LineId
  direction: Direction
  km: number
  x: number
  y: number
  status: 'moving' | 'stopped'
  stationId: string | null
  nextStationId: string | null
  nextArrival: string | null
}

export interface Station {
  id: string
  name: string
  nameMr: string
  lines: LineId[]
  x: number
  y: number
  lat: number
  lon: number
  interchange: boolean
}

export interface StationOnLine {
  id: string
  name: string
  nameMr: string
  line: LineId
  lat: number
  lon: number
  x: number
  y: number
  km: number
  opened: string
  layout: string
  interchange: boolean
}

export interface Site {
  id: string
  name: string
  lat: number
  lon: number
  x: number
  y: number
}

export interface Line {
  id: LineId
  name: string
  color: string
  lengthKm: number
  /** Track points as [x, y, km], in order along the line. */
  points: [number, number, number][]
  stations: StationOnLine[]
}

export interface Departure {
  line: LineId
  towards: string
  time: string
}

export interface JourneyLeg {
  trainId: string
  line: LineId
  from: string
  to: string
  departs: string
  arrives: string
  /** Distance of this leg, in kilometres. */
  km: number
}

export interface JourneyPlan {
  legs: JourneyLeg[]
  km: number
  amount: number
}

export interface Settings {
  passengersHigh: number
  powerHigh: number
  pm25High: number
  trafficHigh: number
  ticketsPerTrain: number
}

export interface User {
  id: string
  username: string
  role: Role
  demo: boolean
}

export interface Ticket {
  id: string
  userId: string | null
  from: string
  to: string
  legs: JourneyLeg[]
  amount: number
  status: TicketStatus
  code: string
  boughtAt: string
}

export interface WalletEntry {
  time: string
  amount: number
  kind: WalletEntryKind
  ticketId: string | null
}

export interface Alert {
  id: string
  sourceId: string
  metric: string
  value: number
  threshold: number
  status: AlertStatus
  note: string | null
  createdAt: string
  acknowledgedAt: string | null
  acknowledgedBy: string | null
}

/** Default settings for a fresh database. */
export const DEFAULT_SETTINGS: Settings = {
  passengersHigh: 950,
  powerHigh: 420,
  pm25High: 85,
  trafficHigh: 80,
  ticketsPerTrain: 150,
}

/** Wallet start balance in play rupees. */
export const WALLET_START_BALANCE = 500

/** Allowed top-up amounts, in whole rupees. */
export const TOP_UP_AMOUNTS = [50, 100, 200, 500] as const

/** Wallet maximum balance. */
export const WALLET_MAX_BALANCE = 5000