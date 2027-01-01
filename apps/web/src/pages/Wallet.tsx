import { useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { clsx } from 'clsx'
import { TOP_UP_AMOUNTS } from '@twin/shared'
import { apiFetch, describeError, ENTRY_KIND_LABELS, type ApiWallet } from '../lib/api'
import { Card, PageHeader } from '../components/ui/Card'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Stat } from '../components/ui/Stat'
import { AsyncSection } from '../components/ui/AsyncSection'
import { EmptyState } from '../components/ui/States'
import { formatIndiaDateTime } from '../lib/time'
import { fmtNumber } from '../lib/format'

export function Wallet() {
  const queryClient = useQueryClient()
  const [topUpError, setTopUpError] = useState<string | null>(null)
  const [topUpOk, setTopUpOk] = useState<number | null>(null)

  const walletQ = useQuery({
    queryKey: ['wallet'],
    queryFn: () => apiFetch<ApiWallet>('/api/wallet'),
    refetchInterval: 30_000,
  })

  const topUpMutation = useMutation({
    mutationFn: (amount: number) =>
      apiFetch<{ balance: number }>('/api/wallet/topup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount }),
      }),
    onSuccess: (result, amount) => {
      setTopUpError(null)
      setTopUpOk(amount)
      void queryClient.invalidateQueries({ queryKey: ['wallet'] })
    },
    onError: (error) => setTopUpError(describeError(error)),
  })

  // A ref lock, not just isPending: two clicks in the same tick must not fire two requests.
  const lockRef = useRef(false)

  const topUp = (amount: number): void => {
    if (lockRef.current) return
    lockRef.current = true
    topUpMutation.mutate(amount, {
      onSettled: () => {
        lockRef.current = false
      },
    })
  }

  const pending = topUpMutation.isPending

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Wallet"
        subtitle="Play money for buying tickets: top up and watch every movement."
        actions={<Badge tone="sim" className="uppercase tracking-wide">Simulated money</Badge>}
      />

      <AsyncSection query={walletQ}>
        {(data) => (
          <div className="flex flex-col gap-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Stat label="Balance" value={`₹${fmtNumber(data.balance)}`} note="Available for tickets and offers" />
              <Stat label="Movements" value={fmtNumber(data.entries.length)} note="Every top-up, ticket and refund" />
            </div>

            <Card title="Top up">
              <div className="flex flex-wrap gap-2">
                {TOP_UP_AMOUNTS.map((amount) => (
                  <Button key={amount} size="sm" variant="secondary" disabled={pending} onClick={() => topUp(amount)}>
                    {pending ? 'Adding…' : `+ ₹${amount}`}
                  </Button>
                ))}
              </div>
              {topUpOk !== null && (
                <p role="status" className="mt-2 text-sm text-success">
                  Added ₹{fmtNumber(topUpOk)} to your wallet.
                </p>
              )}
              {topUpError !== null && (
                <p role="alert" className="mt-2 text-sm text-danger">
                  {topUpError}
                </p>
              )}
            </Card>

            <Card title="Where the money went">
              {(() => {
                const totals = new Map<string, number>()
                for (const entry of data.entries) totals.set(entry.kind, (totals.get(entry.kind) ?? 0) + entry.amount)
                const rows = [...totals.entries()].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
                const maxAbs = Math.max(1, ...rows.map(([, amount]) => Math.abs(amount)))
                return (
                  <ul className="flex flex-col gap-2">
                    {rows.map(([kind, amount]) => (
                      <li key={kind} className="flex items-center gap-3 text-sm">
                        <span className="w-24 shrink-0 text-ink-soft">{ENTRY_KIND_LABELS[kind] ?? kind}</span>
                        <div className="h-2 flex-1 rounded-full bg-surface-2">
                          <div
                            className="h-2 rounded-full"
                            style={{
                              width: `${(Math.abs(amount) / maxAbs) * 85}%`,
                              backgroundColor: amount >= 0 ? 'var(--c-success)' : 'var(--c-danger)',
                            }}
                          />
                        </div>
                        <span className={clsx('tnum w-20 text-right font-medium', amount >= 0 ? 'text-success' : 'text-danger')}>
                          {amount >= 0 ? '+' : '−'}₹{fmtNumber(Math.abs(amount))}
                        </span>
                      </li>
                    ))}
                  </ul>
                )
              })()}
            </Card>

            <Card title="Movements">
              {data.entries.length === 0 ? (
                <EmptyState title="No movements yet" text="Top up or buy a ticket and every change shows up here." />
              ) : (
                <ul className="divide-y divide-border">
                  {[...data.entries].reverse().map((entry, i) => (
                    <li key={`${entry.time}-${i}`} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                      <div className="flex min-w-0 flex-col">
                        <span className="font-medium text-ink">{ENTRY_KIND_LABELS[entry.kind] ?? entry.kind}</span>
                        <span className="tnum text-xs text-ink-faint">{formatIndiaDateTime(entry.time)}</span>
                      </div>
                      <span className={`tnum shrink-0 font-medium ${entry.amount >= 0 ? 'text-success' : 'text-danger'}`}>
                        {entry.amount >= 0 ? '+' : '−'}₹{fmtNumber(Math.abs(entry.amount))}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        )}
      </AsyncSection>
    </div>
  )
}