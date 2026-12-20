// node tools/verify_lines.mjs : runs evidence/verify.mjs (public chain, no keys) and writes ../verify_lines.json for scene 7.
// Keeps the real output: the last claims as printed, earlier ones folded into one line, titles cut to fit the terminal.
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
const here = dirname(fileURLToPath(import.meta.url)), repo = join(here, '..', '..', '..')
const out = execFileSync('node', [join(repo, 'evidence', 'verify.mjs')], { encoding: 'utf8' })   // throws if any claim fails
const lines = out.split(/\r?\n/)
const claims = lines.filter((l) => /^( ok |FAIL)/.test(l)), N = claims.length
if (!N || claims.some((l) => l.startsWith('FAIL'))) throw new Error('verify.mjs: not all claims hold')
const KEEP = 11, MAX = 104
const fit = (l) => { const m = l.match(/^(.*?)( \(height \d+\))$/); if (!m || l.length <= MAX) return l; const cut = m[1].slice(0, MAX - m[2].length); return cut.slice(0, cut.lastIndexOf(' ')).replace(/[\s,;:(]+$/, '') + ' …' + m[2] }
const live = lines.find((l) => l.startsWith('live vault ')) || ''
const lm = live.match(/^live vault (me1\w+): (\{.*\})$/); let liveLine = live
if (lm) { const s = JSON.parse(lm[2]); liveLine = `live vault ${lm[1].slice(0, 8)}…${lm[1].slice(-4)}  humans ${s.humans} · committed ${s.committed} umec` }
const res = [` ok  … ${N - KEEP} earlier claims …`, ...claims.slice(-KEEP).map(fit), '', liveLine, '', `all ${N} claims hold · re-checked against the public chain, no keys`]
writeFileSync(join(here, '..', 'verify_lines.json'), JSON.stringify(res))
console.log(N, 'claims →', join(here, '..', 'verify_lines.json'))
