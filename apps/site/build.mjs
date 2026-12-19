// Builds the MEkit Sponsor demo site into dist/. Run `npm run build` in packages/me-kit first.
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
const here = dirname(fileURLToPath(import.meta.url))
const out = join(here, 'dist')
// Empty dist/ rather than deleting it, so a dev server running inside it keeps working.
mkdirSync(out, { recursive: true })
for (const f of readdirSync(out)) rmSync(join(out, f), { recursive: true, force: true })
for (const f of ['site.css', 'site.js']) cpSync(join(here, f), join(out, f))
// Cache-bust the CSS/JS so a redeploy is never served stale.
const v = createHash('sha1').update(readFileSync(join(here, 'site.css'))).update(readFileSync(join(here, 'site.js'))).digest('hex').slice(0, 8)
writeFileSync(join(out, 'index.html'), readFileSync(join(here, 'index.html'), 'utf8').replace('./site.css"', `./site.css?v=${v}"`).replace('./site.js"', `./site.js?v=${v}"`))
// Single source of truth for on-chain evidence lives at the repo root.
cpSync(join(here, '../../evidence/testnet.json'), join(out, 'evidence.json'))
cpSync(join(here, '../../packages/me-kit/dist'), join(out, 'lib'), { recursive: true, filter: (p) => !p.endsWith('.d.ts') })
console.log('site built →', out)
