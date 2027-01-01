// Builds the API bundles with esbuild: server, db commands and the simulator.
import { build } from 'esbuild'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(fileURLToPath(import.meta.url))

const result = await build({
  entryPoints: [
    path.join(root, 'src/server.ts'),
    path.join(root, 'src/db/migrate.ts'),
    path.join(root, 'src/db/seed.ts'),
    path.join(root, 'src/db/reset.ts'),
    path.join(root, 'src/sim/index.ts'),
  ],
  outdir: path.join(root, 'dist'),
  platform: 'node',
  format: 'esm',
  target: 'node20',
  bundle: true,
  sourcemap: true,
  // Dependencies stay external: they are resolved from node_modules at runtime.
  external: ['hono', '@hono/node-server', '@hono/zod-validator', 'pg', 'drizzle-orm', 'zod'],
  logLevel: 'info',
})

if (result.errors.length > 0) process.exit(1)