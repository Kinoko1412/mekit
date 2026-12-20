// node render.cjs <scene> <outDir> [fps] [stillsOnly]
const { chromium } = require('playwright-core'); const fs = require('fs'); const path = require('path')
const STAGE = 'file:///' + path.resolve(__dirname, '..', 'stage.html').replace(/\\/g, '/')
;(async () => {
  const [scene, outDir, fps = '30', stills] = process.argv.slice(2)
  fs.mkdirSync(outDir, { recursive: true })
  const b = await chromium.launch({ channel: 'chrome' })
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 })
  await p.goto(STAGE)
  const vl = path.join(__dirname, 'verify_lines.json')
  if (fs.existsSync(vl)) await p.evaluate((l) => { window.VERIFY_LINES = l }, JSON.parse(fs.readFileSync(vl, 'utf8')))
  const rd = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', f), 'utf8'))
  await p.evaluate(([e, r]) => { window.EV = e; window.REG = r }, [rd('evidence/testnet.json'), rd('packages/sponsor/deployment.registry.testnet.json')])
  const dur = await p.evaluate((n) => window.load(n), scene)
  const times = stills ? [0.25, 0.5, 0.75, 0.97].map((f) => f * dur) : Array.from({ length: Math.ceil(dur * fps) }, (_, i) => i / fps)
  let i = 0
  for (const t of times) { await p.evaluate(([n, t]) => window.seek(n, t), [scene, t]); await p.screenshot({ path: path.join(outDir, `f${String(i++).padStart(5, '0')}.${stills ? 'png' : 'jpg'}`), type: stills ? 'png' : 'jpeg', quality: stills ? undefined : 92 }) }
  fs.writeFileSync(path.join(outDir, 'sfx.json'), JSON.stringify(await p.evaluate(() => [...window.SFX.values()])))
  await b.close(); console.log(scene, dur, times.length)
})()
