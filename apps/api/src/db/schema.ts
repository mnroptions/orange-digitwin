import {
  bigserial,
  boolean,
  doublePrecision,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'

export const stations = pgTable('stations', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  nameMr: text('name_mr').notNull(),
  lines: text('lines').array().notNull(),
  x: doublePrecision('x').notNull(),
  y: doublePrecision('y').notNull(),
  opened: text('opened').notNull(),
  layout: text('layout').notNull(),
  interchange: boolean('interchange').notNull().default(false),
})

export const sites = pgTable('sites', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  x: doublePrecision('x').notNull(),
  y: doublePrecision('y').notNull(),
})

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  username: text('username').notNull(),
  passwordHash: text('password_hash').notNull(),
  role: text('role').notNull(),
  demo: boolean('demo').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const sessions = pgTable('sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  ip: text('ip'),
  userAgent: text('user_agent'),
})

export const settings = pgTable('settings', {
  id: boolean('id').primaryKey(),
  passengersHigh: doublePrecision('passengers_high').notNull(),
  powerHigh: doublePrecision('power_high').notNull(),
  pm25High: doublePrecision('pm25_high').notNull(),
  trafficHigh: doublePrecision('traffic_high').notNull(),
  ticketsPerTrain: integer('tickets_per_train').notNull().default(150),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const alerts = pgTable('alerts', {
  id: uuid('id').primaryKey().defaultRandom(),
  sourceId: text('source_id').notNull(),
  metric: text('metric').notNull(),
  value: doublePrecision('value').notNull(),
  threshold: doublePrecision('threshold').notNull(),
  status: text('status').notNull().default('open'),
  note: text('note'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true }),
  acknowledgedBy: uuid('acknowledged_by'),
})

export const tickets = pgTable('tickets', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id'),
  fromStation: text('from_station').notNull(),
  toStation: text('to_station').notNull(),
  amount: integer('amount').notNull(),
  status: text('status').notNull().default('valid'),
  code: text('code').notNull(),
  boughtAt: timestamp('bought_at', { withTimezone: true }).notNull().defaultNow(),
  requestId: uuid('request_id'),
})

/** One guarded counter per train: the places sold so far. */
export const trainPlaces = pgTable('train_places', {
  trainId: text('train_id').primaryKey(),
  sold: integer('sold').notNull().default(0),
})

export const ticketLegs = pgTable('ticket_legs', {
  id: uuid('id').primaryKey().defaultRandom(),
  ticketId: uuid('ticket_id').notNull(),
  line: text('line').notNull(),
  trainId: text('train_id').notNull(),
  fromStation: text('from_station').notNull(),
  toStation: text('to_station').notNull(),
  departs: timestamp('departs', { withTimezone: true }).notNull(),
  arrives: timestamp('arrives', { withTimezone: true }).notNull(),
  km: doublePrecision('km').notNull(),
})

export const wallets = pgTable('wallets', {
  userId: uuid('user_id').primaryKey(),
  balance: integer('balance').notNull().default(0),
})

export const walletEntries = pgTable('wallet_entries', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  userId: uuid('user_id').notNull(),
  time: timestamp('time', { withTimezone: true }).notNull().defaultNow(),
  amount: integer('amount').notNull(),
  kind: text('kind').notNull(),
  ticketId: uuid('ticket_id'),
})

export const gateEvents = pgTable('gate_events', {
  id: uuid('id').notNull(),
  time: timestamp('time', { withTimezone: true }).notNull(),
  ticketId: uuid('ticket_id').notNull(),
  userId: uuid('user_id'),
  stationId: text('station_id').notNull(),
  direction: text('direction').notNull(),
  result: text('result').notNull(),
  reason: text('reason'),
})

export const readings = pgTable(
  'readings',
  {
    time: timestamp('time', { withTimezone: true }).notNull(),
    sourceId: text('source_id').notNull(),
    metric: text('metric').notNull(),
    value: doublePrecision('value').notNull(),
  },
  (table) => [uniqueIndex('readings_time_source_metric').on(table.time, table.sourceId, table.metric)],
)

export const latestReadings = pgTable(
  'latest_readings',
  {
    sourceId: text('source_id').notNull(),
    metric: text('metric').notNull(),
    value: doublePrecision('value').notNull(),
    time: timestamp('time', { withTimezone: true }).notNull(),
  },
  (table) => [primaryKey({ name: 'latest_readings_pkey', columns: [table.sourceId, table.metric] })],
)

export const loginAttempts = pgTable('login_attempts', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  name: text('name').notNull(),
  ip: text('ip').notNull(),
  at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
})

export const auditLog = pgTable('audit_log', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  time: timestamp('time', { withTimezone: true }).notNull().defaultNow(),
  username: text('username').notNull(),
  action: text('action').notNull(),
  target: text('target'),
})

export const schemaMigrations = pgTable('schema_migrations', {
  version: text('version').primaryKey(),
  appliedAt: timestamp('applied_at', { withTimezone: true }).notNull().defaultNow(),
})