import pg from 'pg'
import { LIVE_CHANNEL, type LiveNotification } from '@twin/shared'
import { config } from '../config'

/** One connected SSE client. */
export interface LiveSubscriber {
  /** Called for every alert the simulator announces. */
  notify(notification: LiveNotification): void
  /** Ends this subscriber's stream; called by `stop` or when the client leaves. */
  close(): void
}

export interface LiveHub {
  /** Registers a subscriber and starts the LISTEN connection if needed. */
  subscribe(subscriber: LiveSubscriber): () => void
  /** Starts the LISTEN connection; safe to call repeatedly. */
  start(): Promise<void>
  /** Ends every subscriber stream and closes the LISTEN connection. */
  stop(): Promise<void>
}

const RECONNECT_MS = 5000

/**
 * Listens on the `twin_events` channel and forwards every alert the simulator
 * announces to the connected SSE streams.
 */
export function createLiveHub(connectionString: string = config.databaseUrl): LiveHub {
  const subscribers = new Set<LiveSubscriber>()
  let client: pg.Client | null = null
  let starting: Promise<void> | null = null
  let stopped = false
  let reconnectTimer: NodeJS.Timeout | null = null

  function broadcast(notification: LiveNotification): void {
    for (const subscriber of subscribers) {
      try {
        subscriber.notify(notification)
      } catch {
        // A broken subscriber must not break the others.
      }
    }
  }

  function parsePayload(payload: string | null): LiveNotification | null {
    if (payload === null) return null
    try {
      const parsed: unknown = JSON.parse(payload)
      if (
        typeof parsed === 'object' &&
        parsed !== null &&
        (parsed as { type?: unknown }).type === 'alert' &&
        'alert' in parsed
      ) {
        return parsed as LiveNotification
      }
      return null
    } catch {
      return null
    }
  }

  function scheduleReconnect(): void {
    if (stopped || reconnectTimer !== null) return
    client = null
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null
      void start().catch(() => {})
    }, RECONNECT_MS)
    reconnectTimer.unref?.()
  }

  async function connect(): Promise<void> {
    const connection = new pg.Client({ connectionString })
    client = connection
    connection.on('error', (error: Error) => {
      console.error(`Live hub connection error: ${error.message}`)
      scheduleReconnect()
    })
    connection.on('end', () => {
      scheduleReconnect()
    })
    connection.on('notification', (message: pg.Notification) => {
      if (message.channel !== LIVE_CHANNEL) return
      const notification = parsePayload(message.payload ?? null)
      if (notification !== null) broadcast(notification)
    })
    try {
      await connection.connect()
      await connection.query(`LISTEN ${LIVE_CHANNEL}`)
    } catch (error) {
      if (client === connection) client = null
      throw error
    }
  }

  async function start(): Promise<void> {
    if (stopped || client !== null || starting !== null) return
    starting = connect().finally(() => {
      starting = null
    })
    await starting
  }

  async function stop(): Promise<void> {
    stopped = true
    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer)
      reconnectTimer = null
    }
    const all = [...subscribers]
    subscribers.clear()
    for (const subscriber of all) {
      try {
        subscriber.close()
      } catch {
        // ignore
      }
    }
    if (client !== null) {
      const connection = client
      client = null
      await connection.end().catch(() => {})
    }
  }

  return {
    subscribe(subscriber: LiveSubscriber): () => void {
      subscribers.add(subscriber)
      void start().catch(() => {})
      return () => {
        subscribers.delete(subscriber)
      }
    },
    start,
    stop,
  }
}