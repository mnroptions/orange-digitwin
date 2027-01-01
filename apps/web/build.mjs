// Builds the web app with Vite into apps/web/dist.
import { build } from 'vite'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(fileURLToPath(import.meta.url))
await build({ root, logLevel: 'info' })