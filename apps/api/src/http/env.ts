import type { Role } from '@twin/shared'

/** The signed-in user of the current request, set by the session middleware. */
export interface SessionUser {
  id: string
  username: string
  role: Role
  demo: boolean
}

/**
 * The Hono environment: node-server passes `{ incoming, outgoing }` as the
 * fetch environment, so the connection address is reachable via `c.env`.
 */
export interface AppEnv {
  Bindings: {
    incoming?: { socket?: { remoteAddress?: string } }
  }
  Variables: {
    user: SessionUser
  }
}