import { z } from 'zod'

export const lineIdSchema = z.enum(['orange', 'aqua'])
export const directionSchema = z.enum(['up', 'down'])
export const roleSchema = z.enum(['passenger', 'operator', 'superadmin'])
export const ticketStatusSchema = z.enum(['valid', 'inside', 'used', 'offered', 'refunded'])
export const metricSchema = z.enum(['passengers', 'power_kw', 'pm25', 'traffic'])
export const readingBucketSchema = z.enum(['raw', 'hour', 'day'])
export const gateDirectionSchema = z.enum(['enter', 'exit'])
export const alertStatusSchema = z.enum(['open', 'acknowledged'])
export const alertNoteSchema = z.enum(['checked', 'cleared', 'team_sent', 'false_alarm'])
export const walletEntryKindSchema = z.enum(['seed', 'topup', 'ticket', 'refund', 'offer_sale', 'offer_buy'])

export const trainSchema = z.object({
  id: z.string().min(1),
  line: lineIdSchema,
  direction: directionSchema,
  km: z.number(),
  x: z.number(),
  y: z.number(),
  status: z.enum(['moving', 'stopped']),
  stationId: z.string().nullable(),
  nextStationId: z.string().nullable(),
  nextArrival: z.string().nullable(),
})

export const loginSchema = z.object({
  username: z.string().min(1).max(64),
  password: z.string().min(1).max(128),
})

export const settingsPatchSchema = z
  .object({
    passengersHigh: z.number().positive(),
    powerHigh: z.number().positive(),
    pm25High: z.number().positive(),
    trafficHigh: z.number().positive(),
    ticketsPerTrain: z.number().int().min(1).max(1000),
  })
  .partial()

export const topUpSchema = z.object({
  amount: z.union([z.literal(50), z.literal(100), z.literal(200), z.literal(500)]),
})

export const ticketRequestSchema = z.object({
  from: z.string().min(1).max(64),
  to: z.string().min(1).max(64),
  trainIds: z.array(z.string().min(1).max(128)).min(1).max(2),
  requestId: z.uuid(),
})

export const gateRequestSchema = z.object({
  code: z.string().min(1).max(64),
  stationId: z.string().min(1).max(64),
  direction: gateDirectionSchema,
})

export const alertAckSchema = z.object({
  note: alertNoteSchema.optional(),
})

export const readingsQuerySchema = z.object({
  source: z.string().min(1).max(64),
  metric: metricSchema,
  bucket: readingBucketSchema.default('raw'),
  from: z.string().min(1).optional(),
  to: z.string().min(1).optional(),
})

export const hoursQuerySchema = z.object({
  hours: z.coerce.number().int().min(1).max(168).default(24),
})

export const flowQuerySchema = z.object({
  hours: z.coerce.number().int().min(1).max(168).default(24),
  hour: z.coerce.number().int().min(0).max(23).optional(),
})

export const atQuerySchema = z.object({
  at: z.string().min(1).optional(),
})

export const fareQuerySchema = z.object({
  from: z.string().min(1).max(64),
  to: z.string().min(1).max(64),
})

export const journeysQuerySchema = z.object({
  from: z.string().min(1).max(64),
  to: z.string().min(1).max(64),
  at: z.string().min(1).optional(),
})

export const adminUserCreateSchema = z.object({
  role: z.enum(['passenger', 'operator']),
})

export const idParamSchema = z.object({
  id: z.string().min(1).max(64),
})