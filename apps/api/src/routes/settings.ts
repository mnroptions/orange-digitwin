import type { Hono } from 'hono'
import { DEFAULT_SETTINGS } from '@twin/shared'
import { HttpError } from '../http/errors'
import { jsonBody, parseBody } from '../http/validate'
import { recordAudit } from '../http/audit'
import { settingsPatchSchema } from '@twin/shared'
import { requireRole } from '../auth/session'
import type { AppEnv } from '../http/env'
import type { RouteDeps } from './deps'

interface SettingsRow {
  passengers_high: number
  power_high: number
  pm25_high: number
  traffic_high: number
  tickets_per_train: number
}

function settingsJson(row: SettingsRow | undefined): Record<string, number> {
  if (row === undefined) {
    return {
      passengersHigh: DEFAULT_SETTINGS.passengersHigh,
      powerHigh: DEFAULT_SETTINGS.powerHigh,
      pm25High: DEFAULT_SETTINGS.pm25High,
      trafficHigh: DEFAULT_SETTINGS.trafficHigh,
      ticketsPerTrain: DEFAULT_SETTINGS.ticketsPerTrain,
    }
  }
  return {
    passengersHigh: row.passengers_high,
    powerHigh: row.power_high,
    pm25High: row.pm25_high,
    trafficHigh: row.traffic_high,
    ticketsPerTrain: row.tickets_per_train,
  }
}

const SETTINGS_COLUMNS = 'passengers_high, power_high, pm25_high, traffic_high, tickets_per_train'

export function registerSettingRoutes(app: Hono<AppEnv>, deps: RouteDeps): void {
  const { pool } = deps

  app.get('/api/settings', async (c) => {
    const res = await pool.query<SettingsRow>(`SELECT ${SETTINGS_COLUMNS} FROM settings WHERE id = true`)
    return c.json({ settings: settingsJson(res.rows[0]) })
  })

  app.patch('/api/settings', requireRole('operator', 'superadmin'), async (c) => {
    const parsed = parseBody(settingsPatchSchema, await jsonBody(c))
    if (Object.keys(parsed).length === 0) throw new HttpError(400, 'No fields to change')
    const res = await pool.query<SettingsRow>(
      `UPDATE settings SET
         passengers_high = COALESCE($1, passengers_high),
         power_high = COALESCE($2, power_high),
         pm25_high = COALESCE($3, pm25_high),
         traffic_high = COALESCE($4, traffic_high),
         tickets_per_train = COALESCE($5, tickets_per_train),
         updated_at = now()
       WHERE id = true
       RETURNING ${SETTINGS_COLUMNS}`,
      [
        parsed.passengersHigh ?? null,
        parsed.powerHigh ?? null,
        parsed.pm25High ?? null,
        parsed.trafficHigh ?? null,
        parsed.ticketsPerTrain ?? null,
      ],
    )
    await recordAudit(pool, c.get('user').username, 'settings_update', 'settings')
    return c.json({ settings: settingsJson(res.rows[0]) })
  })
}