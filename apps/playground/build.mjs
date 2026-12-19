// Copies the built @mekit/core into the static site. Run `npm run build` in packages/me-kit first.
import { cpSync, mkdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
const here = dirname(fileURLToPath(import.meta.url))
const out = join(here, 'dist')
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
for (const f of ['index.html', 'style.css', 'app.js', 'demo.css', 'demo.js']) cpSync(join(here, f), join(out, f))
cpSync(join(here, '../../packages/me-kit/dist'), join(out, 'lib'), { recursive: true, filter: (p) => !p.endsWith('.d.ts') })
console.log('playground built →', out)
