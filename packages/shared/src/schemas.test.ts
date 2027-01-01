import { describe, expect, it } from 'vitest'
import {
  alertAckSchema,
  gateRequestSchema,
  hoursQuerySchema,
  loginSchema,
  settingsPatchSchema,
  ticketRequestSchema,
  topUpSchema,
  trainSchema,
} from './schemas'

describe('schemas', () => {
  it('loginSchema accepts credentials and rejects empty ones', () => {
    expect(loginSchema.safeParse({ username: 'demouser', password: 'pass' }).success).toBe(true)
    expect(loginSchema.safeParse({ username: '', password: 'pass' }).success).toBe(false)
    expect(loginSchema.safeParse({ username: 'demouser' }).success).toBe(false)
    expect(loginSchema.safeParse({ username: 'x'.repeat(65), password: 'p' }).success).toBe(false)
    expect(loginSchema.safeParse({ username: 'demouser', password: 'p'.repeat(129) }).success).toBe(false)
  })

  it('settingsPatchSchema accepts partial patches within bounds', () => {
    expect(settingsPatchSchema.safeParse({}).success).toBe(true)
    expect(settingsPatchSchema.safeParse({ ticketsPerTrain: 150 }).success).toBe(true)
    expect(settingsPatchSchema.safeParse({ ticketsPerTrain: 1000 }).success).toBe(true)
    expect(settingsPatchSchema.safeParse({ ticketsPerTrain: 0 }).success).toBe(false)
    expect(settingsPatchSchema.safeParse({ ticketsPerTrain: 1001 }).success).toBe(false)
    expect(settingsPatchSchema.safeParse({ ticketsPerTrain: -5 }).success).toBe(false)
    expect(settingsPatchSchema.safeParse({ ticketsPerTrain: 950.5 }).success).toBe(false)
    expect(settingsPatchSchema.safeParse({ passengersHigh: 0 }).success).toBe(false)
    expect(settingsPatchSchema.safeParse({ passengersHigh: 1200 }).success).toBe(true)
    expect(settingsPatchSchema.safeParse({ trafficHigh: 'busy' }).success).toBe(false)
  })

  it('topUpSchema only accepts the fixed amounts', () => {
    for (const amount of [50, 100, 200, 500]) {
      expect(topUpSchema.safeParse({ amount }).success).toBe(true)
    }
    expect(topUpSchema.safeParse({ amount: 75 }).success).toBe(false)
    expect(topUpSchema.safeParse({ amount: '100' }).success).toBe(false)
    expect(topUpSchema.safeParse({}).success).toBe(false)
  })

  it('hoursQuerySchema defaults to 24 and coerces strings', () => {
    expect(hoursQuerySchema.parse({}).hours).toBe(24)
    expect(hoursQuerySchema.parse({ hours: '48' }).hours).toBe(48)
    expect(hoursQuerySchema.safeParse({ hours: '0' }).success).toBe(false)
    expect(hoursQuerySchema.safeParse({ hours: '169' }).success).toBe(false)
    expect(hoursQuerySchema.safeParse({ hours: 'abc' }).success).toBe(false)
  })

  it('ticketRequestSchema validates the request shape', () => {
    const base = {
      from: 'khapri',
      to: 'sitabuldi',
      trainIds: ['orange-up-1'],
      requestId: '550e8400-e29b-41d4-a716-446655440000',
    }
    expect(ticketRequestSchema.safeParse(base).success).toBe(true)
    expect(ticketRequestSchema.safeParse({ ...base, trainIds: [] }).success).toBe(false)
    expect(ticketRequestSchema.safeParse({ ...base, trainIds: ['a', 'b', 'c'] }).success).toBe(false)
    expect(ticketRequestSchema.safeParse({ ...base, requestId: 'not-a-uuid' }).success).toBe(false)
    expect(ticketRequestSchema.safeParse({ ...base, to: '' }).success).toBe(false)
    expect(ticketRequestSchema.safeParse({ ...base, from: '' }).success).toBe(false)
  })

  it('gateRequestSchema validates code, station and direction', () => {
    expect(gateRequestSchema.safeParse({ code: 'T1234', stationId: 'sitabuldi', direction: 'enter' }).success).toBe(true)
    expect(gateRequestSchema.safeParse({ code: '', stationId: 'sitabuldi', direction: 'exit' }).success).toBe(false)
    expect(gateRequestSchema.safeParse({ code: 'T1', stationId: 'sitabuldi', direction: 'in' }).success).toBe(false)
    expect(gateRequestSchema.safeParse({ code: 'T1', stationId: '', direction: 'enter' }).success).toBe(false)
  })

  it('alertAckSchema accepts an empty body or a known note', () => {
    expect(alertAckSchema.safeParse({}).success).toBe(true)
    expect(alertAckSchema.safeParse({ note: 'checked' }).success).toBe(true)
    expect(alertAckSchema.safeParse({ note: 'xyz' }).success).toBe(false)
  })

  it('trainSchema validates a live train shape', () => {
    const train = {
      id: 'orange-up-20260615-0900',
      line: 'orange',
      direction: 'up',
      km: 3.2,
      x: 402,
      y: 559.2,
      status: 'moving',
      stationId: null,
      nextStationId: 'sitabuldi',
      nextArrival: '2026-06-15T09:05:00+05:30',
    }
    expect(trainSchema.safeParse(train).success).toBe(true)
    expect(trainSchema.safeParse({ ...train, line: 'violet' }).success).toBe(false)
    expect(trainSchema.safeParse({ ...train, status: 'delayed' }).success).toBe(false)
  })
})