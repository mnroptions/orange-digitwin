import type { Queryable } from '../db/client'

/** Records one row in the audit log (shown by GET /api/admin/audit). */
export async function recordAudit(
  pool: Queryable,
  username: string,
  action: string,
  target: string | null,
): Promise<void> {
  await pool.query(
    `INSERT INTO audit_log (time, username, action, target) VALUES (now(), $1, $2, $3)`,
    [username, action, target],
  )
}