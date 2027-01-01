import { closePool, getPool } from './client'
import { isSeeded, runSeed } from '../seed'

// The compose `migrate` service runs this on every start: a database that already holds the
// demo data must keep it, so a restart never wipes tickets and balances. Pass --force to
// reseed anyway (npm run demo:reset uses the explicit reset below).
const force = process.argv.includes('--force')

;(async () => {
  if (!force && (await isSeeded())) {
    console.log('Database already seeded, keeping it as it is')
    return
  }
  await runSeed()
})()
  .catch((error: unknown) => {
    console.error('Seed failed:', error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  })
  .finally(() => {
    void closePool()
  })