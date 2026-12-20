// Real-time capture of the live site via CDP screencast -> JPEG frames with timestamps.
const { chromium } = require('playwright-core'); const fs = require('fs'); const path = require('path')
const OUT = process.argv[2] || 'site_rec'; const SHOT = process.argv[3] || 'a'; fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT)
;(async () => {
  const b = await chromium.launch({ channel: 'chrome' })
  const ctx = await b.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 })
  const p = await ctx.newPage()
  await p.goto('http://127.0.0.1:8771/', { waitUntil: 'networkidle' })
  await p.addStyleTag({ content: `#fakecur{position:fixed;z-index:99999;width:26px;height:26px;border-radius:50%;background:rgba(59,124,246,.35);border:3px solid #3b7cf6;pointer-events:none;transform:translate(-50%,-50%);transition:left .7s cubic-bezier(.4,0,.2,1),top .7s cubic-bezier(.4,0,.2,1),opacity .3s;opacity:0} #fakecur.click{animation:clk .35s} @keyframes clk{50%{transform:translate(-50%,-50%) scale(.6)}} html{scroll-behavior:smooth;zoom:1.6667}` })
  await p.evaluate(() => { const c = document.createElement('div'); c.id = 'fakecur'; c.style.left = '1000px'; c.style.top = '560px'; document.body.appendChild(c) })
  if (SHOT === 'c') await p.evaluate(() => { const el = document.querySelector('#claim'); window.scrollTo({ top: el.getBoundingClientRect().top + scrollY - 20, behavior: 'instant' }) })
  else if (SHOT !== 'a') await p.evaluate(() => { const el = document.querySelector('#gb'); window.scrollTo({ top: el.getBoundingClientRect().top + scrollY - 20, behavior: 'instant' }) })
  await p.waitForTimeout(400)
  const cdp = await ctx.newCDPSession(p); const frames = []
  cdp.on('Page.screencastFrame', async (f) => { const n = frames.length; fs.writeFileSync(path.join(OUT, `${String(n).padStart(5, '0')}.jpg`), Buffer.from(f.data, 'base64')); frames.push(f.metadata.timestamp); cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {}) })
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, everyNthFrame: 1, maxWidth: 1920, maxHeight: 1080 })
  const wait = (ms) => p.waitForTimeout(ms)
  const cursorTo = async (sel) => { const r = await p.locator(sel).first().boundingBox(); await p.evaluate(([x, y]) => { const c = document.getElementById('fakecur'); c.style.opacity = 1; c.style.left = x / 1.6667 + 'px'; c.style.top = y / 1.6667 + 'px' }, [r.x + r.width / 2, r.y + r.height / 2]); await wait(800) }
  const click = async (sel) => { await cursorTo(sel); await p.evaluate(() => { const c = document.getElementById('fakecur'); c.classList.remove('click'); void c.offsetWidth; c.classList.add('click'); setTimeout(() => { c.style.opacity = 0 }, 900) }); await p.locator(sel).first().click(); }
  const scrollTo = async (sel, off = 70, jump = false) => { await p.evaluate(([s, o, j]) => { const el = document.querySelector(s); window.scrollTo({ top: el.getBoundingClientRect().top + scrollY - o, behavior: j ? 'instant' : 'smooth' }) }, [sel, off, jump]); await wait(jump ? 300 : 1100) }
  if (SHOT === 'a') {  // narration 4 (~19 s): live vault, then three checks
    await scrollTo('#live', 20); await wait(2600)
    await p.evaluate(() => window.scrollBy({ top: 150, behavior: 'smooth' })); await wait(2000)
    await scrollTo('#check', 10); await wait(200)
    await scrollTo('#check', 10)
    for (const smp of ['0x277c', 'me1e20', 'me192t']) {
      await click(`button[data-sample^="${smp}"]`); await wait(1500)
      await p.evaluate(() => { const v = document.querySelector('#verdict'); if (v) window.scrollTo({ top: v.getBoundingClientRect().top + scrollY - 150, behavior: 'smooth' }) }); await wait(3000)
    }
  } else if (SHOT === 'c') {  // narration 4c (~19 s): claim on the web (demo wallets only, never the Claim button), then the registry
    const settled = async () => { await p.waitForFunction(() => { const o = document.querySelector('#claimOut'); return o && !/Asking/.test(o.innerText) && o.innerText.trim().length > 40 }, null, { timeout: 15000 }) }
    await scrollTo('#claimForm', 30, true); await wait(500)
    await click('#claimDemoYes'); await wait(150); await click('#claimCheck'); await settled(); await scrollTo('#claimOut', 150); await wait(1600)   // already claimed + the live grant panel
    await scrollTo('#claimForm', 30)   // the demo-wallet focus() scrolls the zoomed page; come back to the buttons smoothly
    await click('#claimDemoNo'); await wait(150); await click('#claimCheck'); await wait(300); await settled(); await scrollTo('#claimOut', 150); await wait(1400)   // refused: no ME ID
    await scrollTo('#registry', 10); await wait(1500)            // three vaults, live balances
    await cursorTo('#regAddr'); await p.locator('#regAddr').fill(''); await p.locator('#regAddr').pressSequentially('me1e20f9ssru0jqfkyjpv2qhfzqkmadds8wd7ddeg', { delay: 18 })
    await click('#regBtn'); await p.waitForSelector('.reg-row', { timeout: 15000 }); await wait(300)
    await p.evaluate(() => window.scrollBy({ top: 380, behavior: 'smooth' })); await wait(2000)
  } else {             // narration 4b (~16 s): guestbook, evidence, integrate
    await wait(3400)
    await scrollTo('#evidence', 10, true); await wait(2400)
    await p.evaluate(() => window.scrollBy({ top: 300 })); await wait(2600)
    await scrollTo('#integrate', 10, true); await wait(1500)
    await click('#tab1'); await wait(2600)
    await click('#tab2'); await wait(2400)
  }
  await cdp.send('Page.stopScreencast'); await b.close()
  fs.writeFileSync(path.join(OUT, 'ts.json'), JSON.stringify(frames)); console.log('frames', frames.length, 'secs', (frames.at(-1) - frames[0]).toFixed(1))
})()
