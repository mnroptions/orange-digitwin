import type { Hono } from 'hono'
import { alertAckSchema, alertStatusSchema } from '@twin/shared'
import { z } from 'zod'
import { HttpError } from '../http/errors'
import { jsonBody, parseBody, parseQuery } from '../http/validate'
import { recordAudit } from '../http/audit'
import { isUuid, requireRole } from '../auth/session'
import type { AppEnv } from '../http/env'
import type { RouteDeps } from './deps'

interface AlertRow {
  id: string
  source_id: string
  source_name: string
  metric: string
  value: number
  threshold: number
  status: string
  note: string | null
  created_at: Date
  acknowledged_at: Date | null
  ack_username: string | null
}

const alertsQuerySchema = z.object({ status: alertStatusSchema.optional() })

function alertJson(row: AlertRow): Record<string, unknown> {
  return {
    id: row.id,
    sourceId: row.source_id,
    sourceName: row.source_name,
    metric: row.metric,
    value: Number(row.value),
    limit: Number(row.threshold),
    createdAt: row.created_at.toISOString(),
    acknowledgedAt: row.acknowledged_at === null ? null : row.acknowledged_at.toISOString(),
    acknowledgedBy: row.ack_username,
    note: row.note,
  }
}

const ALERT_COLUMNS = `a.id, a.source_id, a.metric, a.value, a.threshold, a.status, a.note,
  a.created_at, a.acknowledged_at, u.username AS ack_username,
  COALESCE(st.name, si.name, a.source_id) AS source_name`

const ALERT_JOIN = `FROM alerts a
  LEFT JOIN users u ON u.id = a.acknowledged_by
  LEFT JOIN stations st ON st.id = a.source_id
  LEFT JOIN sites si ON si.id = a.source_id`

export function registerAlertRoutes(app: Hono<AppEnv>, deps: RouteDeps): void {
  const { pool } = deps

  app.get('/api/alerts', async (c) => {
    const q = parseQuery(alertsQuerySchema, c.req.query())
    const res = q.status === undefined
      ? await pool.query<AlertRow>(`SELECT ${ALERT_COLUMNS} ${ALERT_JOIN} ORDER BY a.created_at DESC`)
      : await pool.query<AlertRow>(`SELECT ${ALERT_COLUMNS} ${ALERT_JOIN} WHERE a.status = $1 ORDER BY a.created_at DESC`, [q.status])
    return c.json({ alerts: res.rows.map(alertJson) })
  })

  app.post(
    '/api/alerts/:id/ack',
    requireRole('operator', 'superadmin'),
    async (c) => {
      const id = c.req.param('id') ?? ''
      if (!isUuid(id)) throw new HttpError(400, 'Invalid alert id')
      const parsed = parseBody(alertAckSchema, await jsonBody(c))
      const user = c.get('user')

      const updated = await pool.query<{ id: string }>(
        `UPDATE alerts SET status = 'acknowledged', note = $1, acknowledged_at = now(), acknowledged_by = $2
         WHERE id = $3 AND status = 'open'`,
        [parsed.note ?? null, user.id, id],
      )

      if (updated.rowCount === 0) {
        const existing = await pool.query<{ id: string }>(`SELECT id FROM alerts WHERE id = $1`, [id])
        if (existing.rowCount === 0) throw new HttpError(404, 'Alert not found')
        throw new HttpError(409, 'Alert already acknowledged')
      }

      const res = await pool.query<AlertRow>(`SELECT ${ALERT_COLUMNS} ${ALERT_JOIN} WHERE a.id = $1`, [id])
      await recordAudit(pool, user.username, 'alert_ack', id)
      return c.json({ alert: alertJson(res.rows[0]) })
    },
  )
}