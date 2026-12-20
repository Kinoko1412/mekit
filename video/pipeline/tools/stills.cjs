// node tools/stills.cjs <scene> <t1,t2,...> <out.png>  : quick look at chosen times, tiled 3 wide
const { chromium } = require('playwright-core'); const fs = require('fs'); const path = require('path')
const STAGE = 'file:///' + path.resolve(__dirname, '..', '..', 'stage.html').replace(/\\/g, '/')
;(async () => {
  const [scene, ts, out] = process.argv.slice(2); const b = await chromium.launch({ channel: 'chrome' })
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 } }); const errs = []; p.on('pageerror', (e) => errs.push(e.message))
  await p.goto(STAGE); const vl = path.join(__dirname, '..', 'verify_lines.json'); await p.evaluate((l) => { window.VERIFY_LINES = l }, JSON.parse(fs.readFileSync(vl, 'utf8')))
  const rd = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', '..', f), 'utf8'))
  await p.evaluate(([e, r]) => { window.EV = e; window.REG = r }, [rd('evidence/testnet.json'), rd('packages/sponsor/deployment.registry.testnet.json')])
  await p.evaluate((n) => window.load(n), scene); const dir = out + '_d'; fs.mkdirSync(dir, { recursive: true })
  let i = 0; for (const t of ts.split(',').map(Number)) { await p.evaluate(([n, t]) => window.seek(n, t), [scene, t]); await p.screenshot({ path: path.join(dir, `${String(i++).padStart(2, '0')}.png`) }) }
  await b.close(); if (errs.length) console.log('ERR', errs); console.log('ok', i)
})()
