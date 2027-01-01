import type { Queryable } from '../db/client'
import type { LiveHub } from '../live/hub'

/** What every route group needs from the application. */
export interface RouteDeps {
  pool: Queryable
  cookieSecure: boolean
  trustProxy: boolean
  liveHub: LiveHub
  /** The reset action; replaced in tests to keep them fast. */
  resetRunner: () => Promise<void>
}