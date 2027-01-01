import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router'
import { isStationId } from '@twin/shared'
import { apiFetch, describeError, type ApiAlert } from '../lib/api'
import { Card, PageHeader } from '../components/ui/Card'
import { Badge } from '../components/ui/Badge'
import { AsyncSection } from '../components/ui/AsyncSection'
import { EmptyState } from '../components/ui/States'
import { Button } from '../components/ui/Button'
import { Meter } from '../components/ui/Meter'
import { MetricIcon } from '../components/ui/MetricIcon'
import { useAuth } from '../auth'
import { formatIndiaDateTime, formatIndiaRelative } from '../lib/time'
import { NOTE_VALUES, fmtNumber, metricLabel, noteLabel, overPercent, type NoteValue } from '../lib/format'

export function Alerts() {
  const alertsQ = useQuery({
    queryKey: ['alerts'],
    queryFn: () => apiFetch<{ alerts: ApiAlert[] }>('/api/alerts'),
    refetchInterval: 15_000,
  })
  const { user } = useAuth()
  const canAck = user !== null && (user.role === 'operator' || user.role === 'superadmin')
  const queryClient = useQueryClient()
  const [noteFor, setNoteFor] = useState<Record<string, NoteValue>>({})
  const [ackErrors, setAckErrors] = useState<Record<string, string>>({})

  const ackMutation = useMutation({
    mutationFn: ({ id, note }: { id: string; note: NoteValue }) =>
      apiFetch<{ alert: ApiAlert }>(`/api/alerts/${id}/ack`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ note }),
      }),
    onSuccess: (_data, variables) => {
      setAckErrors((prev) => {
        const next = { ...prev }
        delete next[variables.id]
        return next
      })
      void queryClient.invalidateQueries({ queryKey: ['alerts'] })
    },
    onError: (err, variables) => {
      setAckErrors((prev) => ({ ...prev, [variables.id]: describeError(err) }))
    },
  })

  const pendingId = ackMutation.isPending ? (ackMutation.variables?.id ?? null) : null

  return (
    <div>
      <PageHeader title="Alerts" subtitle="Threshold breaches across the city. Acknowledge to clear them." />
      <AsyncSection query={alertsQ}>
        {(data) => {
          const open = data.alerts.filter((a) => a.acknowledgedAt === null)
          const acknowledged = data.alerts.filter((a): a is ApiAlert & { acknowledgedAt: string } => a.acknowledgedAt !== null)
          // One chip per metric that currently has an open alert, so the shape of the
          // problem is visible before the list is read.
          const openByMetric = new Map<string, number>()
          for (const a of open) openByMetric.set(a.metric, (openByMetric.get(a.metric) ?? 0) + 1)
          return (
            <div className="flex flex-col gap-4">
              <Card title={`Open alerts (${open.length})`}>
                {open.length === 0 ? (
                  <EmptyState title="No open alerts" text="Every threshold is currently within limits." />
                ) : (
                  <>
                  <div className="mb-3 flex flex-wrap gap-2">
                    {[...openByMetric].map(([metric, count]) => (
                      <span key={metric} className="inline-flex items-center gap-1.5 rounded-full border border-border bg-bg px-2.5 py-1 text-xs text-ink-soft">
                        <MetricIcon metric={metric} className="h-3.5 w-3.5 shrink-0 text-danger" />
                        <span className="tnum font-semibold text-ink">{count}</span>
                        {metricLabel(metric)}
                      </span>
                    ))}
                  </div>
                  {/* Two columns on wide screens so the board uses its width instead
                      of leaving a half-empty row per alert. */}
                  <ul className="flex flex-col gap-2 xl:grid xl:grid-cols-2 xl:gap-3">
                    {open.map((alert) => {
                      const over = overPercent(alert.value, alert.limit)
                      return (
                        <li key={alert.id} className="rounded-xl border border-border bg-bg p-3">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="flex items-center gap-2 font-medium text-ink">
                                <MetricIcon metric={alert.metric} className="h-4 w-4 shrink-0 text-danger" />
                                {isStationId(alert.sourceId) ? (
                                  <Link to={`/stations/${alert.sourceId}`} className="truncate hover:text-accent-text">
                                    {alert.sourceName}
                                  </Link>
                                ) : (
                                  <span className="truncate">{alert.sourceName}</span>
                                )}
                              </p>
                              <p className="mt-0.5 text-sm text-ink-soft">
                                {metricLabel(alert.metric)} <span className="tnum font-medium text-ink">{fmtNumber(alert.value)}</span> · limit{' '}
                                {fmtNumber(alert.limit)} ·{' '}
                                <span title={formatIndiaDateTime(alert.createdAt)}>{formatIndiaRelative(alert.createdAt)}</span>
                              </p>
                            </div>
                            <div className="flex items-center gap-2">
                              {over > 0 && <Badge tone="danger">+{over}% over</Badge>}
                              <Badge tone="danger">Open</Badge>
                            </div>
                          </div>
                          {/* The gauge shows how far past the limit the value is; the tick marks the limit. */}
                          <Meter value={alert.value} limit={alert.limit} className="mt-2 w-full max-w-sm" />
                          {canAck && (
                            <div className="mt-2 flex flex-wrap items-center gap-2">
                              <label className="flex items-center gap-1.5 text-sm text-ink-soft">
                                Note
                                <select
                                  aria-label={`Note for ${alert.sourceName}`}
                                  value={noteFor[alert.id] ?? 'checked'}
                                  onChange={(e) => setNoteFor((prev) => ({ ...prev, [alert.id]: e.target.value as NoteValue }))}
                                  className="h-11 cursor-pointer rounded-lg border border-border-strong bg-surface px-2 text-sm text-ink md:h-9"
                                >
                                  {NOTE_VALUES.map((v) => (
                                    <option key={v} value={v}>
                                      {noteLabel(v)}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <Button
                                size="sm"
                                disabled={pendingId === alert.id}
                                onClick={() => ackMutation.mutate({ id: alert.id, note: noteFor[alert.id] ?? 'checked' })}
                              >
                                {pendingId === alert.id ? 'Acknowledging…' : 'Acknowledge'}
                              </Button>
                            </div>
                          )}
                          {ackErrors[alert.id] !== undefined && (
                            <p role="alert" className="mt-2 text-sm text-danger">
                              {ackErrors[alert.id]}
                            </p>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                  </>
                )}
                {!canAck && open.length > 0 && (
                  <p className="mt-3 text-sm text-ink-soft">Only operators and super admins can acknowledge alerts.</p>
                )}
              </Card>

              <Card title={`Acknowledged (${acknowledged.length})`}>
                {acknowledged.length === 0 ? (
                  <p className="py-2 text-sm text-ink-soft">Nothing acknowledged yet.</p>
                ) : (
                  <ul className="flex flex-col gap-2 xl:grid xl:grid-cols-2 xl:gap-3">
                    {acknowledged.map((alert) => (
                      <li key={alert.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-lg border border-border bg-bg px-3 py-2">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <MetricIcon metric={alert.metric} className="h-4 w-4 shrink-0 text-ink-faint" />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-ink">{alert.sourceName}</p>
                            <p className="text-xs text-ink-soft">
                              {metricLabel(alert.metric)} <span className="tnum">{fmtNumber(alert.value)}</span> · acknowledged{' '}
                              <span title={formatIndiaDateTime(alert.acknowledgedAt)}>{formatIndiaRelative(alert.acknowledgedAt)}</span>
                              {alert.acknowledgedBy !== null ? ` by ${alert.acknowledgedBy}` : ''}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <Meter value={alert.value} limit={alert.limit} className="w-20" />
                          {alert.note !== null && <Badge tone="neutral">{noteLabel(alert.note)}</Badge>}
                          <Badge tone="success">Acknowledged</Badge>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>
          )
        }}
      </AsyncSection>
    </div>
  )
}