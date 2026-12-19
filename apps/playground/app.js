import {
  lookupMeId, getBalanceUmec, umecToMec, bothForms, addressKind, maskDid, explorer,
  TESTNET, metamaskChainParams,
} from './lib/index.js'

const $ = (s) => document.querySelector(s)
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-copy]')
  if (!b) return
  try { await navigator.clipboard.writeText($(b.dataset.copy).textContent); flash(b, 'Copied!') } catch {}
})
function flash(btn, text) { const t = btn.textContent; btn.textContent = text; setTimeout(() => (btn.textContent = t), 1400) }

// ---------- Try it ----------
// A public testnet wallet that is linked to an ME ID as a sub-account (test data, not a real person).
const SAMPLE = '0x277c6db71ed51c59bba07452cd8d4b9fa26ba9b4'
$('#sample').addEventListener('click', () => { $('#addr').value = SAMPLE; $('#lookup').requestSubmit() })

const verdict = (tone, icon, title, text) =>
  `<div class="verdict ${tone}"><span class="icon">${icon}</span><div><b>${title}</b><p>${text}</p></div></div>`

$('#lookup').addEventListener('submit', async (e) => {
  e.preventDefault()
  const out = $('#result'); out.hidden = false
  const addr = $('#addr').value.trim()
  if (!addr) return
  if (addressKind(addr) === 'invalid') {
    out.innerHTML = verdict('err', '!', "That isn't a Meta Earth address", 'It should start with <b>me1</b> or <b>0x</b>.')
    return
  }
  out.innerHTML = verdict('no', '…', 'Checking…', 'Asking the Meta Earth testnet.')
  try {
    const forms = bothForms(addr)
    const [id, bal] = await Promise.all([lookupMeId(addr), getBalanceUmec(addr).catch(() => null)])
    const mec = bal == null ? '' : ` It holds <b>${esc(umecToMec(bal))} MEC</b>.`
    let head
    if (id.hasMeId && id.active) {
      const lvl = id.kycLevel >= 2 ? 'passed advanced verification' : 'passed basic verification'
      head = verdict('ok', '✓', 'A verified person owns this wallet', `The owner ${lvl} with ME ID.${mec}`)
    } else if (id.hasMeId) {
      head = verdict('no', '!', 'This wallet has an ME ID, but it is switched off', `Treat it like an unverified wallet.${mec}`)
    } else {
      head = verdict('no', '?', 'No verified person found', `This wallet is not linked to an ME ID.${mec}`)
    }
    const rows = [
      ['Address (me1)', `<a href="${explorer.account(forms.me)}" target="_blank" rel="noopener">${esc(forms.me)}</a>`],
      ['Address (0x)', esc(forms.evm)],
    ]
    if (id.hasMeId) {
      rows.push(['ME ID', esc(maskDid(id.did))], ['Verification level', esc(id.kycLevel)], ['Region code', esc(id.region || '—')])
      if (id.issuedOn) rows.push(['ME ID issued', esc(id.issuedOn)])
      rows.push(['Linked as', id.role === 'sub-account' ? 'a second wallet of the ME ID holder' : 'the main wallet'])
    }
    let why = ''
    if (id.role === 'sub-account') why = `<dd class="why">Why this matters for developers: the standard lookup says "not found" for second wallets like this one. MEkit's <code>lookupMeId()</code> checks both places for you.</dd>`
    else if (!id.hasMeId && addressKind(addr) === 'evm') why = `<dd class="why">If this is your MetaMask wallet: it only shows an ME ID after you link it to your ME ID wallet. See "How do I link my MetaMask wallet to my ME ID?" below.</dd>`
    out.innerHTML = head + `<details class="plain"><summary>Show details</summary><dl class="facts">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}${why}</dl></details>`
  } catch (err) {
    out.innerHTML = verdict('err', '!', 'Could not reach the testnet', esc(err.message))
  }
})

// ---------- FAQ ----------
const QA = [
  ['How do I connect MetaMask to Meta Earth?',
    `<p>Press <b>Add to MetaMask</b> at the bottom of this page. Or use network id <b>400</b> and RPC <code>${TESTNET.evmRpc}</code>.</p>`],
  ['How do I link my MetaMask wallet to my ME ID?',
    `<p>Your ME ID lives on your main Meta Earth wallet. A MetaMask wallet is a separate wallet, so it has to be linked once (a “sub-account”). After that, <code>lookupMeId('0x…')</code> finds your ME ID from either wallet.</p>`],
  ['The official SDK won\'t install. What do I use?',
    `<p>It isn't published on npm right now. MEkit covers the common tasks with no extra installs:</p><pre>import { lookupMeId } from './mekit'
const who = await lookupMeId(address)
if (who.active) { /* verified person */ }</pre>`],
  ['Can a smart contract check that the user is a verified person?',
    `<p>Yes, for CosmWasm contracts on Meta Earth: the contract can ask the chain directly. MEkit includes a small example contract that only accepts verified people.</p>`],
  ['My MEC amounts are 100× off',
    `<p>MEC has <b>8</b> decimal places (most Cosmos coins use 6). <code>mecToUmec('1')</code> gives <code>100000000</code>.</p>`],
]
$('#qa').innerHTML = QA.map(([q, a]) => `<details><summary>${esc(q)}</summary><div class="a">${a}</div></details>`).join('')

// ---------- Settings ----------
const rows = [
  ['Network id (EVM / MetaMask)', `${TESTNET.evmChainId}`],
  ['EVM RPC', TESTNET.evmRpc],
  ['Chain id (Cosmos)', TESTNET.chainId],
  ['REST', TESTNET.rest],
  ['RPC (for CosmJS)', TESTNET.rpc],
  ['Address prefix', 'me'],
  ['Coin', 'MEC · base unit umec · 8 decimals (18 on the EVM side)'],
  ['Gas price', TESTNET.gasPrice],
  ['Explorer', TESTNET.explorer],
  ['Faucet (free test MEC)', TESTNET.faucet],
]
$('#kv').innerHTML = rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td><code>${esc(v)}</code></td></tr>`).join('')
$('#copyCfg').addEventListener('click', async (e) => {
  try { await navigator.clipboard.writeText(JSON.stringify(TESTNET, null, 2)); flash(e.target, 'Copied!') } catch {}
})
$('#addChain').addEventListener('click', async () => {
  const msg = $('#cfgMsg')
  if (!window.ethereum) { msg.textContent = 'No browser wallet found. Install MetaMask first.'; return }
  try { await window.ethereum.request({ method: 'wallet_addEthereumChain', params: [metamaskChainParams()] }); msg.textContent = 'Added. Switch to "Meta Earth testnet" in your wallet.' }
  catch (e) { msg.textContent = e.message || 'Cancelled.' }
})

// ---------- hero terminal animation ----------
;(function typeDemo() {
  const cmd = 'npx github:Kinoko1412/mekit my-app'
  const el = $('#typed'), outs = ['#out1', '#out2', '#out3'].map((s) => $(s))
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
  if (reduce) { el.textContent = cmd; outs.forEach((o) => o.classList.add('show')); return }
  let i = 0
  const run = () => {
    el.textContent = ''; outs.forEach((o) => o.classList.remove('show')); i = 0
    const t = setInterval(() => {
      el.textContent = cmd.slice(0, ++i)
      if (i >= cmd.length) {
        clearInterval(t)
        outs.forEach((o, k) => setTimeout(() => o.classList.add('show'), 500 + k * 650))
        setTimeout(run, 7000)
      }
    }, 55)
  }
  run()
})()
