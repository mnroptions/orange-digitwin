// Makes sure the API bundles exist. If they do not, builds them (needs the dev
// packages); when dist is already there, this is a fast no-op so that start,
// sim and the db commands work after a build without dev packages.
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(fileURLToPath(import.meta.url))

const required = [
  path.join(root, 'dist/server.js'),
  path.join(root, 'dist/db/migrate.js'),
  path.join(root, 'dist/db/seed.js'),
  path.join(root, 'dist/db/reset.js'),
  path.join(root, 'dist/sim/index.js'),
]

const missing = required.filter((file) => !existsSync(file))
if (missing.length === 0) process.exit(0)

try {
  const { build } = await import('esbuild')
  await build({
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
    external: ['hono', '@hono/node-server', '@hono/zod-validator', 'pg', 'drizzle-orm', 'zod'],
    logLevel: 'warning',
  })
} catch {
  console.error('API bundles are missing and cannot be built. Run `npm run build` first.')
  process.exit(1)
}