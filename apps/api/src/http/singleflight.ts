/**
 * In-flight request coalescing. Concurrent identical requests share one
 * execution of the work; later arrivals wait for the same promise instead of
 * queueing their own copy.
 *
 * The analytics endpoints (/api/flow, /api/revenue) aggregate thousands of
 * rows per request. When 20 users ask for the same window at the same moment,
 * one query serves all of them — on the 2-CPU machine the Speed section of
 * BRIEF.md targets, 20 serialized scans would push the slowest response past
 * the 500 ms budget, while one shared scan keeps every waiter at roughly
 * that single query's latency.
 *
 * Only genuinely simultaneous requests are coalesced: once the promise
 * settles the key is removed, so a later request always runs fresh work.
 */
const inflight = new Map<string, Promise<unknown>>()

export function singleFlight<T>(key: string, run: () => Promise<T>): Promise<T> {
  const existing = inflight.get(key)
  if (existing !== undefined) return existing as Promise<T>
  const promise = run().finally(() => {
    inflight.delete(key)
  })
  inflight.set(key, promise)
  return promise
}