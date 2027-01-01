import { closePool } from './client'
import { runSeed } from '../seed'

// demo:reset puts the demo data back; runSeed truncates and re-seeds everything.
runSeed()
  .catch((error: unknown) => {
    console.error('Reset failed:', error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  })
  .finally(() => {
    void closePool()
  })