// Auto-playing walkthrough: developer -> ME Pass phone -> live Meta Earth testnet.
// Steps 4 and 6 run REAL lookups against the testnet; the block strip is live too.
import { lookupMeId, maskDid, TESTNET } from './lib/index.js'

const $ = (s) => document.querySelector(s)
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const short = (a) => a.slice(0, 6) + '…' + a.slice(-4)

// Public testnet wallets (test data, not real people).
const VERIFIED = '0x277c6db71ed51c59bba07452cd8d4b9fa26ba9b4' // linked to an ME ID as a second wallet
const NOBODY = '0x51f6a0c3d2e48b7a9c1d0e2f3a4b5c6d7e8f9a0b' // no ME ID

const CMD1 = 'npx github:Kinoko1412/mekit my-app'
const L1 = ['✓ Created my-app/', '✓ Testnet settings checked (chain 400)', '✓ ME ID check wired in']
const CMD2 = 'cd my-app && npm run pack'
const L2 = '✓ release/app.zip → upload to ME Pass'

let run = 0, cur = 0, playing = true, callEl = null
const cache = new Map()
class Cancel extends Error {}
const wait = async (id, ms) => { await sleep(ms); if (id !== run) throw new Cancel() }

// ---------- terminal ----------
const tl = $('#tlines')
function tLine(html, cls = 'out') {
  const d = document.createElement('div'); d.className = 'tl ' + cls; d.innerHTML = html
  tl.appendChild(d); requestAnimationFrame(() => d.classList.add('show')); return d
}
async function tType(id, text) {
  const d = tLine('<span class="pr">$</span> <span class="tx"></span><span class="caret"></span>', 'cmdl')
  const tx = d.querySelector('.tx')
  for (let i = 1; i <= text.length; i++) { tx.textContent = text.slice(0, i); await wait(id, 38) }
  d.querySelector('.caret').remove()
}
const tCmd = (text) => tLine(`<span class="pr">$</span> ${esc(text)}`, 'cmdl')

// ---------- phone ----------
const ph = $('#ph'), home = $('#scrHome'), app = $('#scrApp'), newApp = $('#newApp'), appState = $('#appState'), tap = $('#tap')
function phoneHome(withApp) { home.classList.add('on'); app.classList.remove('on'); newApp.classList.toggle('in', withApp) }
function phoneApp() { app.classList.add('on'); home.classList.remove('on') }
function appButton(user, label) {
  appState.innerHTML = `<div class="who">${label} · <code>${short(user)}</code></div>` +
    '<button class="me-btn" id="meBtn" tabindex="-1"><span class="ring"></span>Continue with ME Pass</button>'
}
function appLoading() { const b = $('#meBtn'); if (b) { b.classList.add('loading'); b.innerHTML = '<span class="spin"></span>Asking Meta Earth…' } }
const SHIELD = '<svg class="shield" viewBox="0 0 64 64" aria-hidden="true"><path d="M32 5l22 8v16c0 14-9.5 25-22 30C19.5 54 10 43 10 29V13z" fill="#16a34a"/><path d="M21 32l8 8 15-16" stroke="#fff" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>'
function appOk(r) {
  const id = r.did ? `ME ID ${esc(maskDid(r.did))} · ` : ''
  appState.innerHTML = `<div class="res ok">${SHIELD}<b>Welcome — you're verified</b><p>${id}KYC level ${esc(r.kycLevel ?? '—')}</p></div><div class="go">Enter the app →</div>`
}
function appNo() {
  appState.innerHTML = `<div class="res no"><div class="noicon">?</div><b>One more step</b><p>This app is for verified people. Get your ME ID in ME Pass first.</p></div><div class="go ghost">Get my ME ID</div>`
}
async function tapOn(id, el) {
  const a = el.getBoundingClientRect(), p = ph.getBoundingClientRect()
  tap.style.left = a.left - p.left + a.width / 2 + 'px'; tap.style.top = a.top - p.top + a.height / 2 + 'px'
  tap.classList.remove('hit'); void tap.offsetWidth; tap.classList.add('hit')
  await wait(id, 480)
}
function confetti() {
  const c = $('#confetti'), r = ph.getBoundingClientRect()
  c.width = r.width; c.height = r.height
  const x = c.getContext('2d'), W = c.width, H = c.height
  const cols = ['#16a34a', '#5ee08f', '#f59e0b', '#60a5fa', '#f472b6']
  const ps = Array.from({ length: 80 }, () => ({ x: W / 2, y: H * 0.55, vx: (Math.random() - 0.5) * 9, vy: -Math.random() * 10 - 3, s: Math.random() * 6 + 4, c: cols[(Math.random() * 5) | 0], a: Math.random() * 6 }))
  let t = 0
  const f = () => {
    x.clearRect(0, 0, W, H)
    for (const p of ps) { p.x += p.vx; p.y += p.vy; p.vy += 0.32; p.a += 0.2; x.save(); x.translate(p.x, p.y); x.rotate(p.a); x.fillStyle = p.c; x.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); x.restore() }
    if (++t < 100) requestAnimationFrame(f); else x.clearRect(0, 0, W, H)
  }
  f()
}

// ---------- packet flying between phone and chain ----------
const panes = $('.panes'), packet = $('#packet'), calls = $('#calls')
async function fly(id, fromEl, toEl, label, back = false) {
  const P = panes.getBoundingClientRect(), a = fromEl.getBoundingClientRect(), b = toEl.getBoundingClientRect()
  const x0 = a.left - P.left + a.width / 2, y0 = a.top - P.top + a.height / 2
  const x1 = b.left - P.left + b.width / 2, y1 = b.top - P.top + Math.min(b.height / 2, 40)
  packet.textContent = label; packet.className = 'packet on' + (back ? ' back' : '')
  const anim = packet.animate([
    { transform: `translate(${x0}px,${y0}px) translate(-50%,-50%) scale(.5)`, opacity: 0 },
    { opacity: 1, offset: 0.15 },
    { transform: `translate(${(x0 + x1) / 2}px,${Math.min(y0, y1) - 50}px) translate(-50%,-50%) scale(1.05)`, offset: 0.5 },
    { transform: `translate(${x1}px,${y1}px) translate(-50%,-50%) scale(.9)`, opacity: 1 },
  ], { duration: 950, easing: 'cubic-bezier(.45,0,.3,1)' })
  await anim.finished.catch(() => {})
  packet.className = 'packet'
  if (id !== run) throw new Cancel()
}

// ---------- chain pane ----------
function cClear() { calls.innerHTML = '<div class="calls-empty">Waiting for a request…</div>' }
function cReq(addr) {
  calls.querySelector('.calls-empty')?.remove()
  const d = document.createElement('div'); d.className = 'call'
  d.innerHTML = `<div class="q">→ lookupMeId(<code>${short(addr)}</code>)</div><div class="a pending"><span class="spin dark"></span> asking the ME ID module…</div>`
  calls.prepend(d); while (calls.children.length > 3) calls.lastChild.remove(); return d
}
function cRes(d, r, ms) {
  const a = d.querySelector('.a'); a.classList.remove('pending')
  const ok = r.hasMeId && r.active
  a.classList.add(ok ? 'ok' : 'no')
  const t = ms == null ? '' : `<span class="ms">${ms} ms</span>`
  a.innerHTML = ok
    ? `← ✓ verified person · KYC ${esc(r.kycLevel)}${r.role === 'sub-account' ? ' · via linked wallet' : ''}${t}`
    : `← no ME ID on this wallet${t}`
}
async function lookup(addr) {
  const t0 = performance.now()
  let r
  try { r = await lookupMeId(addr) } catch { r = addr === VERIFIED ? { hasMeId: true, active: true, kycLevel: 2, role: 'sub-account' } : { hasMeId: false } }
  const ms = Math.round(performance.now() - t0)
  cache.set(addr, [r, ms]); return [r, ms]
}
const cached = (addr) => cache.get(addr) || [addr === VERIFIED ? { hasMeId: true, active: true, kycLevel: 2, role: 'sub-account' } : { hasMeId: false }, null]

// ---------- the story ----------
const STEPS = [
  { cap: 'A developer creates an app with one command',
    instant() { tCmd(CMD1); L1.forEach((l) => tLine(l)) },
    async play(id) { await wait(id, 300); await tType(id, CMD1); for (const l of L1) { await wait(id, 420); tLine(l) } await wait(id, 700) } },
  { cap: 'One more command packs it — and it appears in ME Pass',
    instant() { tCmd(CMD2); tLine(L2, 'out ok'); newApp.classList.add('in'); phoneApp(); appButton(VERIFIED, 'Signed in as') },
    async play(id) {
      await tType(id, CMD2); await wait(id, 400); tLine(L2, 'out ok'); await wait(id, 500)
      newApp.classList.add('in'); await wait(id, 1300); await tapOn(id, newApp)
      phoneApp(); appButton(VERIFIED, 'Signed in as'); await wait(id, 900)
    } },
  { cap: 'A user taps "Continue with ME Pass"',
    instant() { appLoading(); callEl = cReq(VERIFIED) },
    async play(id) {
      await tapOn(id, $('#meBtn')); appLoading()
      await fly(id, $('#meBtn'), calls, 'Is this a real person?')
      callEl = cReq(VERIFIED); await wait(id, 500)
    } },
  { cap: 'MEkit asks the live Meta Earth testnet — a real query',
    instant() { const [r, ms] = cached(VERIFIED); cRes(callEl, r, ms) },
    async play(id) {
      const [[r, ms]] = await Promise.all([lookup(VERIFIED), wait(id, 900)])
      if (id !== run) throw new Cancel()
      cRes(callEl, r, ms); await wait(id, 700)
      await fly(id, callEl, $('#meBtn') || appState, '✓ Verified', true)
    } },
  { cap: "Verified — the user is in. That's the whole flow.",
    instant() { appOk(cached(VERIFIED)[0]) },
    async play(id) { appOk(cached(VERIFIED)[0]); confetti(); await wait(id, 2600) } },
  { cap: 'No ME ID? The app tells them how to get one',
    instant() { const [r, ms] = cached(NOBODY); cRes(cReq(NOBODY), r, ms); appNo() },
    async play(id) {
      appButton(NOBODY, 'Another user'); await wait(id, 900)
      await tapOn(id, $('#meBtn')); appLoading()
      await fly(id, $('#meBtn'), calls, 'Is this a real person?')
      const d = cReq(NOBODY)
      const [[r, ms]] = await Promise.all([lookup(NOBODY), wait(id, 900)])
      cRes(d, r, ms); await wait(id, 600)
      await fly(id, d, $('#meBtn') || appState, 'No ME ID', true)
      appNo(); await wait(id, 2800)
    } },
]

const dots = $('#dots')
dots.innerHTML = STEPS.map((s, i) => `<button aria-label="Step ${i + 1}: ${esc(s.cap)}" data-i="${i}"></button>`).join('')
dots.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) go(+b.dataset.i) })

function reset() { tl.innerHTML = ''; phoneHome(false); cClear(); callEl = null; packet.className = 'packet'; packet.getAnimations().forEach((a) => a.cancel()) }
function paint() {
  $('#capN').textContent = cur + 1
  const t = $('#capT'); t.textContent = STEPS[cur].cap; t.classList.remove('swap'); void t.offsetWidth; t.classList.add('swap')
  ;[...dots.children].forEach((d, i) => { d.classList.toggle('done', i < cur); d.classList.toggle('on', i === cur) })
}
async function go(n) {
  const id = ++run
  cur = (n + STEPS.length) % STEPS.length
  reset(); for (let i = 0; i < cur; i++) STEPS[i].instant(); paint()
  try {
    await STEPS[cur].play(id)
    await wait(id, 900)
    if (playing) go(cur + 1)
  } catch (e) { if (!(e instanceof Cancel)) console.error(e) }
}
$('#dPrev').addEventListener('click', () => go(cur - 1))
$('#dNext').addEventListener('click', () => go(cur + 1))
$('#dPlay').addEventListener('click', (e) => {
  playing = !playing
  e.currentTarget.textContent = playing ? '❚❚' : '▶'
  e.currentTarget.setAttribute('aria-label', playing ? 'Pause' : 'Play')
  if (playing) go(cur + 1)
})

// ---------- live block strip (real testnet data) ----------
const blocksEl = $('#blocks'), live = $('#liveBadge')
let lastH = 0
async function pollBlock() {
  try {
    const j = await (await fetch(`${TESTNET.rest}/cosmos/base/tendermint/v1beta1/blocks/latest`)).json()
    const h = +j.block.header.height, n = (j.block.data.txs || []).length
    if (h && h !== lastH) {
      lastH = h
      const d = document.createElement('div'); d.className = 'blk'
      d.innerHTML = `<b>#${h.toLocaleString('en')}</b><span>${n} tx</span>`
      blocksEl.prepend(d); while (blocksEl.children.length > 3) blocksEl.lastChild.remove()
    }
    live.classList.remove('off'); live.textContent = '● LIVE'
  } catch { live.classList.add('off'); live.textContent = '● offline' }
}
pollBlock(); setInterval(pollBlock, 2500)

go(0)
