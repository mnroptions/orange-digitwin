/**
 * The LISTEN/NOTIFY channel the simulator notifies on and the API server
 * listens on. Both sides share the name and the payload shape from here.
 */
export const LIVE_CHANNEL = 'twin_events'

/** One alert, as sent on the live channel. */
export interface LiveAlert {
  id: string
  sourceId: string
  metric: string
  value: number
  threshold: number
  createdAt: string
}

/** The JSON payload of a notification on the live channel. */
export interface LiveNotification {
  type: 'alert'
  alert: LiveAlert
}