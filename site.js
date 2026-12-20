// MEkit Sponsor demo site. Reads public ME testnet data; the only write is the Claim button,
// which asks the hosted relayer to call the vault's Sponsor (the contract decides eligibility).

// ---------- settings (single place to change) ----------
const RELAYER_URL = 'https://relay.xn--hp1a.tw' // never shown on the page
const VAULT_A = 'me1kme5lzadka7esf3x6td3p3hqr6dh45efl534h7je6g9d3thslens2cxm30' // the vault the relayer sponsors through
const REGISTRY = 'me1wwtnj3383z8ea8yjjfrjenmakuklew9xyfg0d2yv485u0a8d720qxgqrzg'

import { addressKind, evmToMe, explorer } from './lib/index.js'

const REST = 'https://beta-hub-1317.explorer-testnet.me'
// Fallback only: the live vault address is read from evidence.json (copied from evidence/testnet.json at build).
let VAULT = 'me16w597rcqxvdwmgqry8npvy2jxctuu6p5puw7xjtzsz5792fd7kpsh0ex3s'
const UMEC = 100_000_000
const MIN_FEE = 10_000 // ME Hub's minimum fee per transaction, in umec

const $ = (s) => document.querySelector(s)
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const short = (a, n = 6) => (a && a.length > 2 * n + 1 ? a.slice(0, n) + '…' + a.slice(-4) : a)
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
const pace = (ms) => (reduced ? Promise.resolve() : sleep(ms))

function mec(umec, max = 4) {
  const n = Number(umec) / UMEC
  return n.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: max })
}
function ago(iso) {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000))
  if (s < 60) return `${s}s ago`
  if (s < 3600) return `${Math.round(s / 60)}m ago`
  if (s < 86400) return `${Math.round(s / 3600)}h ago`
  return `${Math.round(s / 86400)}d ago`
}
function duration(secs) {
  const d = secs / 86400
  if (Number.isInteger(d)) return `${d} day${d === 1 ? '' : 's'}`
  return `${Math.round(secs / 3600)} hours`
}

// ---------- chain access ----------
async function get(path, { timeout = 9000 } = {}) {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), timeout)
  try {
    return await fetch(REST + path, { signal: ctl.signal })
  } finally { clearTimeout(t) }
}
async function getJson(path) {
  const r = await get(path)
  if (!r.ok) { const e = new Error(`HTTP ${r.status}`); e.status = r.status; throw e }
  return r.json()
}
// URL-safe base64: the REST gateway rejects '/' (and %2F) in the path but accepts '-' and '_'.
const b64url = (obj) => btoa(JSON.stringify(obj)).replace(/\+/g, '-').replace(/\//g, '_')
async function smartAt(contract, query) {
  const j = await getJson(`/cosmwasm/wasm/v1/contract/${contract}/smart/${b64url(query)}`)
  return j.data
}
const smart = (query) => smartAt(VAULT, query)

// ============ HERO FLOW ============
const CAPS = [
  'A new user arrives with 0 MEC. They can\'t pay for anything yet.',
  'The vault contract reads their ME ID on chain: active, verified, never sponsored.',
  'The contract issues a fee grant from itself: 0.002 MEC, 7 days, contract calls only.',
  'Their first transaction goes through. The vault paid the fee; the user paid 0 MEC.',
]
function initFlow() {
  const flow = $('#flow'), nodes = [...flow.querySelectorAll('.node')], token = $('#token'), fill = $('#trackFill'), cap = $('#flowCap')
  const vertical = () => matchMedia('(max-width: 760px)').matches
  function place(i) {
    const f = flow.getBoundingClientRect(), ic = nodes[i].querySelector('.ic').getBoundingClientRect()
    // the coin sits on the icon's top-right corner, like a badge
    token.style.left = ic.right - f.left - 4 + 'px'
    token.style.top = ic.top - f.top + 4 + 'px'
  }
  function show(i) {
    nodes.forEach((n, k) => n.classList.toggle('on', k <= i))
    const pct = (i / 3) * 100
    if (vertical()) { fill.style.width = ''; fill.style.setProperty('--h', pct + '%') } else fill.style.width = pct + '%'
    cap.textContent = CAPS[i]; cap.classList.remove('swap'); void cap.offsetWidth; cap.classList.add('swap')
    // The coin is the vault's MEC: it appears with the grant and is spent on the first tx.
    token.classList.toggle('hide', i < 2)
    token.classList.remove('paid')
    if (i >= 2) place(i)
    clearTimeout(show.t)
    if (i === 3 && !reduced) show.t = setTimeout(() => token.classList.add('paid'), 1300)
  }
  if (reduced) { show(3); cap.textContent = 'New wallet → ME ID check → fee grant → first transaction paid by the vault.'; return }
  let i = 0
  show(0)
  setInterval(() => { i = (i + 1) % 5; if (i === 4) { nodes.forEach((n) => n.classList.remove('on')); token.classList.add('hide'); fill.style.width = '0%'; fill.style.setProperty('--h', '0%'); return } show(i) }, 2400)
  addEventListener('resize', () => { const on = nodes.filter((n) => n.classList.contains('on')).length - 1; if (on >= 2) place(on) })
}

// ============ LIVE VAULT ============
const live = { config: null, stats: null, balance: null, fails: 0, loaded: false, blocks: [] }
const POLL = 6000

function setText(id, html, flashIt = true) {
  const el = document.getElementById(id)
  if (!el) return
  el.classList.remove('skel')
  if (el.innerHTML === html) return
  el.innerHTML = html
  if (flashIt && live.loaded && !reduced) { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash') }
}
function countTo(el, target, dec = 4) {
  const from = Number(el.dataset.v || 0)
  el.dataset.v = target
  el.classList.remove('skel')
  if (reduced || from === target) { el.textContent = target.toFixed(dec); return }
  const t0 = performance.now(), d = 1100
  const step = (t) => {
    const k = Math.min(1, (t - t0) / d), e = 1 - Math.pow(1 - k, 3)
    el.textContent = (from + (target - from) * e).toFixed(dec)
    if (k < 1) requestAnimationFrame(step)
  }
  requestAnimationFrame(step)
}
function renderLive() {
  const { config: c, stats: s, balance: b } = live
  const committed = Number(s?.committed || 0)
  const avail = b != null ? Math.max(0, Number(b) - committed) : null
  if (b != null) {
    countTo($('#vBal'), Number(b) / UMEC)
    if (c) {
      const runway = Math.floor(avail / Number(c.per_human))
      $('#vRunwayFoot').innerHTML = runway > 0
        ? `<b>${mec(avail)} MEC</b> available · enough for <b>${runway.toLocaleString('en-US')}</b> more humans`
        : '<b>Nothing available</b> · new grants pause until the app tops it up with <code>Fund</code>'
      $('#vGauge').style.width = (Number(b) > 0 ? Math.max(3, (avail / Number(b)) * 100) : 0) + '%'
    }
  }
  if (c) {
    const per = Number(c.per_human)
    setText('vPer', `${mec(per, 6)}<span class="unit">MEC</span>`)
    setText('vPerFoot', `≈ ${Math.floor(per / MIN_FEE)} contract calls at the 10,000 umec min fee`, false)
    setText('vSecs', duration(c.grant_secs))
    setText('vMsgs', c.allowed_messages.map((m) => esc(m.split('.').pop())).join('<br>'))
    setText('vKyc', `min KYC level ${esc(c.min_kyc_level)} · one grant per ME ID`, false)
    const empty = avail != null && avail < Number(c.per_human)
    setText('vStatus', c.paused ? '<span class="pill-st"><span class="dot off"></span>Paused</span>'
      : empty ? '<span class="pill-st"><span class="dot off"></span>Out of budget</span>'
      : '<span class="pill-st"><span class="dot"></span>Open</span>')
    const nr = (c.relayers || []).length
    setText('vApp', `“${esc(c.app_name)}” · ${nr} approved relayer${nr === 1 ? '' : 's'} + admin`, false)
  }
  if (s) {
    setText('vHumans', `${s.humans}`)
    setText('vCommitted', `${mec(committed, 6)}<span class="unit">MEC</span>`)
    setText('vCommittedFoot', `the admin can't withdraw this · ${mec(s.granted_total, 6)} MEC granted in total`, false)
    const parts = [`${s.via_sub_account} via sub-account`]
    for (const k of ['pruned', 'expired', 'revoked']) if (Number(s[k])) parts.push(`${s[k]} ${k}`)
    setText('vHumansFoot', parts.join(' · '), false)
  }
}
function syncRing(dur) {
  const p = $('#syncProg')
  p.style.setProperty('--dur', dur + 'ms')
  p.classList.remove('run'); void p.getBoundingClientRect(); p.classList.add('run')
}
let lastOk = 0
function syncLabel() {
  const err = $('#liveErr')
  if (!lastOk) { $('#syncTxt').textContent = live.fails ? 'not connected yet' : 'connecting…'; return }
  const s = Math.round((Date.now() - lastOk) / 1000)
  $('#syncTxt').textContent = s < 2 ? 'updated just now' : `updated ${s}s ago`
  err.hidden = live.fails === 0
}
async function pollVault() {
  let ok = true
  try {
    const needConfig = !live.config || Math.random() < 0.2
    const [cfg, stats, bal] = await Promise.all([
      needConfig ? smart({ config: {} }) : Promise.resolve(live.config),
      smart({ stats: {} }),
      getJson(`/cosmos/bank/v1beta1/balances/${VAULT}`),
    ])
    live.config = cfg; live.stats = stats
    live.balance = (bal.balances || []).find((x) => x.denom === 'umec')?.amount ?? '0'
    renderLive()
    live.loaded = true; live.fails = 0; lastOk = Date.now()
  } catch (e) {
    ok = false; live.fails++
    showLiveError()
  }
  syncLabel()
  const next = ok ? POLL : Math.min(30000, 5000 * live.fails)
  syncRing(next)
  clearTimeout(pollVault.t); pollVault.t = setTimeout(pollVault, next)
}
function showLiveError() {
  const err = $('#liveErr')
  const wait = Math.min(30, 5 * live.fails)
  err.innerHTML = `<span class="dot off"></span><span>ME testnet isn't answering right now. ${live.loaded ? 'Showing the last values we saw.' : 'We\'ll keep trying.'} Retrying in ${wait}s.</span><button type="button" id="retryNow">Retry now</button>`
  err.hidden = false
  $('#retryNow').onclick = () => { err.querySelector('span:nth-child(2)').textContent = 'Retrying…'; pollVault(); pollBlocks() }
  if (!live.loaded) for (const id of ['vHumans', 'vCommitted', 'vPer', 'vSecs', 'vMsgs', 'vStatus']) { const el = document.getElementById(id); if (el.textContent === '…') { el.textContent = '—' } }
  $('#heroBlock .dot').classList.add('off')
}

let blockFails = 0
async function pollBlocks() {
  try {
    const j = await getJson('/cosmos/base/tendermint/v1beta1/blocks/latest')
    const h = Number(j.block.header.height), time = j.block.header.time
    blockFails = 0
    document.querySelectorAll('#heroBlock .dot, .cb-label .dot').forEach((d) => d.classList.remove('off'))
    $('#heroHeight').textContent = '#' + h.toLocaleString('en-US')
    if (!live.blocks.length || live.blocks[0].h !== h) {
      live.blocks.unshift({ h, time })
      live.blocks = live.blocks.slice(0, 8)
      const box = $('#blocks')
      const el = document.createElement('div')
      el.className = 'blk'
      el.innerHTML = `#${h.toLocaleString('en-US')}<span data-t="${esc(time)}">${ago(time)}</span>`
      box.prepend(el)
      while (box.children.length > 8) box.lastChild.remove()
    }
  } catch {
    blockFails++
    $('#heroHeight').textContent = 'reconnecting…'
    document.querySelectorAll('#heroBlock .dot, .cb-label .dot').forEach((d) => d.classList.add('off'))
  }
  setTimeout(pollBlocks, blockFails ? Math.min(30000, 4000 * blockFails) : 3000)
}
setInterval(() => {
  document.querySelectorAll('#blocks span[data-t]').forEach((s) => (s.textContent = ago(s.dataset.t)))
  syncLabel()
}, 1000)

// ============ CHECK A WALLET ============
const VERDICTS = {
  ok: { tone: 'green', k: 'Eligible', h: 'The vault would sponsor this wallet', body: (r) => `A verified human${r.via_sub_account ? ', reached through their linked sub-account' : ''}, and this ME ID has never been sponsored by this vault.`,
    next: (r) => `Call <code>Sponsor</code> through the app's relayer. The wallet gets a fee grant of ${mec(r.per_human, 6)} MEC (about ${Math.floor(Number(r.per_human) / MIN_FEE)} contract calls) for 7 days, and its first transactions cost the user nothing.` },
  already_sponsored: { tone: 'amber', k: 'Already sponsored', h: 'This human already got their grant', body: () => 'This vault has already sponsored this ME ID, from this wallet or another one. One grant per human: switching wallets does not get a second one.',
    next: () => 'If the grant is still live, keep sending transactions with <code>fee_granter</code> = vault. Once it is used up or expired, the user pays their own fees (for example with MEC from the faucet).' },
  revoked: { tone: 'red', k: 'Revoked', h: 'This ME ID\'s grant was revoked', body: () => 'The app\'s admin revoked this ME ID\'s grant. A revoked ME ID is never sponsored again by this vault.',
    next: () => 'Do not offer sponsorship. The user can still use the app with their own MEC.' },
  no_me_id: { tone: 'amber', k: 'No ME ID', h: 'No ME ID behind this wallet', body: () => 'This wallet is not an ME ID main account, and it is not the bound sub-account of one either. The contract only sponsors verified humans.',
    next: () => 'Show a friendly "Get verified in ME Pass" step. Once the user has an ME ID (and links this wallet), check again.' },
  not_linked: { tone: 'red', k: 'Not linked', h: 'Wallet isn\'t bound to that ME ID', body: () => 'A main account was given, but this wallet is not that ME ID\'s main account or its bound sub-account. The contract checks the binding on chain, so it can\'t be borrowed.',
    next: () => 'Refuse. If the user really owns both, they can bind the wallet in ME Pass first.' },
  inactive: { tone: 'red', k: 'Inactive ME ID', h: 'This ME ID is not active', body: () => 'The ME ID exists but is not active on chain, so the contract will not sponsor it. If it was sponsored before, anyone can now call Prune to cut the grant.',
    next: () => 'Refuse, and point the user to ME Pass to check their ME ID status.' },
  kyc_too_low: { tone: 'amber', k: 'Verification too low', h: 'Verification level is below this vault\'s minimum', body: (r) => `The ME ID is at KYC level ${esc(r.kyc_level ?? '?')}, below the minimum this app set.`,
    next: () => 'Ask the user to complete a higher verification level in ME Pass, then check again.' },
  paused: { tone: 'amber', k: 'Vault paused', h: 'The app has paused sponsoring', body: () => 'The vault\'s admin has paused new grants. Existing grants keep working until they expire.',
    next: () => 'Show the regular "add MEC" path for now.' },
  unavailable: { tone: 'amber', k: 'Try again', h: 'The chain couldn\'t answer the ME ID lookup', body: () => 'The contract could not read this ME ID just now, so it refused rather than guess. A failed lookup is never treated as "no ME ID" or "eligible".',
    next: () => 'Retry in a moment. Nothing was spent.' },
  vault_empty: { tone: 'amber', k: 'Out of budget', h: 'The vault can\'t cover another grant', body: () => 'The wallet may be eligible, but the vault\'s balance is below one grant.',
    next: () => 'The app tops up the vault with <code>Fund</code>; anyone can add MEC.' },
}
const ICONS = {
  green: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  amber: '<svg viewBox="0 0 24 24"><path d="M12 7v6M12 17h.01"/></svg>',
  red: '<svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7L7 17"/></svg>',
}

const pipe = $('#pipe')
function step(name, state, html) {
  const li = pipe.querySelector(`[data-s="${name}"]`)
  li.className = state
  if (html != null) li.querySelector('.pd').innerHTML = html
}
function resetPipe() {
  pipe.hidden = false
  pipe.querySelectorAll('li').forEach((li) => { li.className = ''; li.querySelector('.pd').textContent = '' })
}
function verdictCard({ tone, k, h, body, next, facts = [], extra = '', reason = '' }) {
  return `<div class="vcard ${tone}">
    <div class="vhead"><div class="vicon">${ICONS[tone]}</div><div><span class="vk">${esc(k)}</span><h3>${esc(h)}</h3></div></div>
    <p class="vbody">${body}</p>
    ${facts.length ? `<div class="facts">${facts.map(([a, b]) => `<div class="fact"><span>${esc(a)}</span><b>${b}</b></div>`).join('')}</div>` : ''}
    ${extra}
    ${next ? `<div class="next"><span class="arrow">→</span><div><b>What the app would do next</b>${next}</div></div>` : ''}
    ${reason}
  </div>`
}

function parseAllowance(a) {
  // Shapes: AllowedMsgAllowance{allowance: BasicAllowance{spend_limit, expiration}, allowed_messages}
  const out = { msgs: [], limit: null, exp: null }
  let x = a?.allowance || a
  for (let i = 0; i < 4 && x; i++) {
    if (x.allowed_messages) out.msgs = x.allowed_messages
    if (x.spend_limit) out.limit = (x.spend_limit.find((c) => c.denom === 'umec') || x.spend_limit[0])?.amount ?? null
    if (x.expiration) out.exp = x.expiration
    x = x.allowance
  }
  return out
}

let checkRun = 0
async function runCheck(raw) {
  const id = ++checkRun
  const input = raw.trim()
  const out = $('#verdict'), btn = $('#checkBtn')
  $('#checkEmpty').hidden = true
  $('#checkOut').classList.remove('idle')
  resetPipe(); out.innerHTML = ''
  btn.disabled = true
  try {
    // 1. address
    step('addr', 'run')
    await pace(350)
    const kind = input ? addressKind(input) : 'invalid'
    if (kind === 'invalid') {
      step('addr', 'fail', input ? `<code>${esc(short(input, 12))}</code> is not an me1… or 0x… address` : 'Nothing to check')
      for (const s of ['vault', 'link', 'grant']) step(s, 'skipped', 'skipped')
      out.innerHTML = verdictCard({ tone: 'red', k: 'Not an address', h: 'That doesn\'t look like a wallet address',
        body: 'Paste an ME address (starts with <code>me1</code>, 42 characters) or an EVM address (<code>0x</code> + 40 hex characters). Nothing was sent to the chain.',
        next: '' })
      return
    }
    const user = kind === 'evm' ? evmToMe(input) : input
    step('addr', 'done', kind === 'evm' ? `0x wallet → same key as <code>${esc(short(user, 8))}</code>` : `ME address <code>${esc(short(user, 8))}</code>`)

    // 2. who owns it: the ME ID main account itself, or ME's one bound sub-account?
    step('link', 'run')
    await pace(300)
    let main = null
    const first = await smart({ check: { user, main: null } })
    if (id !== checkRun) return
    if (first.code === 'no_me_id') {
      let info = null
      try {
        const res = await get(`/metaearth/kyc/QuerySubAccountDidResponse?sub_account=${user}`)
        if (res.ok) { const j = await res.json(); info = j.info || null }
      } catch { /* treated as "not a sub-account" below */ }
      if (id !== checkRun) return
      if (info?.address) { main = info.address; step('link', 'done', `Bound sub-account of ME ID main account <code>${esc(short(main, 8))}</code>`) }
      else step('link', 'skipped', 'Not an ME ID main account, and not a bound sub-account')
    } else {
      step('link', 'done', 'This wallet is the ME ID main account')
    }

    // 3. the contract decides
    step('vault', 'run')
    await pace(300)
    const r = main ? await smart({ check: { user, main } }) : first
    if (id !== checkRun) return
    step('vault', r.eligible ? 'done' : 'fail', `<code>check</code> → <b class="code">${esc(r.code)}</b>`)

    // 4. live grant
    step('grant', 'run')
    await pace(300)
    let allowance = null, grant = null
    try { grant = await smart({ grant: { user } }) } catch { grant = null }
    if (grant) {
      try {
        const res = await get(`/cosmos/feegrant/v1beta1/allowance/${VAULT}/${user}`)
        if (res.ok) allowance = (await res.json()).allowance || null
      } catch { /* none */ }
    }
    if (id !== checkRun) return
    const gs = grant?.status || (grant?.revoked ? 'revoked' : grant ? 'active' : null)
    step('grant', allowance ? 'done' : 'skipped', allowance ? `Live fee grant on chain${gs ? ` (${esc(gs)})` : ''}`
      : grant ? `Grant on record: ${esc(gs)}; no live allowance (used up, expired or cut)` : 'No grant from this vault yet')

    // verdict
    const v = VERDICTS[r.code] || { tone: r.eligible ? 'green' : 'amber', k: r.code, h: r.eligible ? 'Eligible' : 'Not eligible', body: () => esc(r.reason), next: () => '' }
    const facts = [
      ['ME ID', r.me_id ? esc(r.me_id) : '—'],
      ['KYC level', r.kyc_level != null ? esc(r.kyc_level) : '—'],
      ['Wallet role', r.me_id ? (r.via_sub_account ? 'sub-account' : 'main account') : '—'],
      ['Budget', `${mec(r.per_human, 6)} MEC`],
    ]
    let extra = ''
    if (allowance) {
      const a = parseAllowance(allowance)
      extra = `<div class="allow"><b>Live fee grant on chain</b> · paid from the vault
        ${a.limit != null ? `<div class="row"><span>remaining</span>${mec(a.limit, 6)} MEC</div>` : ''}
        ${a.exp ? `<div class="row"><span>expires</span>${esc(new Date(a.exp).toUTCString().replace(' GMT', ' UTC'))}</div>` : ''}
        ${a.msgs.length ? `<div class="row"><span>allowed</span>${a.msgs.map((m) => esc(m.split('.').pop())).join(', ')}</div>` : ''}
      </div>`
    }
    out.innerHTML = verdictCard({ ...v, body: v.body(r), next: v.next(r), facts, extra,
      reason: `<p class="reason">Contract said: <code>${esc(r.reason)}</code> · <a href="${explorer.account(user)}" target="_blank" rel="noopener">wallet in explorer ↗</a></p>` })
  } catch (e) {
    if (id !== checkRun) return
    pipe.querySelectorAll('li.run').forEach((li) => { li.className = 'fail'; li.querySelector('.pd').textContent = 'No answer from the chain' })
    out.innerHTML = verdictCard({ tone: 'amber', k: 'Chain busy', h: 'ME testnet didn\'t answer',
      body: 'The public testnet node is slow or down right now. Nothing is wrong with the address.',
      next: '', extra: '<button class="btn retry" type="button" id="checkRetry">Try again</button>' })
    $('#checkRetry').onclick = () => runCheck(raw)
  } finally {
    if (id === checkRun) btn.disabled = false
  }
}
function initCheck() {
  $('#checkOut').classList.add('idle')
  $('#checkForm').addEventListener('submit', (e) => { e.preventDefault(); runCheck($('#addr').value) })
  document.querySelectorAll('[data-sample]').forEach((b) => b.addEventListener('click', () => { $('#addr').value = b.dataset.sample; runCheck(b.dataset.sample) }))
}

// ============ INTEGRATE TABS ============
function initTabs() {
  const tabs = [...document.querySelectorAll('[role="tab"]')]
  const select = (t) => {
    tabs.forEach((x) => { const on = x === t; x.setAttribute('aria-selected', on); x.tabIndex = on ? 0 : -1; document.getElementById(x.getAttribute('aria-controls')).hidden = !on })
    $('#copyBtn').textContent = 'Copy'
  }
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => select(t))
    t.addEventListener('keydown', (e) => {
      const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
      if (d) { const n = tabs[(i + d + tabs.length) % tabs.length]; select(n); n.focus() }
    })
  })
  $('#copyBtn').addEventListener('click', async () => {
    const panel = document.querySelector('.code:not([hidden]) pre')
    try { await navigator.clipboard.writeText(panel.innerText); $('#copyBtn').textContent = 'Copied ✓' } catch { $('#copyBtn').textContent = 'Select & copy' }
  })
}

// ============ EVIDENCE ============
// Plain-language notes for known rows; rows without one show their title only.
const PLAIN = {
  // exact ids first
  'v1-sponsor': 'The vault followed a linked sub-account to its ME ID (active, KYC level 2) and issued a capped fee grant from itself. A second claim for the same ME ID was then refused.',
  'v1-revoke': 'The admin cut the test grant. The contract itself sent the revoke.',
  'v1-withdraw': 'The test vault was retired and its deposit moved on.',
  'v1-fund': 'First deposit, used for the smoke test.',
  'gb-upload': 'A tiny demo contract, so the sponsored first transaction has something real to call.',
  // then by step name, whatever the vault version
  'fund': 'This deposit is what pays new users\' fees. No server key holds it.',
  'instantiate': 'Rules fixed at creation: 0.002 MEC per human, 7-day grants, contract calls only.',
  'withdraw': 'This vault was retired; its deposit moved to the next version.',
  'refuse-no-me-id': 'Someone asked the vault to sponsor a wallet with no ME ID. The contract said no, on chain.',
  'refuse-not-linked': 'The caller claimed a verified ME ID, but this wallet isn\'t bound to it. The contract checked and said no.',
  'sponsor': 'A verified newcomer is checked by the contract and gets a capped, 7-day fee grant.',
  'first-tx': 'A wallet with 0 spendable MEC sends a contract call with fee_granter = vault. The chain records the fee as spent from the vault; nothing from the user.',
  'refuse-again': 'The same ME ID tries again, even from another wallet. One grant per human, so the contract refuses.',
}
const plainFor = (id = '') => PLAIN[id] || PLAIN[id.replace(/^v\d+-/, '')] || ''
const PLACEHOLDER = { id: 'pending-first-user-tx', title: 'Coming: first user transaction paid by the vault', expect: 'pending',
  desc: 'A brand-new wallet with 0 MEC sends a contract call with fee_granter = vault. The fee comes out of the vault, not the user.' }

function refusalReason(log) {
  if (!log) return ''
  const m = String(log).match(/message index: \d+: (.*?)(?:: execute wasm contract failed.*)?$/s)
  return (m ? m[1] : log).replace(/\bme1[0-9a-z]{38,}\b/g, (a) => short(a, 8)).slice(0, 180)
}
let evidenceFile = null
async function fetchEvidence() {
  if (!evidenceFile) evidenceFile = fetch('./evidence.json', { cache: 'no-cache' }).then((r) => r.json())
  return evidenceFile
}
async function loadEvidence() {
  const box = $('#evidenceList')
  let data
  try {
    data = await fetchEvidence()
  } catch {
    evidenceFile = null
    box.innerHTML = '<p class="muted">Couldn\'t load the evidence list. <button class="pill" type="button" id="evRetry">Retry</button></p>'
    $('#evRetry').onclick = loadEvidence
    return
  }
  const all = data.rows || []
  const isPending = (r) => r.expect === 'pending' || !r.tx
  const verOf = (r) => Number((r.id || '').match(/^v(\d+)-/)?.[1] || 0)
  const current = Math.max(0, ...all.map(verOf))
  // Coming steps first (in story order), then the live vault + demo app, then older versions folded away.
  const pending = all.filter(isPending)
  if (!pending.length && !all.some((r) => r.feeGranter)) pending.push(PLACEHOLDER)
  const done = all.filter((r) => !isPending(r)).reverse()
  const liveRows = done.filter((r) => !verOf(r) || verOf(r) === current)
  const oldRows = done.filter((r) => verOf(r) && verOf(r) !== current)
  const rows = [...pending, ...liveRows, ...oldRows]

  const rowHtml = (row, i) => {
    const ver = (row.id || '').match(/^(v\d+)-/)?.[1]
    const kind = row.expect === 'refused' ? 'refused' : isPending(row) ? 'pending' : 'ok'
    const badge = kind === 'pending' ? 'coming' : kind === 'refused' ? 'refused ✓' : 'on chain ✓'
    const desc = row.desc || plainFor(row.id)
    return `<div class="ev ${kind}" data-i="${i}" style="animation-delay:${Math.min(i, 10) * 50}ms">
      <span class="badge ${kind}" data-badge>${badge}</span>
      <div class="ev-t"><b>${ver ? `<span class="ver${verOf(row) === current ? ' cur' : ''}">${esc(ver)}</span>` : ''}${esc(row.title)}</b>${desc ? `<span>${esc(desc)}</span>` : ''}${kind === 'refused' ? `<span class="why" data-why>${row.log ? `reason: “${esc(row.log)}…”` : ''}</span>` : ''}</div>
      <div class="ev-meta" data-meta>${kind === 'pending' ? 'not yet on chain' : 'reading chain…'}</div>
      ${row.tx ? `<a class="ev-tx" href="${explorer.tx(row.tx)}" target="_blank" rel="noopener" title="${esc(row.tx)}">${esc(row.tx.slice(0, 6))}…${esc(row.tx.slice(-4))} ↗</a>` : '<span class="ev-tx muted">—</span>'}
    </div>`
  }
  const nP = pending.length, nL = liveRows.length
  const olderVers = [...new Set(oldRows.map(verOf))].sort((x, y) => x - y)
  const nRef = oldRows.filter((r) => r.expect === 'refused').length
  box.innerHTML = `<div class="ev-group" data-g="live">${rows.slice(0, nP + nL).map((r, i) => rowHtml(r, i)).join('')}</div>` +
    (oldRows.length ? `<details class="ev-older"><summary><span><b>Earlier vault versions</b> (v${olderVers.join(', v')}) · ${oldRows.length} transactions${nRef ? `, including ${nRef} on-chain refusals` : ''}</span><span class="ev-more">show</span></summary>
      <p class="muted small">Retired after testing and security review; each one's deposit was withdrawn and moved forward.</p>
      <div class="ev-group" data-g="old">${oldRows.map((r, k) => rowHtml(r, nP + nL + k)).join('')}</div></details>` : '')

  // Lazily read each tx from chain (a few at a time) to show height, time and the contract's refusal text.
  const queue = rows.map((row, i) => ({ row, i })).filter((x) => x.row.tx && x.row.expect !== 'pending')
  const work = async () => {
    for (let x = queue.shift(); x; x = queue.shift()) {
      const el = box.querySelector(`.ev[data-i="${x.i}"]`)
      try {
        const j = await getJson(`/cosmos/tx/v1beta1/txs/${x.row.tx}`)
        const t = j.tx_response
        el.dataset.h = t.height
        el.querySelector('[data-meta]').innerHTML = `block <b>${Number(t.height).toLocaleString('en-US')}</b><br><span class="sep"> · </span><span class="ts">${esc(t.timestamp.replace('T', ' ').replace(/:\d\dZ$/, ' UTC'))}</span>`
        const refused = t.code !== 0
        const matches = refused === (x.row.expect === 'refused')
        if (refused) {
          const why = el.querySelector('[data-why]')
          if (why) why.textContent = `contract said: “${refusalReason(t.raw_log)}”`
        }
        if (!matches) { const b = el.querySelector('[data-badge]'); b.className = 'badge bad'; b.textContent = refused ? 'failed' : 'unexpected' }
      } catch {
        el.querySelector('[data-meta]').textContent = 'chain busy; open in explorer'
      }
    }
  }
  await Promise.all([work(), work(), work()])
  // The file is roughly chronological; once heights are known, order on-chain rows by block, newest first.
  for (const g of box.querySelectorAll('.ev-group')) {
    const sorted = [...g.querySelectorAll('.ev[data-h]')].sort((a, b) => Number(b.dataset.h) - Number(a.dataset.h))
    sorted.forEach((el) => { el.style.animation = 'none'; g.appendChild(el) })
  }
}

// ============ GUESTBOOK FEED ============
let GUESTBOOK = null
async function pollGuestbook() {
  if (!GUESTBOOK) return
  const q = (m) => getJson(`/cosmwasm/wasm/v1/contract/${GUESTBOOK}/smart/${b64url(m)}`).then((j) => j.data)
  try {
    const [count, recent] = await Promise.all([q({ count: {} }), q({ recent: { limit: 6 } })])
    $('#gb').hidden = false
    setText('gbCount', String(count))
    const list = $('#gbList')
    const html = (recent || []).length
      ? recent.map((e) => `<li><span class="gb-n">#${esc(e.n)}</span><span class="gb-msg">“${esc(String(e.message ?? '').slice(0, 120))}”</span><span class="gb-who"><code>${esc(short(e.signer || '', 8))}</code> · block ${Number(e.height || 0).toLocaleString('en-US')}</span></li>`).join('')
      : '<li class="gb-empty"><span class="spin dark"></span>No signatures yet. The first one will be a brand-new wallet whose fee the vault pays.</li>'
    if (list.innerHTML !== html) list.innerHTML = html
  } catch { /* keep the last list; the vault panel already shows the chain status */ }
  setTimeout(pollGuestbook, 10000)
}

// ============ CLAIM YOUR GAS ============
const DEMO_YES = 'me1e20f9ssru0jqfkyjpv2qhfzqkmadds8wd7ddeg' // verified ME ID, our demo user
const DEMO_NO = 'me192ty33gzew0xyhdjfpgy9uq00ka29e6yjqthnc' // no ME ID (relayer /check → no_me_id)
const amt = (l) => (Array.isArray(l) && l.length ? (l.find((c) => c.denom === 'umec') || l[0]).amount : null)
const utc = (iso) => new Date(iso).toUTCString().replace(' GMT', ' UTC').replace(/:\d\d UTC$/, ' UTC')
function until(iso) {
  const s = Math.round((new Date(iso).getTime() - Date.now()) / 1000)
  if (s <= 0) return 'expired'
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60)
  return d ? `in ${d}d ${h}h` : h ? `in ${h}h ${m}m` : `in ${m}m`
}
const periodLabel = (secs) => (Number(secs) === 86400 ? 'Daily cap' : `Cap per ${duration(Number(secs))}`)
function toMe(raw) {
  const s = String(raw || '').trim()
  const kind = s ? addressKind(s) : 'invalid'
  return kind === 'invalid' ? null : kind === 'evm' ? evmToMe(s) : s
}

async function relay(path, init = {}, timeout = 20000) {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), timeout)
  try {
    const r = await fetch(RELAYER_URL + path, { ...init, signal: ctl.signal })
    let body = null
    try { body = await r.json() } catch { body = null }
    return { status: r.status, body: body || {} }
  } finally { clearTimeout(t) }
}

// Reads every allowance shape the feegrant REST returns:
// Grant{allowance: AllowedMsgAllowance{allowance: BasicAllowance{spend_limit, expiration} |
//   PeriodicAllowance{basic{spend_limit, expiration}, period, period_spend_limit, period_can_spend, period_reset}}}
function parseGrant(g) {
  const out = { limit: null, exp: null, msgs: [], period: null, periodLimit: null, periodLeft: null, periodReset: null }
  let x = g?.allowance || g
  for (let i = 0; i < 5 && x; i++) {
    if (x.allowed_messages) out.msgs = x.allowed_messages
    const basic = x.basic || x
    if (basic.spend_limit) out.limit = amt(basic.spend_limit)
    if (basic.expiration) out.exp = basic.expiration
    if (x.period_spend_limit) {
      out.period = parseInt(x.period, 10) || null
      out.periodLimit = amt(x.period_spend_limit)
      out.periodLeft = amt(x.period_can_spend)
      out.periodReset = x.period_reset || null
    }
    x = x.allowance
  }
  return out
}

const al = { user: null, t: 0, has: false }
function renderAllowance(grant) {
  const big = $('#alRemain'), rows = $('#alRows'), foot = $('#alFoot'), tile = $('#allowance')
  if (!grant) {
    al.has = false
    big.dataset.v = 0; big.textContent = '0'
    tile.classList.remove('live')
    rows.hidden = true
    foot.innerHTML = `No live fee grant from vault A for <code>${esc(short(al.user, 8))}</code> yet.`
    return
  }
  const a = parseGrant(grant)
  const first = !al.has
  al.has = true
  tile.classList.add('live')
  if (first) big.dataset.v = 0
  if (a.limit != null) countTo(big, Number(a.limit) / UMEC, 6)
  else { big.textContent = 'no cap'; big.dataset.v = 0 }
  foot.innerHTML = `Live on chain for <code>${esc(short(al.user, 8))}</code> · paid from vault A`
  const r = [['Expires', a.exp ? `${esc(utc(a.exp))} <em>${esc(until(a.exp))}</em>` : 'never']]
  if (a.period) {
    r.push([periodLabel(a.period), `${mec(a.periodLimit, 6)} MEC`])
    r.push(['Left this period', `<span id="alPeriodLeft">0</span> MEC`])
    if (a.periodReset) r.push(['Period resets', `${esc(utc(a.periodReset))} <em>${esc(until(a.periodReset))}</em>`])
  }
  if (a.msgs.length) r.push(['Pays for', a.msgs.map((m) => esc(m.split('.').pop())).join(', ')])
  const prevLeft = $('#alPeriodLeft')?.dataset.v
  rows.innerHTML = r.map(([k, v]) => `<div class="row"><span>${esc(k)}</span><b>${v}</b></div>`).join('')
  rows.hidden = false
  const left = $('#alPeriodLeft')
  if (left) { left.dataset.v = first ? 0 : prevLeft || 0; countTo(left, Number(a.periodLeft || 0) / UMEC, 6) }
}
async function pollAllowance() {
  clearTimeout(al.t)
  const u = al.user
  if (!u) return
  try {
    const r = await get(`/cosmos/feegrant/v1beta1/allowance/${VAULT_A}/${u}`)
    if (u !== al.user) return
    if (r.ok) renderAllowance((await r.json()).allowance || null)
    else {
      const j = await r.json().catch(() => null)
      if (r.status === 404 || /not found/i.test(j?.message || '')) renderAllowance(null)
      else throw new Error(`HTTP ${r.status}`)
    }
  } catch {
    if (u !== al.user) return
    $('#alFoot').textContent = al.has ? 'Chain busy; showing the last values we saw. Retrying…' : 'Chain busy; retrying…'
  }
  al.t = setTimeout(pollAllowance, POLL)
}
function watchAllowance(user) {
  if (al.user !== user) {
    al.user = user; al.has = false
    const big = $('#alRemain'); big.dataset.v = 0; big.textContent = '…'
    $('#alRows').hidden = true
    $('#alFoot').textContent = 'Reading the chain…'
  }
  pollAllowance()
}

const claim = { user: null, run: 0 }
function claimFacts(r) {
  const f = [
    ['ME ID', r.me_id ? esc(r.me_id) : '—'],
    ['KYC level', r.kyc_level != null ? esc(r.kyc_level) : '—'],
    ['Per human', r.per_human != null ? `${mec(r.per_human, 6)} MEC` : '—'],
  ]
  if (r.period) f.push([periodLabel(r.period.secs), `${mec(r.period.limit, 6)} MEC`])
  return f
}
const contractSaid = (reason) => (reason ? `<p class="reason">Contract said: <code>${esc(reason)}</code></p>` : '')
function alreadyClaimed(r) {
  return verdictCard({ tone: 'green', k: 'Already claimed', h: 'Already claimed — here is your live grant',
    body: 'This ME ID already got its one grant from vault A. One grant per human, so it can\'t be claimed twice. The grant itself is live on chain: see the live grant panel.',
    next: '', facts: claimFacts(r), reason: contractSaid(r.reason) })
}
function setClaimable(on) {
  const b = $('#claimBtn')
  b.disabled = !on
  b.classList.toggle('ready', on)
  b.textContent = 'Claim'
}
async function runClaimCheck(raw) {
  const id = ++claim.run
  const out = $('#claimOut')
  setClaimable(false)
  const user = toMe(raw)
  if (!user) {
    claim.user = null
    out.innerHTML = verdictCard({ tone: 'red', k: 'Not an address', h: 'That doesn\'t look like a wallet address',
      body: 'Paste your ME address (starts with <code>me1</code>) or an EVM address (<code>0x</code> + 40 hex characters).', next: '' })
    return
  }
  claim.user = user
  watchAllowance(user)
  const btn = $('#claimCheck')
  btn.disabled = true
  out.innerHTML = '<div class="claim-wait"><span class="spin"></span>Asking the vault contract about this wallet…</div>'
  try {
    const { status, body: r } = await relay(`/check?user=${encodeURIComponent(user)}`)
    if (id !== claim.run) return
    if (status === 429) {
      out.innerHTML = verdictCard({ tone: 'amber', k: 'Slow down', h: 'Too many checks from here', body: esc(r.reason || 'Try again in a minute.'), next: '' })
      return
    }
    if (status !== 200) {
      out.innerHTML = verdictCard({ tone: 'amber', k: esc(r.code || `HTTP ${status}`), h: 'The relayer couldn\'t check this wallet', body: esc(r.reason || 'Try again in a moment.'), next: '' })
      return
    }
    if (r.eligible) {
      out.innerHTML = verdictCard({ tone: 'green', k: 'Eligible', h: 'You can claim your gas',
        body: `A verified human${r.via_sub_account ? ', through a linked sub-account' : ''}, never sponsored by vault A. Press <b>Claim</b> and the contract grants this wallet ${mec(r.per_human, 6)} MEC of fees.`,
        next: '', facts: claimFacts(r), reason: contractSaid(r.reason) })
      setClaimable(true)
      return
    }
    if (r.code === 'already_sponsored') { out.innerHTML = alreadyClaimed(r); pollAllowance(); return }
    const v = VERDICTS[r.code] || { tone: 'amber', k: r.code || 'Not eligible', h: 'Not eligible' }
    out.innerHTML = verdictCard({ tone: v.tone, k: v.k, h: v.h, body: typeof v.body === 'function' ? v.body(r) : esc(r.reason),
      next: '', facts: claimFacts(r), reason: contractSaid(r.reason) })
  } catch {
    if (id !== claim.run) return
    out.innerHTML = verdictCard({ tone: 'amber', k: 'No answer', h: 'The relayer didn\'t answer', body: 'Nothing was spent. Try again in a moment.', next: '' })
  } finally {
    if (id === claim.run) btn.disabled = false
  }
}
async function runClaim() {
  const user = claim.user
  if (!user) return
  const id = ++claim.run
  const out = $('#claimOut'), b = $('#claimBtn')
  b.disabled = true; b.classList.remove('ready'); b.textContent = 'Claiming…'
  out.innerHTML = '<div class="claim-wait"><span class="spin"></span>The contract is checking your ME ID and issuing the grant…</div>'
  try {
    const { status, body: r } = await relay('/sponsor', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ user }) }, 45000)
    if (id !== claim.run) return
    if (status === 200 && r.txhash) {
      out.innerHTML = verdictCard({ tone: 'green', k: 'Claimed', h: 'Your gas is on chain',
        body: `Vault A granted this wallet ${mec(r.per_human, 6)} MEC of fees. Your next contract calls can set <code>fee_granter</code> to the vault and cost you nothing.`,
        next: '', facts: claimFacts(r),
        extra: `<a class="btn tx-link" href="${explorer.tx(r.txhash)}" target="_blank" rel="noopener">Transaction ${esc(r.txhash.slice(0, 8))}…${esc(r.txhash.slice(-4))} ↗</a>` })
      b.textContent = 'Claimed ✓'
      pollAllowance()
      return
    }
    b.textContent = 'Claim'
    if (status === 429) {
      out.innerHTML = verdictCard({ tone: 'amber', k: 'Slow down', h: 'Too many claims from here', body: esc(r.reason || 'Try again in a minute.'), next: '' })
      b.disabled = false; b.classList.add('ready')
      return
    }
    if (r.code === 'already_sponsored') { out.innerHTML = alreadyClaimed(r); pollAllowance(); return }
    if (r.code === 'chain_error') {
      out.innerHTML = verdictCard({ tone: 'red', k: 'Chain refused', h: 'The chain refused the claim', body: 'The contract or the chain rejected the transaction. Its own words:', next: '', reason: contractSaid(r.reason) })
      return
    }
    const v = VERDICTS[r.code] || { tone: 'amber', k: r.code || `HTTP ${status}`, h: 'Not claimed' }
    out.innerHTML = verdictCard({ tone: v.tone, k: v.k, h: v.h, body: typeof v.body === 'function' ? v.body(r) : esc(r.reason || ''),
      next: '', facts: r.per_human != null ? claimFacts(r) : [], reason: contractSaid(r.reason) })
  } catch {
    if (id !== claim.run) return
    b.textContent = 'Claim'
    out.innerHTML = verdictCard({ tone: 'amber', k: 'No answer', h: 'The relayer didn\'t answer in time',
      body: 'The claim may still have gone through. Watch the live grant panel before trying again.', next: '' })
    pollAllowance()
  }
}

// Meta Earth Wallet: only offered when the wallet injects window.meWallet. API shape is unverified.
function initWallet() {
  const w = window.meWallet
  if (!w || typeof w.connect !== 'function' || initWallet.done) return
  initWallet.done = true
  $('#claimWallet').hidden = false
  const note = $('#claimWalletNote')
  $('#claimConnect').addEventListener('click', async () => {
    note.textContent = 'Waiting for the wallet…'
    try {
      const icon = new URL(document.querySelector('link[rel="icon"]')?.getAttribute('href') || '', location.href).href
      let r = await w.connect(JSON.stringify({ appName: 'MEkit Sponsor', icon }))
      if (typeof r === 'string') r = JSON.parse(r)
      const list = r?.addressList || r?.data?.addressList || r?.result?.addressList || []
      const pick = list.find((a) => a && typeof a === 'object' && a.isActive) || list[0]
      const addr = toMe(typeof pick === 'string' ? pick : pick?.address)
      if (!addr) throw new Error('no address')
      $('#claimAddr').value = addr
      note.textContent = `Connected · ${short(addr, 8)}`
      runClaimCheck(addr)
    } catch {
      note.textContent = 'wallet API unverified — paste your me1… address below instead.'
      $('#claimAddr').focus()
    }
  })
}
function initClaim() {
  $('#claimForm').addEventListener('submit', (e) => { e.preventDefault(); runClaimCheck($('#claimAddr').value) })
  $('#claimDemoYes').addEventListener('click', () => { $('#claimAddr').value = DEMO_YES; runClaimCheck(DEMO_YES) })
  $('#claimDemoNo').addEventListener('click', () => { $('#claimAddr').value = DEMO_NO; runClaimCheck(DEMO_NO) })
  $('#claimBtn').addEventListener('click', runClaim)
  initWallet()
  setTimeout(initWallet, 1500) // some wallets inject late
}

// ============ REGISTRY ============
let regVaults = []
async function findMain(user) {
  try {
    const r = await get(`/metaearth/kyc/QuerySubAccountDidResponse?sub_account=${user}`)
    if (!r.ok) return null
    const j = await r.json()
    return j.info?.address || null
  } catch { return null }
}
async function loadRegistry() {
  const box = $('#regList')
  let list
  try {
    list = await smartAt(REGISTRY, { vaults: {} })
  } catch {
    box.innerHTML = '<p class="muted">Couldn\'t read the registry. <button class="pill" type="button" id="regRetry">Retry</button></p>'
    $('#regRetry').onclick = loadRegistry
    return
  }
  regVaults = [...(list.vaults || [])].sort((a, b) => a.created_at - b.created_at)
  const tot = $('#regTotal')
  tot.hidden = false
  tot.innerHTML = `<b>${esc(list.total)}</b><span>vault${Number(list.total) === 1 ? '' : 's'} listed</span>`
  if (!regVaults.length) { box.innerHTML = '<p class="muted">No vaults listed yet.</p>'; return }
  box.innerHTML = regVaults.map((v, i) => `<article class="reg-card" data-v="${esc(v.address)}" style="animation-delay:${i * 110}ms">
      <div class="reg-top">
        <span class="reg-ic" aria-hidden="true">${esc((v.app_name.match(/app ([A-Z])\b/) || [])[1] || v.app_name.trim()[0] || '?')}</span>
        <div class="reg-name"><b>${esc(v.app_name)}</b><a href="${explorer.contract(v.address)}" target="_blank" rel="noopener"><code>${esc(short(v.address, 8))}</code> ↗</a></div>
        ${v.address === VAULT_A ? '<span class="reg-tag">pays the claim above</span>' : ''}
      </div>
      <div class="reg-bal"><span class="t-label">Balance</span><div class="reg-num"><span data-bal class="skel">0.0000</span><small>MEC</small></div></div>
      <div class="facts reg-facts">
        <div class="fact"><span>Per human</span><b data-per>…</b></div>
        <div class="fact"><span data-pl>Daily cap</span><b data-cap>…</b></div>
      </div>
    </article>`).join('') +
    (Number(list.total) > regVaults.length ? `<p class="muted small">Showing the first ${regVaults.length} of ${esc(list.total)}.</p>` : '')
  await Promise.all(regVaults.map(async (v) => {
    const card = box.querySelector(`.reg-card[data-v="${v.address}"]`)
    const [cfg, bal] = await Promise.allSettled([smartAt(v.address, { config: {} }), getJson(`/cosmos/bank/v1beta1/balances/${v.address}`)])
    if (cfg.status === 'fulfilled') {
      const c = cfg.value
      v.config = c
      card.querySelector('[data-per]').textContent = `${mec(c.per_human, 6)} MEC`
      if (c.period) { card.querySelector('[data-pl]').textContent = periodLabel(c.period.secs); card.querySelector('[data-cap]').textContent = `${mec(c.period.limit, 6)} MEC` }
      else { card.querySelector('[data-cap]').textContent = 'none'; card.querySelector('[data-cap]').classList.add('none') }
      if (c.paused) card.classList.add('paused')
    } else { card.querySelector('[data-per]').textContent = '—'; card.querySelector('[data-cap]').textContent = '—' }
    const el = card.querySelector('[data-bal]')
    if (bal.status === 'fulfilled') {
      const u = (bal.value.balances || []).find((x) => x.denom === 'umec')?.amount ?? '0'
      el.dataset.v = 0
      countTo(el, Number(u) / UMEC, 4)
    } else { el.classList.remove('skel'); el.textContent = '—' }
  }))
}
let regRun = 0
async function runRegistry(raw) {
  const id = ++regRun
  const out = $('#regOut'), btn = $('#regBtn')
  const user = toMe(raw)
  if (!user) {
    out.innerHTML = verdictCard({ tone: 'red', k: 'Not an address', h: 'That doesn\'t look like a wallet address',
      body: 'Paste an ME address (starts with <code>me1</code>) or an EVM address (<code>0x</code> + 40 hex characters).', next: '' })
    return
  }
  btn.disabled = true
  out.innerHTML = '<div class="claim-wait"><span class="spin"></span>Asking every listed vault through the registry…</div>'
  try {
    const main = await findMain(user)
    const r = await smartAt(REGISTRY, { sponsors_for: { user, main } })
    if (id !== regRun) return
    const yes = r.eligible || []
    // For the vaults that said no, ask each one why (free, read-only), so the answer isn't just "0".
    const others = regVaults.filter((v) => !yes.some((o) => o.vault === v.address)).slice(0, 10)
    const whys = await Promise.all(others.map((v) => smartAt(v.address, { check: { user, main } }).then((c) => ({ v, c })).catch(() => ({ v, c: null }))))
    if (id !== regRun) return
    const row = (cls, name, addr, right, sub) => `<div class="reg-row ${cls}"><div><b>${esc(name)}</b><code>${esc(short(addr, 8))}</code>${sub ? `<span class="reg-why">${sub}</span>` : ''}</div><div class="reg-right">${right}</div></div>`
    out.innerHTML = `<div class="reg-sum">
        <div class="reg-stat"><b>${esc(r.asked)}</b><span>vaults asked</span></div>
        <div class="reg-stat ${yes.length ? 'yes' : ''}"><b>${yes.length}</b><span>would pay for this wallet</span></div>
        <p class="muted small">Wallet <code>${esc(short(user, 8))}</code>${main ? ` · sub-account of ME ID main <code>${esc(short(main, 8))}</code>` : ''}</p>
      </div>
      <div class="reg-rows">
        ${yes.map((o) => row('yes', o.app_name, o.vault, `<span class="reg-pill yes">would pay</span><b>${mec(o.check.per_human, 6)} MEC</b>${o.check.period ? `<small>${esc(periodLabel(o.check.period.secs).toLowerCase())} ${mec(o.check.period.limit, 6)}</small>` : ''}`, '')).join('')}
        ${whys.map(({ v, c }) => row('no', v.app_name, v.address, `<span class="reg-pill">${esc(c?.code || 'no answer')}</span>`, c ? `contract said: “${esc(c.reason)}”` : '')).join('')}
      </div>`
  } catch {
    if (id !== regRun) return
    out.innerHTML = verdictCard({ tone: 'amber', k: 'Chain busy', h: 'ME testnet didn\'t answer', body: 'Try again in a moment.', next: '' })
  } finally {
    if (id === regRun) btn.disabled = false
  }
}
function initRegistry() {
  $('#regForm').addEventListener('submit', (e) => { e.preventDefault(); runRegistry($('#regAddr').value) })
  loadRegistry()
  // Entrance: cards rise in turn and balances count up from 0 when the list scrolls into view.
  const box = $('#regList')
  if (reduced || !('IntersectionObserver' in window)) { box.classList.add('in'); return }
  const io = new IntersectionObserver((es) => es.forEach((e) => {
    if (!e.isIntersecting) return
    io.disconnect()
    box.classList.add('in')
    box.querySelectorAll('[data-bal]').forEach((el) => { if (el.classList.contains('skel')) return; const v = Number(el.dataset.v || 0); el.dataset.v = 0; countTo(el, v, 4) })
  }), { threshold: 0.3 })
  io.observe(box)
}

// ============ JUDGE PATH ============
// A sticky 5-step guide. A step is checked once its section has sat in the middle of the screen for a moment,
// or once any demo control inside it was used. State lives in sessionStorage only.
function initJudgePath() {
  const bar = $('#judgePath'); if (!bar) return
  const KEY = 'mekit.judgePath'
  const links = [...bar.querySelectorAll('[data-jp]')]
  const ids = links.map((a) => a.dataset.jp)
  let done = new Set()
  try { done = new Set(JSON.parse(sessionStorage.getItem(KEY) || '[]').filter((id) => ids.includes(id))) } catch {}
  const save = () => { try { sessionStorage.setItem(KEY, JSON.stringify([...done])) } catch {} }
  const paint = (fresh) => {
    links.forEach((a) => {
      const on = done.has(a.dataset.jp)
      a.classList.toggle('done', on)
      let sr = a.querySelector('.sr'); if (!sr) { sr = document.createElement('span'); sr.className = 'sr'; a.appendChild(sr) }
      sr.textContent = on ? ' (checked)' : ''
      if (on && a.dataset.jp === fresh && !reduced) { a.classList.remove('pop'); void a.offsetWidth; a.classList.add('pop') }
    })
    const n = done.size, all = n === ids.length
    $('#jpCount').textContent = `${n}/${ids.length}`
    $('#jpFill').style.width = `${(n / ids.length) * 100}%`
    bar.classList.toggle('all', all)
    $('#jpDone').hidden = !all
  }
  const tick = (id) => { if (!ids.includes(id) || done.has(id)) return; done.add(id); save(); paint(id) }
  paint()
  // Used a demo control → that step counts as done.
  const secOf = (el) => el?.closest?.('section[id]')?.id
  document.addEventListener('submit', (e) => tick(secOf(e.target)), true)
  document.addEventListener('click', (e) => { const c = e.target.closest?.('button, a[href]'); if (c && !bar.contains(c)) tick(secOf(c)) }, true)
  // Keep the label honest: count the evidence rows actually shipped.
  fetchEvidence().then((d) => { const n = (d?.rows || []).filter((r) => r.tx).length; if (n) $('#jpEvLabel').textContent = `Re-verify ${n} claims` }).catch(() => {})
  // Scrolled to a section and stayed ~1 s → checked; the section in view is highlighted.
  if (!('IntersectionObserver' in window)) return
  const timers = {}
  const io = new IntersectionObserver((es) => es.forEach((e) => {
    const id = e.target.id, a = links.find((l) => l.dataset.jp === id)
    a.classList.toggle('here', e.isIntersecting)
    if (e.isIntersecting) timers[id] = setTimeout(() => tick(id), 1000)
    else clearTimeout(timers[id])
  }), { rootMargin: '-40% 0px -45% 0px' })
  ids.forEach((id) => { const s = document.getElementById(id); if (s) io.observe(s) })
}

// ---------- boot ----------
initFlow(); initCheck(); initTabs(); initClaim(); initRegistry(); initJudgePath()
pollBlocks()
const isMe = (a) => /^me1[0-9a-z]{38,}$/.test(a || '')
fetchEvidence().then((d) => {
  if (isMe(d?.vault)) VAULT = d.vault
  const g = typeof d?.guestbook === 'string' ? d.guestbook : d?.guestbook?.address
  if (isMe(g)) { GUESTBOOK = g; $('#gbLink').href = explorer.contract(g) }
}).catch(() => {}).finally(() => {
  $('#vAddr').textContent = VAULT
  $('#vLink').href = explorer.contract(VAULT)
  pollVault(); loadEvidence(); pollGuestbook()
})

// ---------- entrance: when the live panel scrolls into view, tiles rise in turn and every number counts up from 0 ----------
function countUpNode(el, d = 1300) {
  if (!el) return
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), nodes = []
  let x; while ((x = walker.nextNode())) if (/\d/.test(x.data)) nodes.push(x)
  nodes.forEach((n) => countText(n, d))
}
function countText(n, d) {
  const m = n.data.match(/[\d,]*\.?\d+/); if (!m) return
  const raw = m[0], target = Number(raw.replace(/,/g, '')), dec = (raw.split('.')[1] || '').length, comma = raw.includes(',')
  const pre = n.data.slice(0, m.index), post = n.data.slice(m.index + raw.length), t0 = performance.now()
  const fmt = (v) => comma ? v.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }) : v.toFixed(dec)
  const step = (t) => { const k = Math.min(1, (t - t0) / d), e = 1 - Math.pow(1 - k, 4); n.data = pre + fmt(target * e) + post; if (k < 1) requestAnimationFrame(step) }
  requestAnimationFrame(step)
}
;(() => {
  const grid = document.querySelector('.live-grid'); if (!grid || reduced || !('IntersectionObserver' in window)) return
  let played = false
  const play = () => {
    if (played || !live.loaded) return
    played = true
    grid.querySelectorAll('.tile').forEach((t, i) => { t.style.animation = 'none'; void t.offsetWidth; t.style.animation = `rise .7s cubic-bezier(.2,.9,.25,1.15) ${i * 90}ms both` })
    const g = $('#vGauge'), w = g.style.width; g.style.transition = 'none'; g.style.width = '0%'; void g.offsetWidth; g.style.transition = 'width 1.6s cubic-bezier(.2,.8,.2,1) .3s'; g.style.width = w
    const bal = $('#vBal'), v = Number(bal.dataset.v || 0); bal.dataset.v = 0; countTo(bal, v)
    ;['vHumans', 'vPer', 'vSecs', 'vCommitted'].forEach((id, i) => setTimeout(() => countUpNode(document.getElementById(id)), 150 + i * 90))
    setTimeout(() => countUpNode($('#vRunwayFoot')), 300)
  }
  new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { const wait = () => (live.loaded ? play() : setTimeout(wait, 200)); wait() } }), { threshold: 0.6 }).observe(grid)
})()
