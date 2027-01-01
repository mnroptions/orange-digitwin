/** Runtime configuration, read once from the environment. */

function env(name: string, fallback: string): string {
  const value = process.env[name]
  return value === undefined || value === '' ? fallback : value
}

/** Local development: the demo database on this machine. */
const LOCAL_DATABASE_URL = 'postgres://twin:twin@127.0.0.1:5432/twin'

/**
 * Connection string used when DATABASE_URL is empty. Inside the compose network the
 * password arrives through the service environment (POSTGRES_PASSWORD, interpolated from
 * .env by docker compose), so no credential ever has to appear in compose.yaml itself.
 */
function defaultDatabaseUrl(): string {
  const password = process.env.POSTGRES_PASSWORD
  if (password === undefined || password === '') return LOCAL_DATABASE_URL
  const host = process.env.PGHOST ?? 'db'
  const port = process.env.PGPORT ?? '5432'
  const database = process.env.PGDATABASE ?? 'twin'
  return `postgres://twin:${password}@${host}:${port}/${database}`
}

export const config = {
  databaseUrl: env('DATABASE_URL', defaultDatabaseUrl()),
  port: Number.parseInt(env('PORT', '8080'), 10),
  cookieSecure: env('COOKIE_SECURE', 'true') === 'true',
  trustProxy: env('TRUST_PROXY', 'false') === 'true',
  simIntervalMs: Number.parseInt(env('SIM_INTERVAL_MS', '10000'), 10),
}

if (!Number.isFinite(config.port) || config.port <= 0 || config.port > 65535) {
  config.port = 8080
}