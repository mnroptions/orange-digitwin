import { useRef, useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { RotateCcw, UserPlus } from 'lucide-react'
import type { Role } from '@twin/shared'
import { apiFetch, describeError } from '../lib/api'
import type { ApiAdminUser, ApiAuditEntry } from '../lib/api'
import { useAuth } from '../auth'
import { NoAccess } from '../components/ui/NoAccess'
import { Card, PageHeader } from '../components/ui/Card'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { SelectField } from '../components/ui/Field'
import { AsyncSection } from '../components/ui/AsyncSection'
import { EmptyState } from '../components/ui/States'
import { formatIndiaDateTime } from '../lib/time'

/** Audit log filters: the sign-ins alone bury the actions a super admin looks for. */
const AUDIT_FILTERS = [
  { id: 'all', label: 'All', match: (_action: string): boolean => true },
  { id: 'sign-ins', label: 'Sign-ins', match: (a: string): boolean => a === 'login' || a === 'logout' },
  {
    id: 'changes',
    label: 'Account & settings',
    match: (a: string): boolean => a === 'user_create' || a === 'user_delete' || a === 'settings_update' || a === 'alert_ack',
  },
  { id: 'resets', label: 'Resets', match: (a: string): boolean => a === 'reset' },
]

const ROLE_LABELS: Record<Role, string> = {
  passenger: 'Passenger',
  operator: 'Operator',
  superadmin: 'Super admin',
}

const ROLE_TONE: Record<Role, 'neutral' | 'accent' | 'success'> = {
  passenger: 'neutral',
  operator: 'accent',
  superadmin: 'success',
}

const ACTION_LABELS: Record<string, string> = {
  user_create: 'Created guest account',
  user_delete: 'Deleted guest account',
  reset: 'Reset demo data',
  alert_ack: 'Acknowledged alert',
  settings_update: 'Updated settings',
  login: 'Signed in',
  logout: 'Signed out',
}

/**
 * Tables wider than the phone screen scroll sideways. A plain div cannot be
 * focused, so the region gets a tab stop and a label: keyboard users can reach
 * the part of the table that sits off screen.
 */
function ScrollRegion({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="region" aria-label={label} tabIndex={0} className="overflow-x-auto">
      {children}
    </div>
  )
}

export function Admin() {
  const { user, status } = useAuth()
  const queryClient = useQueryClient()
  const [newUsername, setNewUsername] = useState<string | null>(null)
  const [newPassword, setNewPassword] = useState<string | null>(null)
  const [createRole, setCreateRole] = useState<'passenger' | 'operator'>('passenger')
  const [createError, setCreateError] = useState<string | null>(null)
  const [pendingCreate, setPendingCreate] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<ApiAdminUser | null>(null)
  const [confirmReset, setConfirmReset] = useState(false)
  const [pendingReset, setPendingReset] = useState(false)
  const [resetError, setResetError] = useState<string | null>(null)
  const [resetDone, setResetDone] = useState(false)
  const [auditFilter, setAuditFilter] = useState('all')
  // Synchronous lock so two fast clicks can never start two requests.
  const lockRef = useRef(false)

  const isSuperadmin = user !== null && user.role === 'superadmin'

  const usersQ = useQuery({
    queryKey: ['admin-users'],
    queryFn: () => apiFetch<{ users: ApiAdminUser[] }>('/api/admin/users'),
    enabled: isSuperadmin,
    refetchInterval: 30_000,
  })
  const auditQ = useQuery({
    queryKey: ['admin-audit'],
    queryFn: () => apiFetch<{ entries: ApiAuditEntry[] }>('/api/admin/audit'),
    enabled: isSuperadmin,
    refetchInterval: 30_000,
  })

  const createGuest = (): void => {
    if (lockRef.current || !isSuperadmin) return
    lockRef.current = true
    setPendingCreate(true)
    setCreateError(null)
    setNewPassword(null)
    setNewUsername(null)
    void apiFetch<{ user: ApiAdminUser; password: string }>('/api/admin/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: createRole }),
    })
      .then((res) => {
        setNewUsername(res.user.username)
        setNewPassword(res.password)
        return queryClient.invalidateQueries({ queryKey: ['admin-users'] })
      })
      .catch((err) => setCreateError(describeError(err)))
      .finally(() => {
        lockRef.current = false
        setPendingCreate(false)
      })
  }

  const deleteUser = (target: ApiAdminUser): void => {
    if (lockRef.current) return
    lockRef.current = true
    setConfirmDelete(null)
    setPendingDelete(target.id)
    void apiFetch(`/api/admin/users/${target.id}`, { method: 'DELETE' })
      .then(() => queryClient.invalidateQueries({ queryKey: ['admin-users'] }))
      .catch((err) => setCreateError(describeError(err)))
      .finally(() => {
        lockRef.current = false
        setPendingDelete(null)
      })
  }

  const resetDemoData = (): void => {
    if (lockRef.current || !isSuperadmin) return
    lockRef.current = true
    setConfirmReset(false)
    setPendingReset(true)
    setResetError(null)
    void apiFetch('/api/admin/reset', { method: 'POST' })
      .then(() => {
        setResetDone(true)
        // Reload everything the demo data touches.
        return queryClient.invalidateQueries()
      })
      .catch((err) => setResetError(describeError(err)))
      .finally(() => {
        setPendingReset(false)
        lockRef.current = false
      })
  }

  if (status === 'loading') return null
  if (!isSuperadmin) return <NoAccess />

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Admin"
        subtitle="Accounts, audit log and the demo data reset. Super admin only."
      />

      <Card title="Accounts">
        {newPassword !== null && (
          <div role="status" className="mb-3 rounded-lg border border-warning bg-warning-soft p-3 text-sm">
            <p className="font-medium text-ink">Guest account {newUsername ?? ''} created.</p>
            <p className="mt-1 text-ink-soft">
              Password (shown once, cannot be recovered):{' '}
              <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-ink">{newPassword}</code>
            </p>
            <Button size="sm" variant="ghost" className="mt-1" onClick={() => { setNewPassword(null); setNewUsername(null) }}>
              Dismiss
            </Button>
          </div>
        )}
        <div className="mb-3 flex flex-wrap items-end gap-2">
          <SelectField
            id="admin-role"
            label="New guest role"
            className="w-40"
            value={createRole}
            onChange={(e) => setCreateRole(e.target.value === 'operator' ? 'operator' : 'passenger')}
          >
            <option value="passenger">Passenger</option>
            <option value="operator">Operator</option>
          </SelectField>
          <Button disabled={pendingCreate} onClick={createGuest}>
            <UserPlus size={15} aria-hidden="true" />
            {pendingCreate ? 'Creating…' : 'Create guest'}
          </Button>
        </div>
        {createError !== null && (
          <p role="alert" className="mb-3 text-sm text-danger">
            {createError}
          </p>
        )}
        <AsyncSection query={usersQ}>
          {(data) =>
            data.users.length === 0 ? (
              <EmptyState title="No accounts" text="Create a guest account above." />
            ) : (
              <ScrollRegion label="Guest accounts, scroll sideways to see every column">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-left text-ink-soft">
                      <th scope="col" className="py-1.5 pr-4 font-medium">Username</th>
                      <th scope="col" className="py-1.5 pr-4 font-medium">Role</th>
                      <th scope="col" className="hidden py-1.5 pr-4 font-medium sm:table-cell">Kind</th>
                      <th scope="col" className="py-1.5 font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.users.map((account) => (
                      <tr key={account.id} className="border-b border-border last:border-b-0">
                        <td className="py-1.5 pr-4 text-ink">{account.username}</td>
                        <td className="py-1.5 pr-4">
                          <Badge tone={ROLE_TONE[account.role]}>{ROLE_LABELS[account.role]}</Badge>
                        </td>
                        <td className="hidden py-1.5 pr-4 sm:table-cell">
                          {account.demo ? <Badge tone="sim">Demo</Badge> : <Badge tone="neutral">Guest</Badge>}
                        </td>
                        <td className="py-1.5">
                          {!account.demo ? (
                            confirmDelete?.id === account.id ? (
                              <span className="flex flex-wrap items-center gap-2">
                                <span className="text-ink-soft">Delete {account.username}?</span>
                                <Button size="sm" variant="danger" disabled={pendingDelete === account.id} onClick={() => deleteUser(account)}>
                                  {pendingDelete === account.id ? 'Deleting…' : 'Yes, delete'}
                                </Button>
                                <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(null)}>
                                  Cancel
                                </Button>
                              </span>
                            ) : (
                              <Button size="sm" variant="danger" disabled={pendingDelete !== null} onClick={() => setConfirmDelete(account)}>
                                Delete
                              </Button>
                            )
                          ) : (
                            <span className="text-xs text-ink-faint">Protected</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ScrollRegion>
            )
          }
        </AsyncSection>
      </Card>

      <Card title="Audit log">
        <AsyncSection query={auditQ}>
          {(data) => {
            const filter = AUDIT_FILTERS.find((f) => f.id === auditFilter) ?? AUDIT_FILTERS[0]
            const entries = data.entries.filter((entry) => filter.match(entry.action))
            return (
              <div>
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  {AUDIT_FILTERS.map((f) => (
                    <Button
                      key={f.id}
                      size="sm"
                      variant={auditFilter === f.id ? 'secondary' : 'ghost'}
                      aria-pressed={auditFilter === f.id}
                      onClick={() => setAuditFilter(f.id)}
                    >
                      {f.label} ({data.entries.filter((entry) => f.match(entry.action)).length})
                    </Button>
                  ))}
                </div>
                {entries.length === 0 ? (
                  <EmptyState
                    title={data.entries.length === 0 ? 'No entries' : `No ${filter.label.toLowerCase()} entries yet`}
                    text={data.entries.length === 0 ? 'Actions will be listed here as they happen.' : 'Pick another filter above.'}
                  />
                ) : (
                  <ScrollRegion label="Audit log entries, scroll sideways to see every column">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-border text-left text-ink-soft">
                          <th scope="col" className="py-1.5 pr-4 font-medium">When</th>
                          <th scope="col" className="py-1.5 pr-4 font-medium">Who</th>
                          <th scope="col" className="py-1.5 pr-4 font-medium">Action</th>
                          <th scope="col" className="hidden py-1.5 font-medium lg:table-cell">Target</th>
                        </tr>
                      </thead>
                      <tbody>
                        {entries.map((entry, i) => {
                          // On phones the date and the time stack, so the column never wraps mid-line.
                          const [day, time] = formatIndiaDateTime(entry.time).split(', ')
                          return (
                            <tr key={`${entry.time}-${i}`} className="border-b border-border last:border-b-0">
                              <td className="tnum py-1.5 pr-4 text-ink-soft">
                                <span className="block sm:inline">{day}</span>
                                <span className="hidden sm:inline">, </span>
                                <span className="block sm:inline">{time}</span>
                              </td>
                              <td className="py-1.5 pr-4 text-ink">{entry.username}</td>
                              <td className="py-1.5 pr-4 text-ink">{ACTION_LABELS[entry.action] ?? entry.action}</td>
                              {/* Sign-in targets repeat the Who column, so they read as a dash. */}
                              <td className="hidden py-1.5 text-ink-soft lg:table-cell">
                                {entry.action === 'login' || entry.action === 'logout' ? '—' : entry.target ?? '—'}
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </ScrollRegion>
                )}
              </div>
            )
          }}
        </AsyncSection>
      </Card>

      <Card title="Reset demo data">
        <p className="mb-3 text-sm text-ink-soft">
          Clears all tickets, wallet movements and guest accounts, and reloads the demo data. The simulator restarts with
          fresh data. A reset can only run once per few minutes.
        </p>
        {resetDone && (
          <p role="status" className="mb-3 text-sm text-success">
            Reset started. Fresh data appears in a moment.
          </p>
        )}
        {resetError !== null && (
          <p role="alert" className="mb-3 text-sm text-danger">
            {resetError}
          </p>
        )}
        {confirmReset ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-ink">Reset all demo data?</span>
            <Button size="sm" variant="danger" disabled={pendingReset} onClick={resetDemoData}>
              <RotateCcw size={14} aria-hidden="true" />
              Yes, reset
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirmReset(false)}>
              Cancel
            </Button>
          </div>
        ) : (
          <Button size="sm" variant="danger" onClick={() => setConfirmReset(true)}>
            <RotateCcw size={14} aria-hidden="true" />
            Reset demo data
          </Button>
        )}
      </Card>
    </div>
  )
}